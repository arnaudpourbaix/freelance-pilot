import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { FinanceService } from '../src/finance/finance.service.js';
import { type Http, signIn } from './auth.js';
import { companyIdOf } from './company-id.js';

type Day = {
  date: string;
  weekend: boolean;
  holiday: string | null;
  missionId: number | null;
  presence: number;
  saved: boolean;
};
type Summary = {
  revenue: {
    total: number;
    done: { days: number };
    planned: { days: number };
    months: { month: number; days: number; revenue: number }[];
  };
  charges: { total: number; year: number };
  margin: number;
  retained: number;
  contributions: number;
  remuneration: number;
  tax: { amount: number; year: number } | null;
  missing: string[];
  partnerIncome: number;
  partnerNet: number;
  net: number;
  allowances:
    | { incomeYear: number; available: false; reason: string }
    | {
        incomeYear: number;
        available: true;
        resources: number | null;
        tier: number | null;
        monthly: number;
        annual: number;
      };
  caf:
    | { available: false; reason: string }
    | {
        available: true;
        status: string;
        tier1: number;
        resources: number;
        revenueMargin: number;
        daysMargin: number | null;
        ceilingsYear: number;
        tier: number;
        amounts: { monthly: number[] } | null;
      };
};
type Notification = { type: string; message: string; opportunity: unknown };

const CAF = { tier1: 70_074, tier2: 93_399, perExtraChild: 5_839, monthly: 400 };
const HOUSEHOLD = {
  couple: true,
  taxParts: 5,
  cafChildren: 4,
  partnerIncome: 15_600,
  partnerNet: 15_100,
  perSelf: 0,
  perPartner: 0,
  selfEmployedIncome: null,
  taxReductions: 0,
  perCeiling: null,
  perCeilingPartner: null,
  perCompany: 0,
  scheduledSavings: 0,
  retainedProfit: 0,
};

