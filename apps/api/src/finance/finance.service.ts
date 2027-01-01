import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import { formatDay, parseDay, today } from '../common/dates.js';
import { assertCompany } from '../common/ownership.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { FinanceAlert } from './alerts.js';
import { SAVINGS_NAMES, savingsFlows } from './savings.js';
import { BudgetService } from './budget.service.js';
import { withActualMonths } from './pro.js';
import { withInvoices, type Invoice } from './invoices.js';
import { loadInvoices } from './invoices.load.js';
import {
  cafCeilings,
  cafMonthly,
  cafTradeoff,
  cafResources,
  corporateTax,
  compareStrategies,
  dividendTax,
  capitalLevyRate,
  retainedAllowed,
  type LegalForm,
  type TaxRegime,
  optimize,
  projectYear,
  type Goals,
  type Levers,
  frenchHolidays,
  incomeTax,
  isWeekend,
  maxRevenueUnder,
  remuneration,
  allowanceOf,
  cashFlow,
  closedMonths,
  frozenMonths,
  spread,
  type FrozenMonths,
  estimatePerCeiling,
  passOf,
} from './calc.js';
import {
  DEFAULT_PARAMETERS,
  PARAMETER_INFO,
  PARAMETER_KEYS,
  chargesCost,
  expectedYear,
  type ChargesValue,
  invalidValue,
  type ParameterKey,
  type ParameterValues,
  type SocialValue,
} from './parameters.js';
import { estimateRate, rateAlertKey, rateOff } from './urssaf.js';

/** Barèmes officiels, repris d'une année antérieure tant que celui de l'année n'est pas publié. */
const OFFICIAL: ParameterKey[] = ['TAX', 'CAF'];

/** Part du plafond CAF (premier palier) à partir de laquelle une alerte est levée. */
export const CAF_WARNING_RATIO = 0.9;

export type MissionInput = {
  companyId: number;
  tjm: number;
  startDate: string;
  endDate: string | null;
  role: string | null;
  clientSigner: string | null;
  notes: string | null;
  /** Délai de paiement du client en jours ; absent : 30. */
  paymentDays?: number;
};

export type HouseholdInput = {
  couple: boolean;
  taxParts: number;
  cafChildren: number;
  partnerIncome: number;
  partnerNet: number | null;
  perSelf: number;
  perPartner: number;
  selfEmployedIncome?: number | null;
  taxReductions?: number;
  perCeiling?: number | null;
  perCeilingPartner?: number | null;
  perCompany?: number;
  companyLifeInsurance?: number;
  scheduledSavings?: number;
  savingsTransfers?: number[] | null;
  retainedProfit?: number;
  openingCash?: number | null;
  cashFloor?: number;
  minPay?: number | null;
  accountOpenMonth?: number | null;
  payments?: (number | null)[] | null;
  companyPerPayments?: (number | null)[] | null;
  companyLifeInsurancePayments?: (number | null)[] | null;
  legalForm?: LegalForm;
  taxRegime?: TaxRegime;
  shareCapital?: number;
  currentAccount?: number;
  dividends?: (number | null)[] | null;
  dividendsProgressive?: boolean;
};

type HouseholdRow = {
  selfEmployedIncome: number | null;
  legalForm: string;
  taxRegime: string;
  shareCapital: number;
  currentAccount: number;
  dividends: unknown;
  dividendsProgressive: boolean;
  perCompany: number;
};

/** Forme de la société d'une année ; null en entreprise individuelle. */
function legalFormOf(h: Pick<HouseholdRow, 'selfEmployedIncome' | 'legalForm'>): LegalForm | null {
  if (h.selfEmployedIncome !== null) return null;
  return h.legalForm === 'SASU' ? 'SASU' : 'EURL';
}

/** Société à l'IR (bénéfice imposé chez l'associé) ; faux à l'IS et en entreprise individuelle. */
const irOf = (h: Pick<HouseholdRow, 'selfEmployedIncome' | 'taxRegime'>) =>
  h.selfEmployedIncome === null && h.taxRegime === 'IR';

/**
 * Régime d'une année pour le calcul : société ou non, gérant TNS (EURL), IR, et si le bénéfice
 * laissé compte (pas en EURL à l'IR, où tout le bénéfice est imposé).
 */
function regimeOf(h: HouseholdRow | null) {
  const company = !h || h.selfEmployedIncome === null;
  const tns = !h || legalFormOf(h) === 'EURL';
  const ir = !!h && irOf(h);
  return {
    company,
    tns,
    ir,
    /** EURL à l'IR : bénéfice imposé sans abattement, comme en entreprise individuelle. */
    irProfit: ir && tns,
    retained: retainedAllowed({ selfEmployed: company ? null : 0, ir, companyPerAllowed: tns }),
  };
}

/** PER pro payé par la société (154 bis) : réservé au gérant TNS, donc à l'EURL. */
const companyPerOf = (h: HouseholdRow) => (legalFormOf(h) === 'EURL' ? h.perCompany : 0);

/** Dividendes bruts versés chaque mois (0 : rien), lus du champ JSON. */
function dividendMonths(v: unknown): number[] {
  return Array.from({ length: 12 }, (_, i) => {
    const x = Array.isArray(v) ? v[i] : null;
    return typeof x === 'number' && x > 0 ? x : 0;
  });
}

/** Dividendes de l'année et ce qu'ils coûtent ; null sans dividendes ou en entreprise individuelle. */
function dividendsOf(h: HouseholdRow | null, socialRate: number, year: number) {
  const form = h && legalFormOf(h);
  // À l'IR, le bénéfice est déjà imposé chez l'associé : le distribuer ne coûte rien de plus.
  if (!h || !form || irOf(h)) return null;
  const gross = dividendMonths(h.dividends).reduce((t, x) => t + x, 0);
  if (gross <= 0) return null;
  return dividendTax({
    gross,
    legalForm: form,
    capital: h.shareCapital,
    currentAccount: h.currentAccount,
    progressive: h.dividendsProgressive,
    socialRate,
    year,
  });
}

/** Plafond PER du foyer : la somme des plafonds saisis ; null si aucun ne l'est. */
/**
 * Net à payer avant impôt du conjoint : ses rentrées sur le compte. Le net imposable (impôt,
 * CAF) le remplace tant qu'il n'est pas saisi.
 */
function partnerNetOf(h: { partnerIncome: number; partnerNet: number | null }) {
  return h.partnerNet ?? h.partnerIncome;
}

function householdPerCeiling(h: { perCeiling: number | null; perCeilingPartner: number | null }) {
  return h.perCeiling === null && h.perCeilingPartner === null
    ? null
    : (h.perCeiling ?? 0) + (h.perCeilingPartner ?? 0);
}

/** Alerte des finances, ajoutée aux notifications (sans piste). */
type MissionRow = {
  id: number;
  tjm: number;
  startDate: Date;
  endDate: Date | null;
};

const DAY_MS = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const euros = (n: number) =>
  `${Math.round(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} €`;

const missionInclude = { company: { select: { id: true, name: true } } } as const;

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly budget: BudgetService,
  ) {}

  /** Valeurs de départ au premier accès aux finances (rien n'est écrasé ensuite). */
  async ensureDefaults(userId: number) {
    const count = await this.prisma.financeParameter.count({ where: { userId } });
    if (count) return;
    await this.prisma.financeParameter.createMany({
      data: PARAMETER_KEYS.flatMap((key) => {
        const d = DEFAULT_PARAMETERS[key];
        return d
          ? [{ userId, key, year: d.year, value: d.value as Prisma.InputJsonValue }]
          : [];
      }),
      skipDuplicates: true,
    });
  }

  // ---------------------------------------------------------------- Missions

  async missions(userId: number) {
    const rows = await this.prisma.mission.findMany({
      where: { userId },
      include: missionInclude,
      orderBy: { startDate: 'desc' },
    });
    return rows.map((m) => this.formatMission(m));
  }

  async createMission(userId: number, input: MissionInput) {
    await this.checkMission(userId, input);
    const m = await this.prisma.mission.create({
      data: { ...this.missionData(input), userId },
      include: missionInclude,
    });
    return this.formatMission(m);
  }

  async updateMission(userId: number, id: number, input: MissionInput) {
    await this.checkMission(userId, input);
    const { count } = await this.prisma.mission.updateMany({
      where: { id, userId },
      data: this.missionData(input),
    });
    if (!count) throw new NotFoundException(`Mission ${id} introuvable`);
    return this.formatMission(
      await this.prisma.mission.findUniqueOrThrow({
        where: { id },
        include: missionInclude,
      }),
    );
  }

  async removeMission(userId: number, id: number) {
    const { count } = await this.prisma.mission.deleteMany({ where: { id, userId } });
    if (!count) throw new NotFoundException(`Mission ${id} introuvable`);
  }

  private async checkMission(userId: number, input: MissionInput) {
    await assertCompany(this.prisma, userId, input.companyId);
    if (input.endDate && input.endDate < input.startDate)
      throw new BadRequestException('La fin de la mission précède son début.');
  }

  private missionData(input: MissionInput) {
    return {
      companyId: input.companyId,
      tjm: input.tjm,
      startDate: parseDay(input.startDate),
      endDate: input.endDate ? parseDay(input.endDate) : null,
      role: input.role,
      clientSigner: input.clientSigner,
      notes: input.notes,
      paymentDays: input.paymentDays ?? 30,
    };
  }

  private formatMission(
    m: MissionRow & {
      role: string | null;
      clientSigner: string | null;
      notes: string | null;
      paymentDays: number;
      company: { id: number; name: string };
    },
  ) {
    return {
      id: m.id,
      company: m.company,
      tjm: m.tjm,
      startDate: formatDay(m.startDate),
      endDate: m.endDate && formatDay(m.endDate),
      role: m.role,
      clientSigner: m.clientSigner,
      notes: m.notes,
      paymentDays: m.paymentDays,
    };
  }

  // ---------------------------------------------------------------- Calendrier

  /**
   * Jours de la période, avec leur présence : celle saisie, sinon une journée pour
   * un jour ouvré compris dans une mission, sinon rien.
   */
  async days(userId: number, from: Date, to: Date) {
    const [missions, saved] = await Promise.all([
      this.prisma.mission.findMany({
        where: {
          userId,
          startDate: { lte: to },
          OR: [{ endDate: null }, { endDate: { gte: from } }],
        },
        select: { id: true, tjm: true, startDate: true, endDate: true },
        orderBy: { startDate: 'desc' },
      }),
      this.prisma.workDay.findMany({
        where: { userId, date: { gte: from, lte: to } },
      }),
    ]);
    const byDate = new Map(saved.map((d) => [formatDay(d.date), d]));
    const holidays = new Map<number, Map<string, string>>();
    const holidayOf = (d: Date) => {
      const y = d.getUTCFullYear();
      if (!holidays.has(y)) holidays.set(y, frenchHolidays(y));
      return holidays.get(y)!.get(formatDay(d)) ?? null;
    };
    const days = [];
    for (let t = from.getTime(); t <= to.getTime(); t += DAY_MS) {
      const date = new Date(t);
      const day = formatDay(date);
      const holiday = holidayOf(date);
      const weekend = isWeekend(date);
      // Missions triées de la plus récente : la dernière commencée l'emporte.
      const mission = missions.find(
        (m) => m.startDate <= date && (!m.endDate || m.endDate >= date),
      );
      // Week-ends et fériés ne se travaillent pas (le lundi de Pentecôte n'est pas férié ici) :
      // une ancienne saisie sur ces jours est ignorée.
      const off = weekend || !!holiday;
      const s = off ? undefined : byDate.get(day);
      const standard = mission && !off ? 1 : 0;
      const presence = s ? s.presence : standard;
      days.push({
        date: day,
        weekend,
        holiday,
        missionId: mission?.id ?? null,
        tjm: mission?.tjm ?? null,
        presence,
        /** Présence saisie à la main (différente de la règle par défaut). */
        saved: !!s,
      });
    }
    return days;
  }

  async calendar(userId: number, year: number) {
    const days = await this.days(userId, utcDay(year, 1, 1), utcDay(year, 12, 31));
    return {
      year,
      days: days.map(({ tjm: _tjm, ...d }) => d),
    };
  }

  /**
   * Présence d'un jour. Égale à la règle par défaut (journée travaillée si jour
   * ouvré de mission), ou null : la saisie est effacée.
   */
  async setDay(userId: number, day: string, input: { presence: number | null }) {
    const date = parseDay(day);
    const [d] = await this.days(userId, date, date);
    if (input.presence && (d.weekend || d.holiday))
      throw new BadRequestException(
        d.holiday
          ? `${d.holiday} : jour férié, pas de jour travaillé.`
          : 'Week-end : pas de jour travaillé.',
      );
    if (input.presence && !d.missionId)
      throw new BadRequestException(
        'Aucune mission ce jour-là : ajoute ou prolonge une mission.',
      );
    const standard = d.missionId && !d.weekend && !d.holiday ? 1 : 0;
    const presence = input.presence ?? standard;
    if (presence === standard) {
      await this.prisma.workDay.deleteMany({ where: { userId, date } });
    } else {
      await this.prisma.workDay.upsert({
        where: { userId_date: { userId, date } },
        create: { userId, date, presence },
        update: { presence },
      });
    }
    const [updated] = await this.days(userId, date, date);
    const { tjm: _tjm, ...rest } = updated;
    return rest;
  }

  /** Compte rendu d'activité d'une mission pour un mois (YYYY-MM). */
  async cra(userId: number, missionId: number, month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Mois invalide (AAAA-MM).');
    const [y, m] = month.split('-').map(Number);
    const mission = await this.prisma.mission.findFirst({
      where: { id: missionId, userId },
      include: missionInclude,
    });
    if (!mission) throw new NotFoundException(`Mission ${missionId} introuvable`);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true },
    });
    const days = (
      await this.days(userId, utcDay(y, m, 1), utcDay(y, m + 1, 0))
    ).filter(
      (d) =>
        d.missionId === missionId &&
        (d.presence > 0 || (!d.weekend && !d.holiday)),
    );
    const total = days.reduce((s, d) => s + d.presence, 0);
    return {
      month,
      consultant: user.name,
      mission: this.formatMission(mission),
      days: days.map((d) => ({
        date: d.date,
        presence: d.presence,
        saved: d.saved,
        weekend: d.weekend,
        holiday: d.holiday,
      })),
      total,
      amount: total * mission.tjm,
    };
  }

  // ---------------------------------------------------------------- Paramètres

  async parameters(userId: number) {
    await this.ensureDefaults(userId);
    const [rows, households] = await Promise.all([
      this.prisma.financeParameter.findMany({
        where: { userId },
        orderBy: [{ key: 'asc' }, { year: 'desc' }],
      }),
      this.prisma.household.findMany({ where: { userId }, orderBy: { year: 'desc' } }),
    ]);
    const now = today();
    return {
      parameters: PARAMETER_KEYS.map((key) => ({
        key,
        ...PARAMETER_INFO[key],
        expectedYear: expectedYear(key, now),
        years: rows
          .filter((r) => r.key === key)
          .map((r) => ({ year: r.year, value: r.value, updatedAt: r.updatedAt })),
      })),
      households: households.map(({ id: _id, userId: _u, ...h }) => h),
      householdExpectedYear: householdExpectedYear(now),
    };
  }

  /**
   * Taux de cotisations de l'année estimé par le modèle de l'URSSAF, d'après ce que l'EURL peut
   * verser (marge moins bénéfice laissé). Il ne dépend pas du taux saisi : l'appliquer suffit,
   * sans recalcul. EURL à l'IS seulement.
   */
  async socialRate(userId: number, year: number, now = new Date()) {
    return this.rateOf(userId, await this.summary(userId, year, now));
  }

  private async rateOf(userId: number, s: Awaited<ReturnType<FinanceService['summary']>>) {
    const rows = await this.prisma.financeParameter.findMany({
      where: { userId, key: 'SOCIAL' },
      select: { year: true, value: true },
    });
    const values = rows
      .map((r) => ({ year: r.year, value: r.value as unknown as SocialValue }))
      .sort((a, b) => Math.abs(a.year - s.year) - Math.abs(b.year - s.year) || a.year - b.year);
    const entered = values.find((r) => r.year === s.year)?.value.rate ?? null;
    // Création de la société : saisie une fois, elle vaut pour les autres années.
    const origin = values.find((r) => r.value.created)?.value;
    const created = origin?.created ?? null;
    const acre = origin?.acre ?? false;
    const common = { year: s.year, entered, created, acre };
    const none = (reason: 'UNSUPPORTED' | 'NO_CHARGES' | 'NO_PAY' | 'MODEL') =>
      ({ ...common, available: false as const, reason });

    if (s.selfEmployed || s.legalForm !== 'EURL' || s.taxRegime !== 'IS') return none('UNSUPPORTED');
    if (s.missing.includes('CHARGES')) return none('NO_CHARGES');
    const paid = s.margin - s.retained;
    try {
      const e = await estimateRate({ year: s.year, paid, created, acre });
      if (!e) return none('NO_PAY');
      const contributions = entered === null ? null : paid - paid / (1 + entered);
      return {
        ...common,
        available: true as const,
        rate: e.rate,
        contributions: round2(e.contributions),
        pay: round2(e.pay),
        scaleYear: e.scaleYear,
        /** Cotisations de l'année en plus (ou en moins) avec le taux estimé ; null : aucun taux saisi. */
        difference: contributions === null ? null : round2(e.contributions - contributions),
        off: entered !== null && rateOff(entered, e.rate),
      };
    } catch (e) {
      // Le modèle vient d'un paquet tiers : son échec ne doit bloquer ni la page ni les alertes.
      this.logger.error('Estimation du taux de cotisations impossible', e as Error);
      return none('MODEL');
    }
  }

  /** Écart entre le taux saisi et l'estimation, pour l'année en cours et la suivante. */
  private async rateAlerts(
    userId: number,
    current: Awaited<ReturnType<FinanceService['summary']>>,
    withNext: boolean,
    now: Date,
  ): Promise<FinanceAlert[]> {
    const rates = [await this.rateOf(userId, current)];
    if (withNext) rates.push(await this.socialRate(userId, current.year + 1, now));
    const type = NotificationType.SOCIAL_RATE_GAP;
    const alerts: FinanceAlert[] = [];
    for (const r of rates) {
      if (!r.available || !r.off || r.entered === null || r.difference === null) continue;
      const prefix = `${type}:${userId}:${r.year}`;
      const existing = await this.prisma.notification.findMany({
        where: { userId, type, dedupeKey: { startsWith: `${prefix}:` } },
        select: { dedupeKey: true },
      });
      const percent = (x: number) =>
        `${(x * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
      alerts.push({
        type,
        message:
          `Taux de cotisations ${r.year} : ${percent(r.rate)} estimé, ${percent(r.entered)} saisi, ` +
          `soit ${euros(Math.abs(r.difference))} de cotisations en ${r.difference < 0 ? 'moins' : 'plus'} sur l’année`,
        dedupeKey: rateAlertKey(prefix, r.entered, r.rate, existing.map((n) => n.dedupeKey)),
      });
    }
    return alerts;
  }

  async setParameter(userId: number, key: string, year: number, value: unknown) {
    const k = checkKey(key);
    checkYear(year);
    const error = invalidValue(k, value);
    if (error) throw new BadRequestException(error);
    // Charges au réel : les mois couverts par le relevé pro prennent leurs opérations.
    const v = (k === 'CHARGES' ? await this.withActuals(userId, year, value as ChargesValue) : value) as Prisma.InputJsonValue;
    // Charges et cotisations changent la rémunération : les mois écoulés sont figés avant.
    if (k === 'CHARGES' || k === 'SOCIAL') await this.freezeClosedMonths(userId);
    await this.prisma.financeParameter.upsert({
      where: { userId_key_year: { userId, key: k, year } },
      create: { userId, key: k, year, value: v },
      update: { value: v },
    });
  }

  async removeParameter(userId: number, key: string, year: number) {
    const k = checkKey(key);
    const { count } = await this.prisma.financeParameter.deleteMany({
      where: { userId, key: k, year },
    });
    if (!count) throw new NotFoundException('Valeur introuvable');
  }

  async setHousehold(userId: number, year: number, input: HouseholdInput) {
    checkYear(year);
    const minParts = input.couple ? 2 : 1;
    if (input.taxParts < minParts)
      throw new BadRequestException(
        `Au moins ${minParts} part${minParts > 1 ? 's' : ''} pour ${input.couple ? 'un couple' : 'une personne seule'}.`,
      );
    const monthly = (p: unknown) =>
      p == null ||
      (Array.isArray(p) &&
        p.length === 12 &&
        p.every((x) => x === null || (typeof x === 'number' && x >= 0 && x <= 1_000_000)));
    if (!monthly(input.payments))
      throw new BadRequestException('Rémunération versée invalide (un montant ou rien par mois)');
    if (!monthly(input.companyPerPayments))
      throw new BadRequestException('PER pro versé invalide (un montant ou rien par mois)');
    if (!monthly(input.companyLifeInsurancePayments))
      throw new BadRequestException('Assurance vie versée invalide (un montant ou rien par mois)');
    if (!monthly(input.dividends))
      throw new BadRequestException('Dividendes invalides (un montant ou rien par mois)');
    if (!monthly(input.savingsTransfers) || input.savingsTransfers?.some((x) => x === null))
      throw new BadRequestException('Versements vers les livrets invalides (un montant par mois)');
    // Les mois écoulés gardent les montants d'avant le changement (réoptimisation…).
    await this.freezeClosedMonths(userId);
    const data = {
      ...input,
      payments: input.payments ?? Prisma.DbNull,
      companyPerPayments: input.companyPerPayments ?? Prisma.DbNull,
      companyLifeInsurancePayments: input.companyLifeInsurancePayments ?? Prisma.DbNull,
      dividends: input.dividends ?? Prisma.DbNull,
      savingsTransfers: input.savingsTransfers?.some((x) => x > 0)
        ? input.savingsTransfers.map((x) => Math.round(x * 100) / 100)
        : Prisma.DbNull,
    };
    await this.prisma.household.upsert({
      where: { userId_year: { userId, year } },
      create: { userId, year, ...data },
      update: data,
    });
  }

  async removeHousehold(userId: number, year: number) {
    const { count } = await this.prisma.household.deleteMany({ where: { userId, year } });
    if (!count) throw new NotFoundException('Foyer introuvable');
  }

  /**
   * Valeur saisie pour l'année, sinon rien. Seule exception : un barème officiel
   * (impôt, CAF) pas encore publié à cette date reprend le plus récent avant lui,
   * à titre provisoire. Jamais la valeur d'une année postérieure.
   */
  private async parameter<K extends ParameterKey>(
    userId: number,
    key: K,
    year: number,
    now: Date,
  ) {
    const notPublished = OFFICIAL.includes(key) && year > expectedYear(key, today(now));
    const row = await this.prisma.financeParameter.findFirst({
      where: { userId, key, year: notPublished ? { lte: year } : year },
      orderBy: { year: 'desc' },
    });
    return row
      ? { year: row.year, value: row.value as unknown as ParameterValues[K] }
      : null;
  }

  // ---------------------------------------------------------------- Synthèse

  /**
   * Projection de l'année : chiffre d'affaires (jours faits et prévus), charges,
   * rémunération, impôt du foyer et position face au plafond CAF (ressources de
   * l'année N, qui comptent pour les allocations de N + 2).
   */
  /**
   * Épargne du foyer versée chaque mois : le réel des relevés là où ils le donnent, sinon le
   * prévu du foyer (assurances vie et PER perso lissés, livrets mois par mois).
   */
  private async savedByMonth(
    userId: number,
    year: number,
    h: { perSelf: number; perPartner: number; scheduledSavings: number; savingsTransfers: unknown } | null,
  ) {
    const where = { userId, account: 'PERSO' };
    const [rows, bounds] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { ...where, category: { in: SAVINGS_NAMES }, date: { gte: utcDay(year, 1, 1), lte: utcDay(year, 12, 31) } },
        select: { date: true, amount: true, category: true },
      }),
      this.prisma.bankTransaction.aggregate({
        where: { ...where, fitid: { not: null } },
        _min: { date: true },
        _max: { date: true },
      }),
    ]);
    const twelve = (x: number) => Array<number>(12).fill(x);
    const { flows, actual } = savingsFlows(
      {
        savings: (h?.savingsTransfers as number[] | null | undefined) ?? twelve(0),
        lifeInsurance: twelve(Math.round(h?.scheduledSavings ?? 0)),
        per: twelve(Math.round(((h?.perSelf ?? 0) + (h?.perPartner ?? 0)) / 12)),
      },
      rows.map((r) => ({ ...r, date: formatDay(r.date) })),
      year,
      bounds._min.date && formatDay(bounds._min.date),
      bounds._max.date && formatDay(bounds._max.date),
    );
    return { ...flows, actual };
  }

  async summary(userId: number, year: number, now = new Date()) {
    checkYear(year);
    await this.ensureDefaults(userId);
    const day = formatDay(today(now));
    const [days, chargesP, socialP, taxP, household, missions] = await Promise.all([
      this.days(userId, utcDay(year, 1, 1), utcDay(year, 12, 31)),
      this.parameter(userId, 'CHARGES', year, now),
      this.parameter(userId, 'SOCIAL', year, now),
      this.parameter(userId, 'TAX', year, now),
      this.household(userId, year),
      this.prisma.mission.findMany({
        where: { userId },
        orderBy: { startDate: 'desc' },
        select: { id: true, tjm: true, startDate: true, endDate: true },
      }),
    ]);

    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      days: 0,
      revenue: 0,
    }));
    const done = { days: 0, revenue: 0 };
    const planned = { days: 0, revenue: 0 };
    for (const d of days) {
      if (!d.presence || !d.tjm) continue;
      const revenue = d.presence * d.tjm;
      const m = months[Number(d.date.slice(5, 7)) - 1];
      m.days += d.presence;
      m.revenue += revenue;
      const bucket = d.date <= day ? done : planned;
      bucket.days += d.presence;
      bucket.revenue += revenue;
    }
    const revenue = done.revenue + planned.revenue;
    const charges = chargesP?.value.items ?? [];
    const chargesTotal = chargesCost(charges);
    const socialRate = socialP?.value.rate ?? 0;
    const partnerIncome = household?.partnerIncome ?? 0;
    const partnerNet = household ? partnerNetOf(household) : 0;
    // Année en entreprise individuelle : bénéfice déclaré, sans abattement de 10 %.
    const selfEmployed = household?.selfEmployedIncome ?? null;
    const regime = regimeOf(household);
    // Bénéfice laissé dans la société : IS au lieu d'être versé (à l'IR, imposé chez toi).
    const retained = regime.retained ? (household?.retainedProfit ?? 0) : 0;
    // PER payé par l'EURL (154 bis) : pris sur ta rémunération, hors versements personnels.
    const companyPer = household ? companyPerOf(household) : 0;
    const legalForm = household ? legalFormOf(household) : 'EURL';
    // Dividendes versés dans l'année : prélèvements, impôt, ressources CAF.
    const dividends = dividendsOf(household, socialRate, year);
    // Assurance vie à ton nom payée par l'EURL : rémunération imposable, versée à l'assureur.
    const lifeInsurance = selfEmployed === null ? (household?.companyLifeInsurance ?? 0) : 0;
    const personalPer = household ? household.perSelf + household.perPartner : 0;
    const pay = remuneration(revenue, chargesTotal, socialRate, retained, companyPer, lifeInsurance);
    const corporate = regime.ir ? 0 : corporateTax(pay.retained);
    // SASU à l'IR : le bénéfice laissé est imposé chez toi, avec les prélèvements sociaux.
    const quotaShare = regime.ir && !regime.tns ? pay.retained : 0;
    const quotaLevies = quotaShare * capitalLevyRate(year);
    const own = selfEmployed ?? pay.net;
    // Revenus sans abattement : bénéfice d'entreprise individuelle ou d'EURL à l'IR.
    const freeOwn = selfEmployed !== null || regime.irProfit;
    const tax =
      taxP && household
        ? incomeTax(taxP.value, {
            couple: household.couple,
            parts: household.taxParts,
            ...(!freeOwn
              ? { incomes: [pay.net, partnerIncome], freeIncomes: [...(dividends ? [dividends.taxable] : []), quotaShare] }
              : { incomes: [partnerIncome], freeIncomes: [own] }),
            perDeduction: personalPer,
            deductions: dividends?.deductible ?? 0,
            reductions: household.taxReductions,
          })
        : null;
    // Dividendes au prélèvement forfaitaire : 12,8 % en plus du barème.
    const flatTax = Math.round(dividends?.flatTax ?? 0);
    const dividendsNet = dividends ? dividends.gross - dividends.socialLevies : 0;
    // Sans cotisations ni charges de l'année, la rémunération n'est pas calculable
    // (sauf en entreprise individuelle : le bénéfice est saisi).
    const payKnown = selfEmployed !== null || (!!socialP && !!chargesP);
    const allowances = await this.allowancesReceived(
      userId,
      year,
      household?.cafChildren ?? null,
      now,
    );
    const net =
      own +
      partnerNet +
      dividendsNet -
      quotaLevies -
      (tax ? tax.tax + flatTax : 0) +
      (allowances.available ? allowances.annual : 0);

    // TJM de référence pour les jours restants : mission en cours à une date de l'année
    // affichée (aujourd'hui pour l'année en cours, le 1er janvier pour une année à venir,
    // le 31 décembre pour une année passée), sinon la plus récente commencée avant sa fin.
    const todayDate = parseDay(day);
    const yearStart = utcDay(year, 1, 1);
    const yearEnd = utcDay(year, 12, 31);
    const refDate = todayDate < yearStart ? yearStart : todayDate > yearEnd ? yearEnd : todayDate;
    const current =
      missions.find((m) => m.startDate <= refDate && (!m.endDate || m.endDate >= refDate)) ??
      missions.find((m) => m.startDate <= yearEnd) ??
      missions[0];

    return {
      year,
      today: day,
      revenue: {
        total: round2(revenue),
        done: { days: done.days, revenue: round2(done.revenue) },
        planned: { days: planned.days, revenue: round2(planned.revenue) },
        months: months.map((m) => ({ ...m, revenue: round2(m.revenue) })),
      },
      charges: {
        year: chargesP?.year ?? null,
        items: charges,
        total: round2(chargesTotal),
      },
      social: { year: socialP?.year ?? null, rate: socialRate },
      margin: round2(pay.margin),
      /** Bénéfice laissé dans l'EURL, son IS et la trésorerie qui reste. */
      retained: round2(pay.retained),
      corporateTax: corporate,
      treasury: round2(pay.retained - corporate),
      contributions: round2(pay.contributions),
      /** PER payé par l'EURL, pris sur la rémunération (154 bis) ; 0 sinon. */
      companyPer: round2(pay.companyPer),
      /** Assurance vie payée par l'EURL, comprise dans remuneration ; 0 sinon. */
      companyLifeInsurance: round2(pay.companyLifeInsurance),
      /** Rémunération nette du gérant (imposable), ou bénéfice déclaré en entreprise individuelle. */
      remuneration: round2(own),
      /** Versée sur ton compte : remuneration moins l'assurance vie payée par l'EURL. */
      remunerationPaid: round2(own - pay.companyLifeInsurance),
      selfEmployed: selfEmployed !== null,
      /** Forme de la société ; null en entreprise individuelle. */
      legalForm,
      /** Régime fiscal de la société (IS ou IR) ; null en entreprise individuelle. */
      taxRegime: selfEmployed !== null ? null : regime.ir ? ('IR' as const) : ('IS' as const),
      /** SASU à l'IR : bénéfice laissé imposé chez toi, et ses prélèvements sociaux. */
      quotaShare: round2(quotaShare),
      quotaLevies: round2(quotaLevies),
      /** Dividendes versés dans l'année ; null : aucun. */
      dividends: dividends && {
        gross: round2(dividends.gross),
        threshold: dividends.threshold === null ? null : round2(dividends.threshold),
        excess: round2(dividends.excess),
        socialLevies: round2(dividends.socialLevies),
        contributions: round2(dividends.contributions),
        withheld: round2(dividends.withheld),
        flatTax,
        taxable: round2(dividends.taxable),
        deductible: round2(dividends.deductible),
        cafResources: round2(dividends.cafResources),
        received: round2(dividends.received),
        /** Brut moins prélèvements sociaux, avant impôt : compté dans le revenu du foyer. */
        net: round2(dividendsNet),
        progressive: household!.dividendsProgressive,
      },
      household,
      /** Épargne du foyer mois par mois ; actual : comptes suivis d'après les relevés. */
      saved: await this.savedByMonth(userId, year, household),
      partnerIncome,
      partnerNet,
      /** Ce qui arrive sur les comptes avant impôt : le net à payer du conjoint. */
      householdIncome: round2(own + partnerNet + dividendsNet),
      tax: tax && {
        year: taxP!.year,
        allowance: round2(tax.allowance),
        taxable: round2(tax.taxable),
        beforeDecote: Math.round(tax.afterCap),
        decote: Math.round(tax.decote),
        beforeReductions: tax.beforeReductions,
        reductions: tax.reductions,
        /** Impôt forfaitaire de 12,8 % sur les dividendes, compris dans amount. */
        dividendFlatTax: flatTax,
        amount: tax.tax + flatTax,
      },
      allowances,
      net: round2(net),
      netMonthly: round2(net / 12),
      /** Valeurs de l'année non saisies (rémunération incalculable sans SOCIAL ni CHARGES). */
      missing: [
        ...(chargesP || selfEmployed !== null ? [] : ['CHARGES' as const]),
        ...(socialP || selfEmployed !== null ? [] : ['SOCIAL' as const]),
        ...(household ? [] : ['HOUSEHOLD' as const]),
        ...(taxP ? [] : ['TAX' as const]),
      ],
      caf: await this.caf(userId, year, now, {
        payKnown,
        net: pay.net,
        selfEmployed,
        revenue,
        chargesTotal,
        socialRate,
        retained: pay.retained,
        companyPer: pay.companyPer,
        dividends,
        freeOwn,
        quotaShare,
        household,
        allowance: taxP?.value.allowance ?? null,
        taxValue: taxP?.value ?? null,
        tjm: current?.tjm ?? null,
      }),
    };
  }

  private async caf(
    userId: number,
    year: number,
    now: Date,
    o: {
      payKnown: boolean;
      net: number;
      selfEmployed: number | null;
      revenue: number;
      chargesTotal: number;
      socialRate: number;
      retained: number;
      companyPer: number;
      dividends: ReturnType<typeof dividendsOf>;
      /** Revenu sans abattement (EURL à l'IR) ; le bénéfice d'entreprise individuelle passe par selfEmployed. */
      freeOwn: boolean;
      /** SASU à l'IR : bénéfice laissé, imposé chez toi. */
      quotaShare: number;
      household: Awaited<ReturnType<FinanceService['household']>>;
      allowance: ParameterValues['TAX']['allowance'] | null;
      taxValue: ParameterValues['TAX'] | null;
      tjm: number | null;
    },
  ) {
    const allowanceYear = year + 2;
    const ceilingsP = await this.parameter(userId, 'CAF', allowanceYear, now);
    const children = o.household?.cafChildren ?? 0;
    const ceilings = ceilingsP && cafCeilings(ceilingsP.value, children);
    if (!o.payKnown || !o.household || !o.allowance || !ceilingsP || !ceilings) {
      return {
        allowanceYear,
        available: false as const,
        reason: !o.payKnown
          ? 'PAY'
          : !o.household
          ? 'HOUSEHOLD'
          : !ceilingsP
            ? 'CEILINGS'
            : !ceilings
              ? 'CHILDREN'
              : 'TAX',
      };
    }
    const partnerIncome = o.household.partnerIncome;
    const resources =
      o.selfEmployed !== null
        ? cafResources([partnerIncome], o.allowance, [o.selfEmployed])
        : o.freeOwn
          ? cafResources([partnerIncome], o.allowance, [o.net])
          : cafResources([o.net, partnerIncome], o.allowance, [o.dividends?.cafResources ?? 0, o.quotaShare]);
    // Marge en chiffre d'affaires : calcul propre à l'EURL, sans objet en entreprise individuelle.
    const margin =
      o.selfEmployed === null
        ? maxRevenueUnder(ceilings.tier1, {
            charges: o.chargesTotal,
            socialRate: o.socialRate,
            partnerIncome,
            allowance: o.allowance,
            retained: o.retained,
            companyPer: o.companyPer,
            otherResources: (o.dividends?.cafResources ?? 0) + o.quotaShare,
            ownFree: o.freeOwn,
          }) - o.revenue
        : null;
    const tier = resources <= ceilings.tier1 ? 0 : resources <= ceilings.tier2 ? 1 : 2;
    const ratio = resources / ceilings.tier1;
    // Taux plein, divisé par 2 entre les plafonds, par 4 au-delà.
    const full = ceilingsP.value.monthly ?? null;
    const monthly = (t: number) => round2(full! / [1, 2, 4][t]);
    const estimate = full === null ? null : cafMonthly(full, resources, ceilings);
    // Dépasser le plafond : bilan pour le foyer (calcul propre à l'EURL).
    const h = o.household;
    // Calcul propre à la société à l'IS : rémunération abattue, bénéfice laissé soumis à l'IS.
    const isCompany = o.selfEmployed === null && !o.freeOwn && o.quotaShare === 0 && o.household.taxRegime !== 'IR';
    const tradeoff =
      isCompany && full !== null && o.taxValue
        ? cafTradeoff(o.revenue, {
            tax: o.taxValue,
            couple: h.couple,
            parts: h.taxParts,
            perDeduction: h.perSelf + h.perPartner - o.companyPer,
            reductions: h.taxReductions,
            partnerIncome,
            partnerNet: partnerNetOf(h),
            charges: o.chargesTotal,
            socialRate: o.socialRate,
            retained: o.retained,
            companyPer: o.companyPer,
            dividends: o.dividends,
            full,
            ceilings,
          })
        : null;
    const point = (p: NonNullable<typeof tradeoff>['current']) => ({
      revenue: round2(p.revenue),
      remuneration: round2(p.remuneration),
      tax: p.tax,
      allowances: round2(p.allowances),
      net: round2(p.net),
    });
    return {
      allowanceYear,
      available: true as const,
      ceilingsYear: ceilingsP.year,
      children,
      tier1: ceilings.tier1,
      tier2: ceilings.tier2,
      resources: round2(resources),
      ratio: round2(ratio),
      status:
        resources > ceilings.tier1
          ? ('EXCEEDED' as const)
          : ratio >= CAF_WARNING_RATIO
            ? ('NEAR' as const)
            : ('OK' as const),
      tier,
      /** Chiffre d'affaires encore possible (négatif : dépassement) avant le premier plafond. */
      revenueMargin: margin === null ? null : round2(margin),
      tjm: o.tjm,
      /** Jours de mission encore possibles au TJM de référence (par demi-journée). */
      daysMargin: margin !== null && o.tjm ? Math.floor((margin / o.tjm) * 2) / 2 : null,
      amounts:
        full === null
          ? null
          : { year: ceilingsP.year, monthly: [monthly(0), monthly(1), monthly(2)] },
      /** Montant mensuel attendu, complément dégressif compris. */
      monthly: estimate && round2(estimate.monthly),
      supplement: estimate && round2(estimate.supplement),
      /**
       * Revenu du foyer (allocations de N + 2 comprises) au chiffre d'affaires du plafond,
       * à la perte maximale, et pour l'année ; seuil à partir duquel dépasser redevient rentable.
       */
      tradeoff: tradeoff && {
        ceiling: point(tradeoff.ceiling),
        worst: point(tradeoff.worst),
        current: point(tradeoff.current),
        breakEven: tradeoff.breakEven === null ? null : round2(tradeoff.breakEven),
      },
    };
  }

  // ---------------------------------------------------------- Trésorerie

  /**
   * Trésorerie de l'EURL mois par mois sur l'exercice civil : factures encaissées selon le
   * délai de paiement de chaque mission, charges à leur mois, rémunération, cotisations et
   * PER payé par l'EURL lissés, acomptes et solde d'IS. Mêmes montants annuels que la synthèse.
   */
  async cashflow(userId: number, year: number, now = new Date()) {
    const r = await this.simulate(userId, year, now);
    if (!r.available) return { year, available: false as const, reason: r.reason };
    const { s, c, opening, openingSource, previous, beforePrevious, previousPay, previousSelfEmployed, contributions } = r;
    return {
      year,
      available: true as const,
      /**
       * Solde au 1er janvier (ou à l'ouverture) : saisi avec l'entreprise, sinon repris du
       * 31 décembre N − 1 simulé ; null : inconnu, la simulation part de 0.
       */
      openingCash: opening === null ? null : round2(opening),
      openingSource,
      /** Réserve de sécurité, saisie avec l'entreprise. */
      floor: s.household?.cashFloor ?? 0,
      /** Rémunération minimale du mois : forcée avec l'entreprise, sinon d'après le nécessaire. */
      minPay: r.minPay,
      minPaySource: r.minPaySource,
      need: r.need,
      /**
       * Rémunération d'un mois avant ajustement : le total de l'année moins les mois saisis ou
       * figés, réparti sur les autres.
       */
      basePay: round2(c.base.pay),
      /** PER pro et cotisations (hors régularisation) d'un mois ni saisi ni figé. */
      basePer: round2(c.base.companyPer),
      baseContributions: round2(c.base.contributions),
      /** Mois écoulés figés : janvier à ce mois ; 0 : aucun. */
      frozenMonth: frozenMonths(s.household?.frozen)?.month ?? 0,
      /** Première année : mois d'ouverture du compte ; null : ouvert toute l'année. */
      accountOpenMonth: s.household?.accountOpenMonth ?? null,
      /** Rémunération de l'année non versée avant le 31 décembre à cause du seuil. */
      payDeferred: round2(c.payDeferred),
      /**
       * Rémunération de N − 1 restant à verser au 1er janvier, d'après la simulation de N − 1 ;
       * null : N − 1 pas simulable (foyer, solde au 1er janvier ou paramètres manquants).
       */
      previousPay: previousPay === null ? null : round2(previousPay),
      /** N − 1 en entreprise individuelle : ses factures ne sont pas encaissées par l'EURL. */
      previousSelfEmployed,
      /** Reste de N − 1 encore dû au 31 décembre. */
      previousPayLeft: round2(c.previousPayLeft),
      months: c.months.map((m) => ({
        month: m.month,
        receipts: round2(m.receipts),
        receiptsFrom: m.receiptsFrom
          .map((f) => ({ ...f, amount: round2(f.amount) }))
          .sort((a, b) => a.year - b.year || a.month - b.month),
        charges: round2(m.charges),
        pay: round2(m.pay),
        previousPay: round2(m.previousPay),
        payEntered: m.payEntered,
        frozen: m.frozen,
        companyPerEntered: m.companyPerEntered,
        companyLifeInsuranceEntered: m.companyLifeInsuranceEntered,
        active: m.active,
        companyPer: round2(m.companyPer),
        companyLifeInsurance: round2(m.companyLifeInsurance),
        dividends: round2(m.dividends),
        /** Dividendes arrivés sur ton compte : brut moins prélèvements sociaux et acompte d'impôt. */
        dividendsReceived: round2(s.dividends && s.dividends.gross > 0 ? (m.dividends * s.dividends.received) / s.dividends.gross : 0),
        contributions: round2(m.contributions),
        corporateTax: round2(m.corporateTax),
        flow: round2(m.flow),
        balance: round2(m.balance),
      })),
      closing: round2(c.closing),
      lowest: { month: c.lowest.month, balance: round2(c.lowest.balance) },
      receivables: round2(c.receivables),
      corporateTax: { current: s.corporateTax, previous, beforePrevious, due: c.corporateTaxDue },
      contributions: {
        due: round2(contributions.due),
        previous: round2(contributions.previous),
        debits: contributions.debits,
        paid: round2(contributions.paid),
        gap: round2(contributions.gap),
      },
      charges: s.charges.items,
      /** Factures émises connues (connecteur) : elles remplacent l'estimation de leur mois travaillé. */
      invoices: r.issued.map((i) => ({ ...i.work, number: i.number, issuedOn: i.issuedOn })),
    };
  }

  /**
   * Simulation de trésorerie d'une année. La rémunération de N − 1 non versée au
   * 31 décembre N − 1 (charge à payer) est versée en priorité en début d'année ; elle
   * vient de la simulation de N − 1, si son foyer donne le solde au 1er janvier.
   */
  private async simulate(
    userId: number,
    year: number,
    now: Date,
    depth = 0,
  ): Promise<
    | { available: false; reason: 'SELF_EMPLOYED' | 'PAY' }
    | {
        available: true;
        s: Awaited<ReturnType<FinanceService['summary']>>;
        c: ReturnType<typeof cashFlow>;
        opening: number | null;
        openingSource: 'entered' | 'previous' | null;
        previous: number;
        beforePrevious: number;
        previousPay: number | null;
        previousSelfEmployed: boolean;
        minPay: number;
        minPaySource: 'entered' | 'need' | null;
        need: Need;
        issued: Invoice[];
        contributions: {
          due: number;
          previous: number;
          debits: boolean;
          paid: number;
          gap: number;
        };
      }
  > {
    const s = await this.summary(userId, year, now);
    if (s.selfEmployed) return { available: false, reason: 'SELF_EMPLOYED' };
    if (s.missing.includes('CHARGES') || s.missing.includes('SOCIAL'))
      return { available: false, reason: 'PAY' };

    // Délai de paiement jusqu'à 120 jours : le travail d'août N − 1 peut encore tomber en janvier.
    const [days, missions, previous, beforePrevious, issued] = await Promise.all([
      this.days(userId, utcDay(year - 1, 8, 1), utcDay(year, 12, 31)),
      this.prisma.mission.findMany({ where: { userId }, select: { id: true, paymentDays: true } }),
      this.corporateTaxOf(userId, year - 1, now),
      this.corporateTaxOf(userId, year - 2, now),
      loadInvoices(this.prisma, userId),
    ]);
    const delay = new Map(missions.map((m) => [m.id, m.paymentDays]));
    // N − 1 en entreprise individuelle : son travail est encaissé par l'EI, pas par l'EURL.
    const before = await this.household(userId, year - 1);
    const previousSelfEmployed = !!before && before.selfEmployedIncome !== null;
    const invoices = new Map<string, { year: number; month: number; amount: number; paymentDays: number }>();
    for (const d of days) {
      if (!d.presence || !d.tjm || d.missionId === null) continue;
      const y = Number(d.date.slice(0, 4));
      if (previousSelfEmployed && y < year) continue;
      const m = Number(d.date.slice(5, 7));
      const k = `${y}-${m}-${d.missionId}`;
      const inv = invoices.get(k) ?? { year: y, month: m, amount: 0, paymentDays: delay.get(d.missionId) ?? 30 };
      inv.amount += d.presence * d.tjm;
      invoices.set(k, inv);
    }

    // Simulation de N − 1, si elle part d'un solde connu (saisi, ou repris de N − 2) : reste
    // de sa rémunération, et son solde au 31 décembre pour un 1er janvier non saisi. Rien
    // après une année en entreprise individuelle, ni l'année d'ouverture du compte.
    const newCompany = s.household?.accountOpenMonth != null;
    let previousPay: number | null = previousSelfEmployed || newCompany ? 0 : null;
    let previousClosing: number | null = null;
    if (!previousSelfEmployed && !newCompany && depth < 5 && before) {
      const p = await this.simulate(userId, year - 1, now, depth + 1);
      if (p.available && p.opening !== null) {
        previousPay = p.c.payDeferred + p.c.previousPayLeft;
        previousClosing = p.c.closing;
      }
    }

    // Cotisations : prélèvements URSSAF saisis, sinon lissées ; régularisation de N − 1.
    const debits = (await this.parameter(userId, 'SOCIAL', year, now))?.value.debits ?? null;
    const catchUp =
      previousSelfEmployed || newCompany ? 0 : await this.contributionGap(userId, year - 1, now);

    // Solde au 1er janvier : saisi, sinon celui du 31 décembre N − 1 simulé.
    const entered = s.household?.openingCash ?? null;
    const opening = entered ?? previousClosing;
    // Rémunération minimale : forcée, sinon de quoi couvrir le nécessaire du foyer.
    const need = await this.needOf(userId, year, s);
    const forced = s.household?.minPay ?? null;
    const minPay = forced ?? need.minPay ?? 0;
    const minPaySource = forced !== null ? ('entered' as const) : need.minPay !== null ? ('need' as const) : null;
    const openingSource = entered !== null ? ('entered' as const) : opening !== null ? ('previous' as const) : null;
    const c = cashFlow({
      year,
      openingCash: opening ?? 0,
      // Factures réelles, si un connecteur les donne : elles remplacent l'estimation de leur mois.
      invoices: withInvoices(
        [...invoices.values()],
        issued.invoices.filter((i) => !(previousSelfEmployed && i.work.year < year)),
        issued.settled,
        formatDay(today(now)),
      ),
      charges: s.charges.items,
      pay: s.remuneration - s.companyLifeInsurance,
      companyPer: s.companyPer,
      companyLifeInsurance: s.companyLifeInsurance,
      dividends: s.household ? dividendMonths(s.household.dividends) : null,
      // Cotisations TNS sur les dividendes (EURL, au-delà du seuil) : appelées par l'URSSAF avec les autres.
      contributions: s.contributions + (s.dividends?.contributions ?? 0),
      corporateTax: s.corporateTax,
      corporateTaxPrevious: previous,
      corporateTaxBeforePrevious: beforePrevious,
      floor: Math.max(0, s.household?.cashFloor ?? 0),
      minPay,
      previousPay: previousPay ?? 0,
      startMonth: s.household?.accountOpenMonth ?? null,
      payments: (s.household?.payments as (number | null)[] | null) ?? null,
      companyPerPayments: (s.household?.companyPerPayments as (number | null)[] | null) ?? null,
      companyLifeInsurancePayments: (s.household?.companyLifeInsurancePayments as (number | null)[] | null) ?? null,
      frozen: frozenMonths(s.household?.frozen),
      contributionDebits: debits,
      contributionsCatchUp: catchUp,
    });
    const due = s.contributions + (s.dividends?.contributions ?? 0);
    const contributions = {
      /** Cotisations de l'année, calculées sur la rémunération (et les dividendes au-delà du seuil). */
      due,
      /** Régularisation de N − 1 (négative : trop prélevé). */
      previous: catchUp,
      /** Prélèvements URSSAF saisis pour l'année. */
      debits: debits !== null,
      paid: c.months.reduce((t, m) => t + m.contributions, 0),
      /** Reste à régulariser en N + 1 (négatif : trop prélevé) ; 0 sans prélèvements saisis. */
      gap: debits ? due + catchUp - debits.reduce((t, d) => t + d, 0) : 0,
    };
    return {
      available: true,
      s,
      c,
      opening,
      openingSource,
      previous,
      beforePrevious,
      previousPay,
      previousSelfEmployed,
      minPay,
      minPaySource,
      need,
      contributions,
      issued: issued.invoices,
    };
  }

  /**
   * Nécessaire du foyer par mois : le train de vie moyen du Budget s'il est tenu (sans les
   * dépenses hors train de vie, payées par l'épargne), sinon les dépenses saisies dans
   * Optimisation ; plus l'épargne programmée vers les assurances vie et les livrets. Et la
   * rémunération minimale qui en découle : ce que l'EURL doit verser chaque mois pour le couvrir,
   * avec le PER perso et l'impôt, moins le salaire du conjoint et les allocations.
   */
  async needOf(userId: number, year: number, s: Awaited<ReturnType<FinanceService['summary']>>): Promise<Need> {
    const [budget, goals] = await Promise.all([
      this.budget.get(userId, year),
      this.prisma.financeGoals.findUnique({ where: { userId } }),
    ]);
    // Budget tenu pour l'année : des lignes, ou des dépenses réelles relevées.
    const kept = budget.lines.length > 0 || budget.totals.some((t) => t.actual > 0);
    const total = (xs: { estimated: number }[]) => xs.reduce((t, x) => t + x.estimated, 0);
    const expenses = kept ? round2((total(budget.totals) - total(budget.exceptionalTotals)) / 12) : null;
    const stored = ((goals?.value ?? {}) as { need?: number }).need ?? 0;
    const entered = stored > 0 ? stored : null;
    const h = s.household;
    const transfers = (h?.savingsTransfers as number[] | null) ?? [];
    const scheduled = round2((h?.scheduledSavings ?? 0) + transfers.reduce((t, x) => t + x, 0) / 12);
    const base = expenses ?? entered;
    const monthly = base === null || base + scheduled <= 0 ? null : Math.round(base + scheduled);
    let minPay: number | null = null;
    if (monthly !== null && h && s.tax) {
      const per = (h.perSelf + h.perPartner) / 12;
      const tax = (s.tax.amount - (s.dividends?.withheld ?? 0)) / 12;
      const allowances = s.allowances.available ? s.allowances.annual / 12 : 0;
      minPay = Math.max(0, Math.round(monthly + per + tax - s.partnerNet / 12 - allowances));
    }
    return {
      expenses,
      entered,
      scheduled,
      monthly,
      source: expenses !== null ? 'budget' : entered !== null ? 'entered' : null,
      minPay,
      savingsYear: round2(transfers.reduce((t, x) => t + x, 0)),
      exceptionalYear: kept ? round2(total(budget.exceptionalTotals)) : 0,
    };
  }

  /**
   * Cotisations d'une année restant à régulariser l'année suivante : dues (sur la
   * rémunération) plus la régularisation de l'année d'avant, moins les prélèvements
   * URSSAF saisis. 0 sans prélèvements saisis (cotisations lissées, donc payées), en
   * entreprise individuelle ou sans foyer.
   */
  private async contributionGap(userId: number, year: number, now: Date, depth = 0): Promise<number> {
    const h = await this.household(userId, year);
    if (!h || h.selfEmployedIncome !== null) return 0;
    const debits = (await this.parameter(userId, 'SOCIAL', year, now))?.value.debits;
    if (!debits) return 0;
    const s = await this.summary(userId, year, now);
    const before =
      h.accountOpenMonth == null && depth < 5
        ? await this.contributionGap(userId, year - 1, now, depth + 1)
        : 0;
    return s.contributions + (s.dividends?.contributions ?? 0) + before - debits.reduce((t, d) => t + d, 0);
  }

  /** IS d'un exercice : celui du bénéfice laissé dans l'EURL ; 0 sans foyer ou en entreprise individuelle. */
  private async corporateTaxOf(userId: number, year: number, now: Date) {
    const h = await this.household(userId, year);
    if (!h || h.selfEmployedIncome !== null || irOf(h) || !h.retainedProfit) return 0;
    const [days, chargesP, socialP] = await Promise.all([
      this.days(userId, utcDay(year, 1, 1), utcDay(year, 12, 31)),
      this.parameter(userId, 'CHARGES', year, now),
      this.parameter(userId, 'SOCIAL', year, now),
    ]);
    const revenue = days.reduce((s, d) => s + (d.tjm ? d.presence * d.tjm : 0), 0);
    const charges = chargesCost(chargesP?.value.items ?? []);
    const pay = remuneration(revenue, charges, socialP?.value.rate ?? 0, h.retainedProfit);
    return corporateTax(pay.retained);
  }

  /** Rémunération nette du gérant sur une année, d'après le calendrier ; null sans cotisations ni charges. */
  private async remunerationOf(userId: number, year: number, now: Date, retained = 0, companyPer = 0) {
    const [days, chargesP, socialP] = await Promise.all([
      this.days(userId, utcDay(year, 1, 1), utcDay(year, 12, 31)),
      this.parameter(userId, 'CHARGES', year, now),
      this.parameter(userId, 'SOCIAL', year, now),
    ]);
    if (!chargesP || !socialP) return null;
    const revenue = days.reduce((s, d) => s + (d.tjm ? d.presence * d.tjm : 0), 0);
    const charges = chargesCost(chargesP?.value.items ?? []);
    return remuneration(revenue, charges, socialP?.value.rate ?? 0, retained, companyPer).net;
  }

  /**
   * Allocations familiales perçues dans l'année N : elles dépendent des ressources
   * du foyer en N − 2, comparées aux plafonds de N, avec les enfants à charge en N.
   * Non calculables tant que le foyer, les cotisations et les charges de N − 2 ne
   * sont pas saisis.
   */
  private async allowancesReceived(
    userId: number,
    year: number,
    children: number | null,
    now: Date,
  ) {
    const incomeYear = year - 2;
    const [past, cafP, taxP] = await Promise.all([
      this.prisma.household.findUnique({
        where: { userId_year: { userId, year: incomeYear } },
      }),
      this.parameter(userId, 'CAF', year, now),
      this.parameter(userId, 'TAX', incomeYear, now),
    ]);
    const missing = (reason: 'INCOME_YEAR' | 'CEILINGS' | 'AMOUNT' | 'TAX') => ({
      incomeYear,
      available: false as const,
      reason,
    });
    if (!past) return missing('INCOME_YEAR');
    const kids = children ?? past.cafChildren;
    if (!cafP) return missing('CEILINGS');
    const ceilings = cafCeilings(cafP.value, kids);
    const base = { incomeYear, available: true as const, ceilingsYear: cafP.year, children: kids };
    // Moins de 2 enfants à charge : pas d'allocations familiales.
    if (!ceilings) return { ...base, resources: null, tier: null, monthly: 0, supplement: 0, annual: 0 };
    if (cafP.value.monthly === null) return missing('AMOUNT');
    if (!taxP) return missing('TAX');
    let resources: number;
    if (past.selfEmployedIncome !== null) {
      resources = cafResources([past.partnerIncome], taxP.value.allowance, [past.selfEmployedIncome]);
    } else {
      const r = regimeOf(past);
      const pastRetained = r.retained ? past.retainedProfit : 0;
      const pastNet = await this.remunerationOf(userId, incomeYear, now, pastRetained, companyPerOf(past));
      if (pastNet === null) return missing('INCOME_YEAR');
      // Dividendes de N − 2 : seules leurs ressources CAF comptent ici (taux de cotisations sans effet).
      const pastDividends = dividendsOf(past, 0, incomeYear)?.cafResources ?? 0;
      // SASU à l'IR : le bénéfice laissé compte (borné à la marge, comme dans la synthèse : approché ici).
      const quota = r.ir && !r.tns ? pastRetained : 0;
      resources = r.irProfit
        ? cafResources([past.partnerIncome], taxP.value.allowance, [pastNet])
        : cafResources([pastNet, past.partnerIncome], taxP.value.allowance, [pastDividends, quota]);
    }
    const r = cafMonthly(cafP.value.monthly, resources, ceilings);
    return {
      ...base,
      resources: round2(resources),
      tier: r.tier,
      monthly: round2(r.monthly),
      supplement: round2(r.supplement),
      annual: round2(r.monthly * 12),
    };
  }

  /**
   * Plafond PER estimé pour l'année, d'après le foyer de N − 1 (report de son plafond et
   * 10 % de ses revenus d'activité) ; null sans foyer, barème ou rémunération de N − 1.
   */
  private async perCeilingEstimate(userId: number, year: number, now: Date) {
    const previous = year - 1;
    const [past, taxP] = await Promise.all([
      this.prisma.household.findUnique({ where: { userId_year: { userId, year: previous } } }),
      this.parameter(userId, 'TAX', previous, now),
    ]);
    if (!past || !taxP) return null;
    const own =
      past.selfEmployedIncome ??
      (await this.remunerationOf(
        userId,
        previous,
        now,
        regimeOf(past).retained ? past.retainedProfit : 0,
        companyPerOf(past),
      ));
    if (own === null) return null;
    const net = (salary: number) => salary - allowanceOf(salary, taxP.value.allowance);
    // Bénéfice (entreprise individuelle, EURL à l'IR) : sans abattement.
    const incomes = [
      past.selfEmployedIncome !== null || regimeOf(past).irProfit ? own : net(own),
      ...(past.couple ? [net(past.partnerIncome)] : []),
    ];
    return {
      fromYear: previous,
      ...estimatePerCeiling({
        previousCeiling: householdPerCeiling(past),
        previousPer: past.perSelf + past.perPartner,
        incomes,
        pass: passOf(previous),
      }),
    };
  }

  /** Foyer saisi pour l'année, sinon rien. */
  private async household(userId: number, year: number) {
    const row = await this.prisma.household.findUnique({
      where: { userId_year: { userId, year } },
    });
    if (!row) return null;
    const { id: _id, userId: _u, ...h } = row;
    return h;
  }

  // ------------------------------------------------------- Charges au réel

  /**
   * Charges de l'année dont les charges « au réel » prennent, pour les mois couverts par le
   * relevé pro, le total des opérations rattachées (voir withActualMonths).
   */
  private async withActuals(userId: number, year: number, value: ChargesValue): Promise<ChargesValue> {
    const labels = value.items.filter((c) => c.actual).map((c) => c.label);
    if (!labels.length) return value;
    const where = { userId, account: 'PRO', fitid: { not: null } } as const;
    const [bounds, ops, household] = await Promise.all([
      this.prisma.bankTransaction.aggregate({ where, _min: { date: true }, _max: { date: true } }),
      this.prisma.bankTransaction.findMany({
        where: {
          ...where,
          category: { in: labels },
          date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
        },
        select: { date: true, amount: true, category: true },
      }),
      this.prisma.household.findUnique({ where: { userId_year: { userId, year } }, select: { accountOpenMonth: true } }),
    ]);
    const cover =
      bounds._min.date && bounds._max.date
        ? { first: formatDay(bounds._min.date), last: formatDay(bounds._max.date) }
        : null;
    return {
      items: value.items.map((c) => {
        if (!c.actual) return c;
        const paid = Array(12).fill(null) as (number | null)[];
        for (const o of ops)
          if (o.category === c.label) paid[o.date.getUTCMonth()] = (paid[o.date.getUTCMonth()] ?? 0) - o.amount;
        return withActualMonths(c, household?.accountOpenMonth ?? null, year, paid, cover);
      }),
    };
  }

  /**
   * Remet les charges au réel à jour après un changement du compte pro (import, rattachement,
   * règle) : seules les années qui changent sont enregistrées, mois clos figés avant.
   */
  async syncActualCharges(userId: number) {
    const rows = await this.prisma.financeParameter.findMany({ where: { userId, key: 'CHARGES' } });
    let frozen = false;
    for (const row of rows) {
      const value = row.value as ChargesValue;
      if (!value.items?.some((c) => c.actual)) continue;
      const next = await this.withActuals(userId, row.year, value);
      if (JSON.stringify(next) === JSON.stringify(value)) continue;
      if (!frozen) await this.freezeClosedMonths(userId);
      frozen = true;
      await this.prisma.financeParameter.update({
        where: { id: row.id },
        data: { value: next as unknown as Prisma.InputJsonValue },
      });
    }
  }

  // ------------------------------------------------------- Mois écoulés figés

  /**
   * Fige les mois clos des années en cours et précédente qui ne le sont pas encore : leurs
   * montants calculés (rémunération, PER pro, cotisations, PER perso) ne changeront plus.
   * Appelé avant tout changement qui les recalculerait, et chaque nuit.
   */
  async freezeClosedMonths(userId: number, now = new Date()) {
    const y = now.getFullYear();
    // L'année d'avant d'abord : sa fin de trésorerie sert de départ à l'année en cours.
    for (const year of [y - 1, y]) await this.freezeYear(userId, year, now);
  }

  /** Recalcule les mois écoulés d'une année avec les données actuelles, puis les fige à nouveau. */
  async refreeze(userId: number, year: number, now = new Date()) {
    checkYear(year);
    const { count } = await this.prisma.household.updateMany({
      where: { userId, year },
      data: { frozen: Prisma.DbNull },
    });
    if (!count) throw new NotFoundException('Foyer introuvable');
    await this.freezeYear(userId, year, now);
  }

  private async freezeYear(userId: number, year: number, now: Date) {
    const closed = closedMonths(year, now);
    if (!closed) return;
    const h = await this.household(userId, year);
    if (!h) return;
    const old = frozenMonths(h.frozen);
    const from = old?.month ?? 0;
    if (closed <= from) return;
    const keep = (a: number[] | undefined, computed: (i: number) => number) =>
      Array.from({ length: closed }, (_, i) => (i < from ? (a?.[i] ?? 0) : round2(computed(i))));
    // PER perso : versé depuis les comptes du foyer, réparti comme le reste.
    const all = Array<boolean>(12).fill(true);
    const personal = spread(
      h.perSelf + h.perPartner,
      all.map((_, i) => (old && i < from ? (old.perPersonal[i] ?? 0) : null)),
      all,
    ).values;
    let flows: Pick<FrozenMonths, 'pay' | 'companyPer' | 'contributions'> = {
      pay: [],
      companyPer: [],
      contributions: [],
    };
    if (h.selfEmployedIncome === null) {
      const r = await this.simulate(userId, year, now);
      // Trésorerie pas calculable (paramètres manquants) : rien à figer pour l'instant.
      if (!r.available) return;
      flows = {
        pay: keep(old?.pay, (i) => r.c.months[i].pay),
        companyPer: keep(old?.companyPer, (i) => r.c.months[i].companyPer),
        contributions: keep(old?.contributions, (i) => r.c.contributionsBase[i]),
      };
    }
    const frozen: FrozenMonths = { month: closed, ...flows, perPersonal: keep(old?.perPersonal, (i) => personal[i]) };
    await this.prisma.household.update({
      where: { userId_year: { userId, year } },
      data: { frozen: frozen as unknown as Prisma.InputJsonValue },
    });
  }

  /** Chaque nuit : le mois qui vient de se clore est figé pour chaque foyer. */
  @Cron('15 0 * * *')
  async freezeAll(now = new Date()) {
    const users = await this.prisma.household.findMany({
      where: { year: { in: [now.getFullYear() - 1, now.getFullYear()] } },
      distinct: ['userId'],
      select: { userId: true },
    });
    for (const { userId } of users) {
      try {
        await this.freezeClosedMonths(userId, now);
      } catch (e) {
        this.logger.error(`Mois écoulés non figés (utilisateur ${userId})`, e as Error);
      }
    }
  }

  // ---------------------------------------------------------- Optimisation

  /** Données de projection de l'année : le foyer saisi, ses leviers et les paramètres. */
  private async projectionBase(userId: number, year: number, now: Date) {
    checkYear(year);
    await this.ensureDefaults(userId);
    const [days, chargesP, socialP, taxP, household, cafP] = await Promise.all([
      this.days(userId, utcDay(year, 1, 1), utcDay(year, 12, 31)),
      this.parameter(userId, 'CHARGES', year, now),
      this.parameter(userId, 'SOCIAL', year, now),
      this.parameter(userId, 'TAX', year, now),
      this.household(userId, year),
      this.parameter(userId, 'CAF', year + 2, now),
    ]);
    const received = await this.allowancesReceived(
      userId,
      year,
      household?.cafChildren ?? null,
      now,
    );
    const selfEmployed = household?.selfEmployedIncome ?? null;
    // Plafond PER de l'année inconnu (avis pas encore reçu) : estimé d'après N − 1.
    const perEstimate =
      household && householdPerCeiling(household) === null
        ? await this.perCeilingEstimate(userId, year, now)
        : null;
    const perCeiling = household ? (householdPerCeiling(household) ?? perEstimate?.total ?? null) : null;
    const missing = [
      ...(household ? [] : ['HOUSEHOLD' as const]),
      ...(taxP ? [] : ['TAX' as const]),
      ...(selfEmployed !== null || chargesP ? [] : ['CHARGES' as const]),
      ...(selfEmployed !== null || socialP ? [] : ['SOCIAL' as const]),
    ];
    if (!household || !taxP || missing.length)
      return { year, available: false as const, missing };
    const revenue = days.reduce((s, d) => s + (d.presence && d.tjm ? d.presence * d.tjm : 0), 0);
    const children = household.cafChildren;
    const input = {
      revenue,
      charges: chargesCost(chargesP?.value.items ?? []),
      socialRate: socialP?.value.rate ?? 0,
      tax: taxP.value,
      couple: household.couple,
      parts: household.taxParts,
      partnerIncome: household.partnerIncome,
      partnerNet: partnerNetOf(household),
      selfEmployed,
      children,
      caf:
        cafP && cafP.value.monthly !== null
          ? { full: cafP.value.monthly, ceilings: cafCeilings(cafP.value, children) }
          : null,
      perCeiling,
      pass: passOf(year),
      received: received.available ? received.annual : 0,
      companyLifeInsurance: selfEmployed === null ? household.companyLifeInsurance : 0,
      companyPerAllowed: legalFormOf(household) === 'EURL',
      dividends: dividendsOf(household, socialP?.value.rate ?? 0, year),
      ir: irOf(household),
      levyRate: capitalLevyRate(year),
    };
    const currentLevers: Levers = {
      perSelf: household.perSelf,
      perPartner: household.perPartner,
      perCompany: companyPerOf(household),
      retainedProfit: regimeOf(household).retained ? household.retainedProfit : 0,
      otherReductions: household.taxReductions,
      donations: 0,
      donationsAid: 0,
      college: 0,
      highSchool: 0,
      higherEducation: 0,
      homeHelp: 0,
      childcare: 0,
      childcareKids: 0,
    };
    return {
      year,
      available: true as const,
      input,
      currentLevers,
      revenue,
      received,
      cafP,
      perCeiling,
      perEstimate,
      selfEmployed,
    };
  }

  /**
   * Compare la situation saisie de l'année (foyer) à un scénario de leviers : PER,
   * bénéfice laissé dans l'EURL, dons, enfants scolarisés, emploi à domicile, garde.
   * Les allocations sont celles de N + 2, calculées sur les ressources de l'année.
   */
  async simulation(
    userId: number,
    year: number,
    levers: Levers,
    requested: Goals | null = null,
    now = new Date(),
  ) {
    const base = await this.projectionBase(userId, year, now);
    if (!base.available) return base;
    const { input, currentLevers, revenue, received, cafP, perCeiling, perEstimate, selfEmployed } = base;
    // Le nécessaire demandé est remplacé par celui du Budget (ou des dépenses saisies), épargne
    // programmée comprise : le même que pour l'alerte et la Trésorerie.
    const need = await this.needOf(userId, year, await this.summary(userId, year, now));
    const goals = requested && withNeed(requested, need);
    const round = (r: ReturnType<typeof projectYear>) => ({
      ...r,
      margin: round2(r.margin),
      retained: round2(r.retained),
      treasury: round2(r.treasury),
      remuneration: round2(r.remuneration),
      contributions: round2(r.contributions),
      taxable: round2(r.taxable),
      cafResources: round2(r.cafResources),
      allowances: r.allowances === null ? null : round2(r.allowances),
      available: round2(r.available),
      monthly: round2(r.monthly),
      wealth: round2(r.wealth),
    });
    return {
      year,
      available: true as const,
      /** Nécessaire du foyer : d'où il vient, épargne programmée comprise. */
      need,
      eurl: selfEmployed === null,
      /** PER pro payé par la société (154 bis) : gérant d'EURL seulement. */
      companyPerAllowed: input.companyPerAllowed,
      /** Société à l'IR : pas d'IS, bénéfice imposé chez toi. */
      ir: input.ir,
      /** Bénéfice laissé dans la société utile (pas en EURL à l'IR). */
      retainedAllowed: retainedAllowed(input),
      /** Dividendes bruts versés dans l'année, comptés tels quels dans chaque scénario. */
      dividends: round2(input.dividends?.gross ?? 0),
      revenue: round2(revenue),
      allowanceYear: year + 2,
      /** Allocations perçues dans l'année (ressources de N − 2), comptées dans le disponible. */
      received: received.available ? round2(received.annual) : null,
      ceilingsYear: cafP?.year ?? null,
      cafTier1: input.caf?.ceilings?.tier1 ?? null,
      perCeiling,
      /** Plafond PER estimé d'après N − 1, faute de plafond saisi ; null sinon. */
      perCeilingEstimate: perEstimate,
      currentLevers,
      current: round(projectYear(input, currentLevers)),
      scenario: round(projectYear(input, levers)),
      /** Proposition pour les objectifs cochés, à partir du foyer. */
      proposal: goals && (() => {
        const o = optimize(input, currentLevers, goals);
        return { goals, levers: o.levers, steps: o.steps, projection: round(o.projection) };
      })(),
      /** Stratégies comparées sur leur valeur finale, pour les objectifs cochés. */
      comparison: goals && (() => {
        const c = compareStrategies(input, currentLevers, goals);
        return {
          rates: c.rates,
          needMonthly: c.needMonthly,
          reserveGap: round2(c.reserveGap),
          reserveTarget: round2(c.reserveTarget),
          reserveLiving: round2(c.reserveLiving),
          reserveBase: round2(c.reserveBase),
          notes: c.notes,
          best: c.best,
          strategies: c.strategies.map((x) => ({
            key: x.key,
            levers: x.levers,
            projection: round(x.projection),
            value: {
              available: round2(x.value.available),
              allowances: round2(x.value.allowances),
              per: round2(x.value.per),
              treasury: round2(x.value.treasury),
              total: round2(x.value.total),
            },
            income: round2(x.income),
            savings: round2(x.savings),
            reserve: round2(x.reserve),
            reserveMonths: x.reserveMonths === null ? null : Math.round(x.reserveMonths * 10) / 10,
            treasuryMonths: x.treasuryMonths === null ? null : Math.round(x.treasuryMonths * 10) / 10,
            enough: x.enough,
            reserveOk: x.reserveOk,
            perSaving: round2(x.perSaving),
            perLastAmount: x.perLastAmount,
            perLastRate: x.perLastRate === null ? null : Math.round(x.perLastRate * 1000) / 1000,
            perNextAmount: x.perNextAmount,
            perNextRate: x.perNextRate === null ? null : Math.round(x.perNextRate * 1000) / 1000,
          })),
        };
      })(),
    };
  }

  /**
   * Le plan du foyer (PER, bénéfice laissé dans l'EURL) face à la meilleure stratégie pour
   * les objectifs enregistrés de la page Optimisation. null : pas d'objectif, données de
   * l'année incomplètes ou aucune stratégie tenable.
   */
  async optimizationCheck(userId: number, year: number, now = new Date()) {
    const row = await this.prisma.financeGoals.findUnique({ where: { userId } });
    if (!row) return null;
    const base = await this.projectionBase(userId, year, now);
    if (!base.available) return null;
    const s = await this.summary(userId, year, now);
    const need = await this.needOf(userId, year, s);
    const goals = withNeed(storedGoals(row.value, base.selfEmployed === null, need), need);
    if (!goals.per && !goals.caf && !goals.reserveMonths && !goals.needMonthly) return null;
    const c = compareStrategies(base.input, base.currentLevers, goals);
    const best = c.strategies.find((x) => x.key === c.best);
    if (!best) return null;
    const per = (l: Levers) => l.perCompany + l.perSelf + l.perPartner;
    return {
      /** Le plan du foyer garde le revenu nécessaire et la réserve. */
      plannedOk: c.planned.enough && c.planned.reserveOk,
      /** Valeur finale gagnée en passant à la meilleure stratégie. */
      gain: round2(best.value.total - c.planned.value.total),
      planned: { retainedProfit: base.currentLevers.retainedProfit, per: per(base.currentLevers) },
      best: { retainedProfit: best.levers.retainedProfit, per: per(best.levers) },
    };
  }

  // ---------------------------------------------------------------- Alertes

  /**
   * Alertes des finances d'un utilisateur qui les utilise (au moins une valeur
   * annuelle) : valeurs de l'année à saisir, revenus projetés proches du plafond CAF
   * ou au-dessus.
   */
  async alerts(userId: number, now = new Date()): Promise<FinanceAlert[]> {
    const [rows, households] = await Promise.all([
      this.prisma.financeParameter.findMany({
        where: { userId },
        select: { key: true, year: true },
      }),
      this.prisma.household.findMany({
        where: { userId },
        select: { year: true, selfEmployedIncome: true },
      }),
    ]);
    if (!rows.length) return [];
    const day = today(now);
    const alerts: FinanceAlert[] = [];
    for (const key of PARAMETER_KEYS) {
      const expected = expectedYear(key, day);
      if (rows.some((r) => r.key === key && r.year >= expected)) continue;
      // Année en entreprise individuelle : ni charges ni cotisations de société.
      const selfEmployed = households.some(
        (h) => h.year === expected && h.selfEmployedIncome !== null,
      );
      if ((key === 'CHARGES' || key === 'SOCIAL') && selfEmployed) continue;
      const info = PARAMETER_INFO[key];
      const label =
        info.yearOf === 'income'
          ? `${info.label} (revenus ${expected}) à saisir`
          : `${info.label} ${expected} à saisir`;
      alerts.push({
        type: NotificationType.FINANCE_PARAMETER_MISSING,
        message: label,
        dedupeKey: `FINANCE_PARAMETER_MISSING:${userId}:${key}:${expected}`,
      });
    }
    const hYear = householdExpectedYear(day);
    if (!households.some((h) => h.year >= hYear)) {
      alerts.push({
        type: NotificationType.FINANCE_PARAMETER_MISSING,
        message: `Foyer ${hYear} à renseigner (revenus du conjoint, parts, enfants)`,
        dedupeKey: `FINANCE_PARAMETER_MISSING:${userId}:HOUSEHOLD:${hYear}`,
      });
    }

    const year = day.getUTCFullYear();
    const summary = await this.summary(userId, year, now);
    const { caf } = summary;
    if (caf.available && caf.status !== 'OK') {
      const exceeded = caf.status === 'EXCEEDED';
      const days =
        caf.daysMargin === null
          ? ''
          : exceeded
            ? `, soit ${Math.abs(caf.daysMargin)} jours de trop`
            : `, soit ${caf.daysMargin} jours de mission encore possibles`;
      alerts.push({
        type: exceeded
          ? NotificationType.CAF_CEILING_EXCEEDED
          : NotificationType.CAF_CEILING_NEAR,
        message: exceeded
          ? `Revenus ${year} projetés au-dessus du plafond CAF : ${euros(caf.resources)} pour ${euros(caf.tier1)}${days}`
          : `Revenus ${year} projetés à ${Math.round(caf.ratio * 100)} % du plafond CAF : ${euros(caf.resources)} pour ${euros(caf.tier1)}${days}`,
        dedupeKey: `${exceeded ? 'CAF_CEILING_EXCEEDED' : 'CAF_CEILING_NEAR'}:${userId}:${year}`,
      });
    }
    const nextEntered = rows.some((r) => r.key === 'SOCIAL' && r.year === year + 1);
    alerts.push(...(await this.rateAlerts(userId, summary, nextEntered, now)));
    const check = await this.optimizationCheck(userId, year, now);
    if (check && (check.gain >= OPTIMIZATION_GAIN || (!check.plannedOk && check.gain > 0.5))) {
      const changes = [
        check.best.retainedProfit !== check.planned.retainedProfit &&
          `bénéfice laissé dans l'EURL ${euros(check.best.retainedProfit)} au lieu de ${euros(check.planned.retainedProfit)}`,
        check.best.per !== check.planned.per &&
          `PER ${euros(check.best.per)} au lieu de ${euros(check.planned.per)}`,
      ].filter(Boolean);
      const why = check.plannedOk
        ? `${euros(check.gain)} de plus en valeur finale`
        : 'le plan du foyer ne garde plus le revenu nécessaire ou la réserve';
      // La clé suit la proposition à 1 000 € près : lue, l'alerte revient si elle change encore.
      const k = (v: number) => Math.round(v / 1000);
      alerts.push({
        type: NotificationType.OPTIMIZATION_OUTDATED,
        message: `Optimisation ${year} à revoir : ${why}${changes.length ? ` (${changes.join(', ')})` : ''}`,
        dedupeKey: `OPTIMIZATION_OUTDATED:${userId}:${year}:${k(check.best.retainedProfit)}:${k(check.best.per)}`,
      });
    }
    return alerts;
  }
}