describe('Finances (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let companyId: number;

  const summary = async (year: number) =>
    (await http().get(`/finance/summary?year=${year}`).expect(200)).body as Summary;
  const calendar = async (year: number) =>
    ((await http().get(`/finance/calendar?year=${year}`).expect(200)).body as {
      days: Day[];
    }).days;
  /**
   * Charges et cotisations de l'année en cours, recopiées des valeurs de départ (2026) : sans
   * elles, ni la projection CAF ni l'optimisation de l'année ne se calculent.
   */
  const companyValuesFor = async (year: number) => {
    const body = (await http().get('/finance/parameters').expect(200)).body as {
      parameters: { key: string; years: { year: number; value: unknown }[] }[];
    };
    for (const key of ['CHARGES', 'SOCIAL']) {
      const years = body.parameters.find((p) => p.key === key)!.years;
      if (years.some((y) => y.year === year)) continue;
      const from = years.find((y) => y.year === 2026)!;
      await http().put(`/finance/parameters/${key}/${year}`).send({ value: from.value }).expect(204);
    }
  };

  const mission = async (startDate: string, endDate: string | null, tjm = 500) =>
    (
      await http()
        .post('/finance/missions')
        .send({ companyId, tjm, startDate, endDate, role: 'Tech Lead' })
        .expect(201)
    ).body as { id: number };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(
      new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
    );
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    http = await signIn(app, 'finance');
    companyId = await companyIdOf(http, 'Client Finances');
  });

  afterAll(async () => {
    await app.close();
  });

  it('crée les valeurs de départ au premier accès', async () => {
    const body = (await http().get('/finance/parameters').expect(200)).body as {
      parameters: { key: string; years: { year: number; value: unknown }[] }[];
    };
    const years = Object.fromEntries(
      body.parameters.map((p) => [p.key, p.years.map((y) => y.year)]),
    );
    expect(years).toEqual({
      TAX: [2024],
      CAF: [],
      SOCIAL: [2026],
      CHARGES: [2026],
    });
  });

  it('valide les valeurs annuelles et le foyer', async () => {
    await http()
      .put('/finance/parameters/CAF/2030')
      .send({ value: { tier1: 2, tier2: 1, perExtraChild: 0, monthly: null } })
      .expect(400);
    await http()
      .put('/finance/parameters/INCONNU/2030')
      .send({ value: {} })
      .expect(404);
    await http()
      .put('/finance/households/2030')
      .send({ ...HOUSEHOLD, taxParts: 1 })
      .expect(400);
    await http()
      .put('/finance/parameters/CAF/2030')
      .send({ value: CAF })
      .expect(204);
    await http().put('/finance/households/2030').send(HOUSEHOLD).expect(204);
  });

  it('ne reprend que les barèmes officiels pas encore publiés, jamais une autre année saisie', async () => {
    // Rien de saisi pour 2030 : ni charges ni cotisations (les valeurs de 2026 ne comptent pas).
    const s = (await http().get('/finance/summary?year=2030').expect(200)).body as Summary;
    expect(s.missing).toEqual(['CHARGES', 'SOCIAL']);
    expect(s.caf).toMatchObject({ available: false, reason: 'PAY' });
    // Le barème des revenus 2030 n'est pas publié : celui de 2024 est repris.
    expect(s.tax?.year).toBe(2024);
    // 2025 : barème publié mais non saisi, et pas de reprise de 2026 pour une année antérieure.
    const past = (await http().get('/finance/summary?year=2025').expect(200)).body as Summary;
    expect(past.tax).toBeNull();
    expect(past.missing).toEqual(['CHARGES', 'SOCIAL', 'HOUSEHOLD', 'TAX']);

    await http()
      .put('/finance/parameters/CHARGES/2030')
      .send({ value: { items: [{ label: 'Hiway', amount: 13_703 }] } })
      .expect(204);
    await http().put('/finance/parameters/SOCIAL/2030').send({ value: { rate: 0.46 } }).expect(204);
  });

  it('compte les jours ouvrés des missions, sans week-ends ni fériés', async () => {
    // Semaine du 6 mai 2030 : le 8 mai (mercredi) est férié.
    await mission('2030-05-06', '2030-05-12');
    const days = (await calendar(2030)).filter(
      (d) => d.date >= '2030-05-06' && d.date <= '2030-05-12',
    );
    expect(days.map((d) => d.presence)).toEqual([1, 1, 0, 1, 1, 0, 0]);
    expect(days[2].holiday).toBe('Victoire 1945');
    expect((await summary(2030)).revenue.total).toBe(2_000);
  });

  it('enregistre les exceptions : demi-journée, congé, retour au défaut ; ni week-end ni férié', async () => {
    const put = (date: string, body: object, status = 200) =>
      http().put(`/finance/days/${date}`).send(body).expect(status);

    expect(((await put('2030-05-06', { presence: 0.5 })).body as Day).saved).toBe(true);
    await put('2030-05-07', { presence: 0 });
    // Férié et week-end : pas de jour travaillé.
    await put('2030-05-08', { presence: 1 }, 400);
    await put('2030-05-11', { presence: 0.5 }, 400);
    // Hors mission : pas de jour travaillé.
    await put('2030-06-03', { presence: 1 }, 400);
    await put('2030-05-09', { presence: 0.3 }, 400);
    expect((await summary(2030)).revenue.total).toBe(1_250);

    // Retour à la règle par défaut : la saisie disparaît.
    const reset = (await put('2030-05-07', { presence: null })).body as Day;
    expect(reset).toMatchObject({ presence: 1, saved: false });
    expect((await summary(2030)).revenue.total).toBe(1_750);
  });

  it('produit le CRA du mois de la mission', async () => {
    const { id } = (
      (await http().get('/finance/missions').expect(200)).body as { id: number }[]
    )[0];
    const cra = (await http().get(`/finance/cra?missionId=${id}&month=2030-05`).expect(200))
      .body as {
      days: { date: string; presence: number; holiday: string | null }[];
      total: number;
      amount: number;
      mission: { role: string; company: { name: string } };
    };
    expect(cra.days.map((d) => d.date)).toEqual([
      '2030-05-06',
      '2030-05-07',
      '2030-05-09',
      '2030-05-10',
    ]);
    expect(cra.total).toBe(3.5);
    expect(cra.amount).toBe(1_750);
    expect(cra.mission.company.name).toBe('Client Finances');
    await http().get(`/finance/cra?missionId=${id}&month=2030-13`).expect(400);
  });

  it('projette l’année : marge, rémunération, impôt et plafond CAF', async () => {
    await mission('2030-01-01', '2030-12-31');
    const s = await summary(2030);
    // Barème 2024 repris à titre provisoire (revenus 2030 pas encore publiés).
    expect(s.charges).toMatchObject({ year: 2030, total: 13_703 });
    expect(s.tax?.year).toBe(2024);
    expect(s.margin).toBeCloseTo(s.revenue.total - 13_703, 2);
    expect(s.remuneration).toBeCloseTo(s.margin / 1.46, 1);
    expect(s.contributions).toBeCloseTo(s.margin - s.remuneration, 1);
    expect(s.revenue.months[4].days).toBe(19.5);

    // 4 enfants : premier plafond = 70 074 + 2 × 5 839.
    if (!s.caf.available) throw new Error(s.caf.reason);
    expect(s.caf.tier1).toBe(81_752);
    expect(s.caf.ceilingsYear).toBe(2030);
    expect(s.caf.status).toBe('EXCEEDED');
    expect(s.caf.revenueMargin).toBeLessThan(0);
    expect(s.caf.daysMargin).toBeLessThan(0);
    // Entre les deux plafonds : allocations divisées par 2.
    expect(s.caf.tier).toBe(1);
    expect(s.caf.amounts?.monthly).toEqual([400, 200, 100]);
  });

  it('ajoute au net les allocations perçues, d’après les ressources de N − 2', async () => {
    const base = await summary(2030);
    if (!base.caf.available) throw new Error(base.caf.reason);

    // Foyer 2029 non saisi : allocations 2031 non calculables, net sans elles.
    const s2031 = await summary(2031);
    expect(s2031.allowances).toEqual({ incomeYear: 2029, available: false, reason: 'INCOME_YEAR' });

    // 2032 : ressources 2030, plafonds 2030 repris, 4 enfants.
    const s = await summary(2032);
    if (!s.allowances.available) throw new Error(s.allowances.reason);
    expect(s.allowances.incomeYear).toBe(2030);
    expect(s.allowances.resources).toBe(base.caf.resources);
    expect(s.allowances.tier).toBe(base.caf.tier);
    expect(s.allowances.monthly).toBeGreaterThanOrEqual(200);
    expect(s.allowances.monthly).toBeLessThanOrEqual(400);
    expect(s.allowances.annual).toBeCloseTo(s.allowances.monthly * 12, 1);
    expect(s.net).toBeCloseTo(
      s.remuneration + s.partnerNet - (s.tax?.amount ?? 0) + s.allowances.annual,
      1,
    );
  });

  it('simule les leviers d’optimisation sans toucher au foyer', async () => {
    const levers = {
      perSelf: 5_000,
      perPartner: 0,
      retainedProfit: 20_000,
      otherReductions: 0,
      donations: 0,
      donationsAid: 0,
      college: 1,
      highSchool: 0,
      higherEducation: 0,
      homeHelp: 0,
      childcare: 0,
      childcareKids: 0,
    };
    const { body } = await http()
      .post('/finance/simulation')
      .send({ year: 2030, ...levers })
      .expect(200);
    expect(body.available).toBe(true);
    expect(body.current.retained).toBe(0);
    expect(body.scenario.corporateTax).toBe(3_000);
    expect(body.scenario.taxable).toBeLessThan(body.current.taxable);
    expect(body.scenario.cafResources).toBeLessThan(body.current.cafResources);
    expect(body.scenario.breaks.schooling).toBe(61);
    // Le foyer n'a pas changé.
    const s = await summary(2030);
    expect(s.retained).toBe(0);

    // Revenu nécessaire et réserve de 3 mois : revenu net et épargne mensuels proposés.
    const { body: opt } = await http()
      .post('/finance/simulation')
      .send({ year: 2030, ...levers, goals: { per: false, caf: false, reserveMonths: 3, needMonthly: 3_000 } })
      .expect(200);
    expect(opt.comparison.reserveTarget).toBeCloseTo(opt.comparison.reserveGap * 3, 1);
    expect(opt.comparison.strategies.map((x: { key: string }) => x.key)).toEqual([
      'ALL_PAID',
      'NEED',
      'BEST',
    ]);
    expect(opt.comparison.strategies[0].income).toBe(3_000);

    await http().post('/finance/simulation').send({ year: 2030 }).expect(400);
  });

  it('signale les valeurs annuelles à saisir et le plafond CAF de l’année en cours', async () => {
    const year = new Date().getFullYear();
    await companyValuesFor(year);
    await mission(`${year}-01-01`, `${year}-12-31`, 1_000);
    await http()
      .put(`/finance/parameters/CAF/${year}`)
      .send({ value: CAF })
      .expect(204);
    await http().put(`/finance/households/${year}`).send(HOUSEHOLD).expect(204);

    const items = ((await http().get('/notifications').expect(200)).body as {
      items: Notification[];
    }).items;
    const exceeded = items.find((n) => n.type === 'CAF_CEILING_EXCEEDED');
    expect(exceeded?.message).toMatch(/au-dessus du plafond CAF/);
    expect(exceeded?.opportunity).toBeNull();
    expect(
      items.some(
        (n) => n.type === 'FINANCE_PARAMETER_MISSING' && n.message.startsWith('Barème'),
      ),
    ).toBe(true);
  });

  it('estime le taux de cotisations et signale un écart, une seule fois par écart', async () => {
    const year = new Date().getFullYear();
    type Rate = { available: boolean; rate: number; entered: number; off: boolean; pay: number; contributions: number; scaleYear: number };
    const rate = async () => (await http().get(`/finance/social-rate?year=${year}`).expect(200)).body as Rate;
    const enter = (value: object) =>
      http().put(`/finance/parameters/SOCIAL/${year}`).send({ value }).expect(204);
    type Item = Notification & { id: number; read: boolean };
    const alert = async () =>
      ((await http().get('/notifications').expect(200)).body as { items: Item[] }).items.find(
        (n) => n.type === 'SOCIAL_RATE_GAP',
      );

    const first = await rate();
    const s = await summary(year);
    expect(first.available).toBe(true);
    expect(first.pay + first.contributions).toBeCloseTo(s.margin - s.retained, -1);
    expect(first.scaleYear).toBeLessThanOrEqual(year);

    // Un point d'écart : signalé, et l'estimation ne dépend pas du taux saisi.
    const off = Math.round((first.rate + 0.01) * 10_000) / 10_000;
    await enter({ rate: off });
    expect(await rate()).toMatchObject({ rate: first.rate, entered: off, off: true });
    const n = (await alert())!;
    expect(n.message).toMatch(new RegExp(`^Taux de cotisations ${year} : .+ de cotisations en moins`));
    // Lue, elle le reste.
    await http().patch(`/notifications/${n.id}`).send({ read: true });
    expect(await alert()).toMatchObject({ id: n.id, read: true });
    // Écart encore plus grand : nouvelle alerte, non lue.
    await enter({ rate: off + 0.01 });
    expect(await alert()).toMatchObject({ read: false });

    // Taux appliqué : plus d'alerte. La création de la société est validée.
    await http()
      .put(`/finance/parameters/SOCIAL/${year}`)
      .send({ value: { rate: first.rate, created: `${year}-02-30` } })
      .expect(400);
    await enter({ rate: first.rate });
    expect(await alert()).toBeUndefined();
    expect((await rate()).off).toBe(false);

    // Société créée en cours d'année : autre taux.
    await enter({ rate: first.rate, created: `${year}-07-01`, acre: false });
    expect((await rate()).rate).not.toBe(first.rate);
    await enter({ rate: 0.46 });
  });

  it('signale une optimisation à revoir, jusqu’à ce que le foyer applique la meilleure stratégie', async () => {
    const year = new Date().getFullYear();
    const outdated = async () =>
      ((await http().get('/notifications').expect(200)).body as { items: Notification[] }).items.find(
        (n) => n.type === 'OPTIMIZATION_OUTDATED',
      );
    // Sans objectifs enregistrés, rien à contrôler.
    expect(await outdated()).toBeUndefined();

    const goals = {
      per: false,
      caf: true,
      reserveMonths: 0,
      needOn: false,
      need: 0,
      payoutRate: 0.11,
      retirementRate: 0.11,
      lockRate: 0.1,
      cafMargin: 1_000,
    };
    await http().put('/finance/goals').send(goals).expect(200);
    // Tout versé alors que l'année dépasse le plafond CAF : le plan du foyer est dépassé.
    const alert = await outdated();
    expect(alert?.message).toMatch(new RegExp(`^Optimisation ${year} à revoir`));
    expect(alert?.opportunity).toBeNull();

    // Le foyer applique la meilleure stratégie : l'alerte disparaît.
    const { body } = await http()
      .post('/finance/simulation')
      .send({
        year,
        perSelf: 0,
        perPartner: 0,
        retainedProfit: 0,
        otherReductions: 0,
        donations: 0,
        donationsAid: 0,
        college: 0,
        highSchool: 0,
        higherEducation: 0,
        homeHelp: 0,
        childcare: 0,
        childcareKids: 0,
        goals: { per: false, caf: true, reserveMonths: 0, needMonthly: 0, cafMargin: 1_000 },
      })
      .expect(200);
    const best = body.comparison.strategies.find((x: { key: string }) => x.key === body.comparison.best);
    await http()
      .put(`/finance/households/${year}`)
      .send({ ...HOUSEHOLD, retainedProfit: best.levers.retainedProfit })
      .expect(204);
    expect(await outdated()).toBeUndefined();
  });

  it('simule la trésorerie de l’EURL mois par mois', async () => {
    const missions = (await http().get('/finance/missions').expect(200)).body as {
      paymentDays: number;
    }[];
    expect(missions.every((m) => m.paymentDays === 30)).toBe(true);
    await http()
      .put('/finance/parameters/CHARGES/2030')
      .send({ value: { items: [{ label: 'Hiway', amount: 13_000 }, { label: 'CFE', amount: 703, month: 12 }] } })
      .expect(204);
    await http()
      .put('/finance/parameters/CHARGES/2030')
      .send({ value: { items: [{ label: 'CFE', amount: 703, month: 13 }] } })
      .expect(400);
    await http()
      .put('/finance/parameters/CHARGES/2030')
      .send({ value: { items: [{ label: 'CFE', amount: 703, recurring: 'oui' }] } })
      .expect(400);
    await http().put('/finance/households/2030').send({ ...HOUSEHOLD, openingCash: 5_000, cashFloor: 1_000, minPay: 500 }).expect(204);

    const c = (await http().get('/finance/cashflow?year=2030').expect(200)).body as {
      available: true;
      openingCash: number;
      floor: number;
      minPay: number;
      months: { active: boolean; receipts: number; charges: number; flow: number; balance: number }[];
      closing: number;
      receivables: number;
    };
    expect(c.available).toBe(true);
    expect(c.openingCash).toBe(5_000);
    expect([c.floor, c.minPay]).toEqual([1_000, 500]);
    expect(c.months).toHaveLength(12);
    expect(c.months.every((m) => m.active)).toBe(true);
    // Rien de travaillé en décembre 2029 : rien d'encaissé en janvier.
    expect(c.months[0].receipts).toBe(0);
    expect(c.months[11].charges).toBeCloseTo(13_000 / 12 + 703, 1);
    expect(c.months.reduce((s, m) => s + m.charges, 0)).toBeCloseTo(13_703, 0);
    expect(c.closing).toBeCloseTo(5_000 + c.months.reduce((s, m) => s + m.flow, 0), 0);
    // Le travail de décembre est payé en 2031.
    expect(c.receivables).toBeGreaterThan(0);

    // Compte ouvert en juin : rien avant, tout à partir de juin.
    await http()
      .put('/finance/households/2030')
      .send({ ...HOUSEHOLD, openingCash: 5_000, accountOpenMonth: 6 })
      .expect(204);
    await http().put('/finance/households/2030').send({ ...HOUSEHOLD, accountOpenMonth: 13 }).expect(400);
    const late = (await http().get('/finance/cashflow?year=2030').expect(200)).body as typeof c & {
      accountOpenMonth: number;
    };
    expect(late.accountOpenMonth).toBe(6);
    expect(late.months.map((m) => m.active)).toEqual([...Array(5).fill(false), ...Array(7).fill(true)]);
    expect(late.months[0].charges).toBe(0);

    // Prélèvements URSSAF : un montant par mois, pris tels quels par la trésorerie.
    await http()
      .put('/finance/parameters/SOCIAL/2030')
      .send({ value: { rate: 0.46, debits: [1, 2, 3] } })
      .expect(400);
    const debits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 663, 783, 665];
    await http().put('/finance/parameters/SOCIAL/2030').send({ value: { rate: 0.46, debits } }).expect(204);
    const urssaf = (await http().get('/finance/cashflow?year=2030').expect(200)).body as {
      months: { contributions: number }[];
      contributions: { debits: boolean; paid: number; due: number; gap: number };
    };
    expect(urssaf.months.map((m) => m.contributions)).toEqual(debits);
    expect(urssaf.contributions.debits).toBe(true);
    expect(urssaf.contributions.paid).toBe(2_111);
    expect(urssaf.contributions.gap).toBeCloseTo(urssaf.contributions.due - 2_111, 1);
    await http().put('/finance/parameters/SOCIAL/2030').send({ value: { rate: 0.46 } }).expect(204);
    // Rémunération versée : un montant (ou rien) par mois, repris tel quel.
    const payments = [null, null, null, null, null, null, 250, null, null, null, null, null];
    await http()
      .put('/finance/households/2030')
      .send({ ...HOUSEHOLD, payments: payments.map((p) => (p === null ? null : -1)) })
      .expect(400);
    await http().put('/finance/households/2030').send({ ...HOUSEHOLD, accountOpenMonth: 6, payments }).expect(204);
    const paid = (await http().get('/finance/cashflow?year=2030').expect(200)).body as {
      months: { pay: number; payEntered: boolean }[];
    };
    expect(paid.months[6]).toMatchObject({ pay: 250, payEntered: true });
    expect(paid.months[7].payEntered).toBe(false);
    // 1er janvier 2031 non saisi : repris du 31 décembre 2030 simulé.
    await http().put('/finance/parameters/SOCIAL/2031').send({ value: { rate: 0.46 } }).expect(204);
    await http()
      .put('/finance/parameters/CHARGES/2031')
      .send({ value: { items: [{ label: 'Banque', amount: 120 }] } })
      .expect(204);
    await http().put('/finance/households/2031').send(HOUSEHOLD).expect(204);
    const next = (await http().get('/finance/cashflow?year=2031').expect(200)).body as {
      openingCash: number;
      openingSource: string;
    };
    const last = (await http().get('/finance/cashflow?year=2030').expect(200)).body as { closing: number };
    expect(next.openingSource).toBe('previous');
    expect(next.openingCash).toBe(last.closing);
    await http().delete('/finance/households/2031').expect(204);
  });

  it('fige les mois écoulés : une réoptimisation ne change que les mois restants', async () => {
    type Cash = {
      frozenMonth: number;
      basePay: number;
      months: { pay: number; companyPer: number; contributions: number; balance: number; frozen: boolean }[];
    };
    const cash = async () => (await http().get('/finance/cashflow?year=2030').expect(200)).body as Cash;
    await http().put('/finance/households/2030').send({ ...HOUSEHOLD, openingCash: 50_000, accountOpenMonth: null, payments: null }).expect(204);
    const before = await cash();
    expect(before.frozenMonth).toBe(0);
    // Nuit du 1er mars 2030 : janvier et février se closent.
    await app.get(FinanceService).freezeAll(new Date(2030, 2, 1, 0, 15));
    const frozen = await cash();
    expect(frozen.frozenMonth).toBe(2);
    expect(frozen.months.map((m) => m.frozen)).toEqual([true, true, ...Array(10).fill(false)]);
    expect(frozen.months.map((m) => m.balance)).toEqual(before.months.map((m) => m.balance));
    // Réoptimisation : 10 000 € laissés dans l'EURL, 3 000 € de PER pro.
    await http()
      .put('/finance/households/2030')
      .send({ ...HOUSEHOLD, openingCash: 50_000, accountOpenMonth: null, payments: null, retainedProfit: 10_000, perCompany: 3_000 })
      .expect(204);
    const after = await cash();
    const s = await summary(2030);
    const pick = (c: Cash) => c.months.slice(0, 2).map((m) => [m.pay, m.companyPer, m.contributions, m.balance]);
    expect(pick(after)).toEqual(pick(before));
    // Le reste de l'année est réparti sur mars à décembre.
    const paid = after.months.reduce((t, m) => t + m.pay, 0);
    expect(after.basePay).toBeCloseTo((s.remuneration - 2 * before.months[0].pay) / 10, 0);
    expect(paid).toBeLessThan(before.months.reduce((t, m) => t + m.pay, 0));
    expect(after.months.reduce((t, m) => t + m.companyPer, 0)).toBeCloseTo(3_000, 0);
    expect(after.months[0].companyPer).toBe(0);
    // Recalculer : en 2026, aucun mois de 2030 n'est écoulé, plus rien n'est figé.
    await http().post('/finance/households/2030/refreeze').expect(204);
    expect((await cash()).frozenMonth).toBe(0);
  });

  it("garde une entreprise cliente d'une mission, puis supprime la mission", async () => {
    await http().delete(`/companies/${companyId}`).expect(400);
    const missions = (await http().get('/finance/missions').expect(200)).body as {
      id: number;
    }[];
    for (const m of missions) await http().delete(`/finance/missions/${m.id}`).expect(204);
    await http().delete(`/companies/${companyId}`).expect(204);
  });

  it("n'expose pas les finances d'un autre utilisateur", async () => {
    const other = await signIn(app, 'finance-other');
    const s = (await other().get('/finance/summary?year=2030').expect(200)).body as Summary;
    expect(s.revenue.total).toBe(0);
    await other().delete('/finance/households/2030').expect(404);
  });
});