/**
 * Écart de valeur finale à partir duquel la meilleure stratégie vaut une alerte : en deçà,
 * changer le plan du foyer ne rapporte pas assez (les estimations ne sont pas si précises).
 */
const OPTIMIZATION_GAIN = 500;

/** Nécessaire du foyer par mois, et la rémunération minimale qui le couvre. */
export type Need = {
  /** Train de vie moyen du Budget (hors dépenses hors train de vie) ; null : budget non tenu. */
  expenses: number | null;
  /** Dépenses du foyer saisies dans Optimisation, faute de budget ; null : rien. */
  entered: number | null;
  /** Épargne programmée vers les assurances vie et les livrets, en moyenne par mois. */
  scheduled: number;
  /** Nécessaire : dépenses + épargne programmée ; null : dépenses inconnues. */
  monthly: number | null;
  source: 'budget' | 'entered' | null;
  /** Rémunération à verser chaque mois pour le couvrir ; null : foyer ou impôt manquant. */
  minPay: number | null;
  /** Versements vers les livrets et dépenses hors train de vie de l'année. */
  savingsYear: number;
  exceptionalYear: number;
};

/**
 * Objectifs complétés du nécessaire du foyer : le nécessaire demandé est remplacé par celui du
 * Budget (ou des dépenses saisies), et la réserve se compte en épargne de l'année sur le compte
 * courant et les livrets (sans leurs soldes au 1er janvier), sur le train de vie.
 */
function withNeed(goals: Goals, need: Need): Goals {
  return {
    ...goals,
    needMonthly: (goals.needMonthly ?? 0) > 0 ? (need.monthly ?? goals.needMonthly) : 0,
    reserveLiving: need.expenses ?? need.entered ?? undefined,
    reserveBase: need.savingsYear - need.exceptionalYear,
  };
}

/** Objectifs enregistrés par la page Optimisation, tels que les envoie la page. */
function storedGoals(value: Prisma.JsonValue, eurl: boolean, need: Need | null = null): Goals {
  const g = (value ?? {}) as Partial<{
    per: boolean;
    caf: boolean;
    reserveMonths: number;
    needOn: boolean;
    need: number;
    payoutRate: number;
    retirementRate: number;
    lockRate: number;
    cafMargin: number;
  }>;
  // En entreprise individuelle, seul le PER s'applique (comme sur la page).
  // Le nécessaire : repris du Budget (ou des dépenses saisies), épargne programmée comprise.
  const monthly = need ? (need.monthly ?? 0) : (g.need ?? 0);
  return {
    per: !!g.per,
    caf: eurl && !!g.caf,
    reserveMonths: eurl ? (g.reserveMonths ?? 0) : 0,
    needMonthly: eurl && g.needOn && monthly > 0 ? monthly : 0,
    payoutRate: g.payoutRate,
    retirementRate: g.retirementRate,
    lockRate: g.lockRate,
    cafMargin: g.cafMargin,
  };
}

function utcDay(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m - 1, d));
}

/** Le foyer d'une année est attendu fin janvier de cette année. */
function householdExpectedYear(day: Date) {
  const y = day.getUTCFullYear();
  return day.getTime() >= Date.UTC(y, 0, 31) ? y : y - 1;
}

function checkKey(key: string): ParameterKey {
  if (!(PARAMETER_KEYS as string[]).includes(key))
    throw new NotFoundException(`Paramètre ${key} inconnu`);
  return key as ParameterKey;
}

function checkYear(year: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new BadRequestException('Année invalide');
}
