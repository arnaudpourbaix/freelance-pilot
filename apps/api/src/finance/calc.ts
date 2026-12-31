/**
 * Calculs des finances (EURL à l'IS, gérant majoritaire) : fonctions pures, sans base.
 * Montants en euros, non arrondis sauf l'impôt (à l'euro, comme l'avis d'imposition).
 */
import type { CafValue, TaxValue } from './parameters.js';

const DAY_MS = 86_400_000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const key = (d: Date) => d.toISOString().slice(0, 10);

/** Dimanche de Pâques (algorithme de Meeus / Jones / Butcher). */
export function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month, day);
}

/**
 * Jours fériés chômés en métropole (hors Alsace-Moselle), au format YYYY-MM-DD, avec
 * leur nom. Le lundi de Pentecôte n'y est pas : en freelance, la journée de solidarité
 * ne s'applique pas, c'est un jour ouvré (travaillé si le client travaille, sinon congé
 * à saisir).
 */
export function frenchHolidays(year: number): Map<string, string> {
  const e = easter(year).getTime();
  const after = (days: number) => key(new Date(e + days * DAY_MS));
  return new Map([
    [key(utc(year, 1, 1)), 'Jour de l’an'],
    [after(1), 'Lundi de Pâques'],
    [key(utc(year, 5, 1)), 'Fête du Travail'],
    [key(utc(year, 5, 8)), 'Victoire 1945'],
    [after(39), 'Ascension'],
    [key(utc(year, 7, 14)), 'Fête nationale'],
    [key(utc(year, 8, 15)), 'Assomption'],
    [key(utc(year, 11, 1)), 'Toussaint'],
    [key(utc(year, 11, 11)), 'Armistice'],
    [key(utc(year, 12, 25)), 'Noël'],
  ]);
}

export const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;

/**
 * Partage de la marge : ce qui n'est pas laissé dans la société (retained, bénéfice
 * avant IS) est versé en rémunération, cotisations comprises.
 */
export function remuneration(
  revenue: number,
  charges: number,
  socialRate: number,
  retained = 0,
  companyPer = 0,
  companyLifeInsurance = 0,
) {
  const margin = revenue - charges;
  const kept = Math.min(Math.max(0, retained), Math.max(0, margin));
  const paid = margin - kept;
  // Rémunération du gérant, PER payé par l'EURL compris (cotisations calculées dessus).
  const gross = paid > 0 ? paid / (1 + socialRate) : 0;
  // PER payé par l'EURL (article 154 bis) : il sort de la rémunération versée.
  const per = Math.min(Math.max(0, companyPer), gross);
  const net = gross - per;
  // Assurance vie à ton nom payée par l'EURL : de la rémunération (cotisations, impôt,
  // CAF), versée à l'assureur plutôt que sur ton compte.
  const lifeInsurance = Math.min(Math.max(0, companyLifeInsurance), net);
  return {
    margin,
    retained: kept,
    gross,
    companyPer: per,
    /** Rémunération moins le PER payé par l'EURL : imposable, assurance vie comprise. */
    net,
    companyLifeInsurance: lifeInsurance,
    /** Versée sur ton compte : net moins l'assurance vie payée par l'EURL. */
    paid: net - lifeInsurance,
    contributions: paid > 0 ? paid - gross : 0,
  };
}

/**
 * Plafond de déduction des versements PER d'un gérant d'EURL (article 154 bis) : 10 % de
 * la rémunération jusqu'à 8 PASS, plus 15 % de la part entre 1 et 8 PASS, au moins 10 %
 * du PASS. La rémunération s'entend avant déduction de ces versements.
 */
export function companyPerCeiling(income: number, pass: number) {
  const base = Math.min(Math.max(0, income), 8 * pass);
  return Math.max(0.1 * pass, 0.1 * base + 0.15 * Math.max(0, base - pass));
}

/** Impôt sur les sociétés : 15 % jusqu'à 42 500 € de bénéfice (PME), 25 % au-delà. */
export const IS_REDUCED_LIMIT = 42_500;
export function corporateTax(profit: number) {
  if (profit <= 0) return 0;
  return Math.round(
    Math.min(profit, IS_REDUCED_LIMIT) * 0.15 + Math.max(0, profit - IS_REDUCED_LIMIT) * 0.25,
  );
}

/** Forme de la société : EURL (gérant associé unique TNS) ou SASU (président assimilé salarié). */
export type LegalForm = 'EURL' | 'SASU';
/**
 * Régime fiscal de la société : IS, ou IR (bénéfice imposé chez l'associé, au barème). EURL à
 * l'IR : tout le bénéfice est imposé en BIC/BNC, sans abattement, cotisations TNS dessus.
 * SASU à l'IR (option de 5 exercices au plus) : la rémunération reste un salaire, le reste du
 * bénéfice est imposé chez l'associé, même laissé dans la société, avec les prélèvements sociaux.
 */
export type TaxRegime = 'IS' | 'IR';

/**
 * Bénéfice laissé dans la société qui économise quelque chose : à l'IS (IS au lieu de
 * cotisations et d'impôt) et en SASU à l'IR (prélèvements sociaux au lieu de cotisations).
 * En EURL à l'IR, tout le bénéfice est imposé et soumis aux cotisations, versé ou non.
 */
export const retainedAllowed = (p: { selfEmployed: number | null; ir?: boolean; companyPerAllowed?: boolean }) =>
  p.selfEmployed === null && !(p.ir && p.companyPerAllowed !== false);

/** Prélèvements sociaux sur les revenus du capital : 17,2 %, puis 18,6 % à partir des revenus 2026. */
export const capitalLevyRate = (year: number) => (year >= 2026 ? 0.186 : 0.172);
/** Part impôt sur le revenu du prélèvement forfaitaire unique, et taux de l'acompte retenu au versement. */
export const DIVIDEND_FLAT_TAX = 0.128;
/** Abattement sur les dividendes imposés au barème (option globale du foyer). */
export const DIVIDEND_ALLOWANCE = 0.4;
/** CSG déductible du revenu imposable, l'année du versement, quand les dividendes vont au barème. */
export const DEDUCTIBLE_CSG = 0.068;
/** EURL : part du capital, des primes et du compte courant au-delà de laquelle les dividendes paient des cotisations TNS. */
export const DIVIDEND_TNS_THRESHOLD = 0.1;

/**
 * Dividendes versés dans l'année à l'associé unique, et ce qu'ils coûtent :
 * - SASU : prélèvements sociaux sur tout le montant, jamais de cotisations ;
 * - EURL (gérant TNS) : prélèvements sociaux jusqu'à 10 % du capital social, des primes
 *   d'émission et du compte courant d'associé ; au-delà, cotisations TNS (sans droits) au taux
 *   de l'année, appelées par l'URSSAF avec les autres et payées par la société.
 * Impôt : prélèvement forfaitaire de 12,8 % (retenu dès le versement comme acompte), ou, sur
 * option, barème après abattement de 40 %, une part de la CSG étant alors déductible.
 * Ressources CAF : le montant brut au prélèvement forfaitaire, après abattement au barème.
 */
export function dividendTax(o: {
  gross: number;
  legalForm: LegalForm;
  /** EURL : capital social et primes d'émission. */
  capital: number;
  /** EURL : compte courant d'associé, moyen sur l'année. */
  currentAccount: number;
  /** Imposés au barème (option pour tous les revenus du capital du foyer). */
  progressive: boolean;
  /** Taux des cotisations TNS de l'année (cotisations ÷ rémunération nette). */
  socialRate: number;
  year: number;
}) {
  const gross = Math.max(0, o.gross);
  const threshold =
    o.legalForm === 'EURL'
      ? DIVIDEND_TNS_THRESHOLD * (Math.max(0, o.capital) + Math.max(0, o.currentAccount))
      : null;
  const excess = threshold === null ? 0 : Math.max(0, gross - threshold);
  const levied = gross - excess;
  const socialLevies = levied * capitalLevyRate(o.year);
  const withheld = gross * DIVIDEND_FLAT_TAX;
  const taxable = o.progressive ? gross * (1 - DIVIDEND_ALLOWANCE) : 0;
  return {
    gross,
    /** EURL : montant jusqu'auquel les dividendes échappent aux cotisations ; null en SASU. */
    threshold,
    /** EURL : part au-delà du seuil, soumise aux cotisations TNS. */
    excess,
    /** Prélèvements sociaux, retenus au versement. */
    socialLevies,
    /** Cotisations TNS sur la part au-delà du seuil, payées par la société. */
    contributions: excess * Math.max(0, o.socialRate),
    /** Acompte d'impôt de 12,8 %, retenu au versement et déduit de l'impôt de l'année. */
    withheld,
    /** Impôt forfaitaire de 12,8 %, hors barème ; 0 au barème. */
    flatTax: o.progressive ? 0 : withheld,
    /** Montant ajouté au revenu imposable (barème, après abattement) ; 0 sinon. */
    taxable,
    /** CSG déductible du revenu imposable (barème) ; 0 sinon. */
    deductible: o.progressive ? levied * DEDUCTIBLE_CSG : 0,
    cafResources: o.progressive ? taxable : gross,
    /** Versé sur ton compte : brut moins prélèvements sociaux et acompte. */
    received: gross - socialLevies - withheld,
  };
}

export type Dividends = ReturnType<typeof dividendTax>;

/** IS d'un exercice au-delà duquel l'exercice suivant paie des acomptes trimestriels. */
export const IS_INSTALLMENT_THRESHOLD = 3_000;
/** Mois des acomptes d'IS (le 15) et du solde de l'exercice précédent (15 mai, exercice civil). */
export const IS_INSTALLMENT_MONTHS = [3, 6, 9, 12];
export const IS_BALANCE_MONTH = 5;

/** Acomptes d'IS payés pendant un exercice : un quart de l'IS du précédent, s'il dépasse le seuil. */
export const isInstallments = (previousTax: number) =>
  previousTax > IS_INSTALLMENT_THRESHOLD ? previousTax : 0;

export type CashMonth = {
  month: number;
  /** Factures encaissées dans le mois. */
  receipts: number;
  /** Les mêmes, par mois de travail (année, mois), dans l'ordre. */
  receiptsFrom: { year: number; month: number; amount: number }[];
  charges: number;
  /** Rémunération versée au gérant (hors PER payé par l'EURL). */
  pay: number;
  /** Part de pay qui solde la rémunération de N − 1. */
  previousPay: number;
  /** Rémunération saisie (versement réel), pas calculée. */
  payEntered: boolean;
  /** Mois écoulé figé : ses montants ne changent plus (sauf versement réel saisi). */
  frozen: boolean;
  /** PER pro saisi (versement réel), pas calculé. */
  companyPerEntered: boolean;
  /** Assurance vie payée par l'EURL saisie (versement réel), pas calculée. */
  companyLifeInsuranceEntered: boolean;
  /** Compte ouvert ce mois-là (faux avant le mois d'ouverture de la première année). */
  active: boolean;
  companyPer: number;
  /** Assurance vie à ton nom payée par l'EURL (part de la rémunération, hors pay). */
  companyLifeInsurance: number;
  /** Dividendes versés (brut : prélèvements et acompte d'impôt compris, retenus par la société). */
  dividends: number;
  contributions: number;
  /** Acomptes d'IS, et solde de l'exercice précédent en mai (négatif : remboursement). */
  corporateTax: number;
  /** Encaissements moins décaissements du mois. */
  flow: number;
  /** Solde du compte en fin de mois. */
  balance: number;
};

/**
 * Mois écoulés figés d'une année : valeurs calculées des mois 1 à month au moment où ils se
 * sont clos (rémunération, PER pro, cotisations lissées hors régularisation, PER perso).
 */
export type FrozenMonths = {
  month: number;
  pay: number[];
  companyPer: number[];
  contributions: number[];
  perPersonal: number[];
};

/** Mois figés lus d'un champ JSON ; null s'il est absent ou mal formé. */
export function frozenMonths(v: unknown): FrozenMonths | null {
  if (!v || typeof v !== 'object') return null;
  const f = v as Partial<FrozenMonths>;
  const ok = (a: unknown) => Array.isArray(a) && a.every((x) => typeof x === 'number');
  if (typeof f.month !== 'number' || !ok(f.pay) || !ok(f.companyPer) || !ok(f.contributions) || !ok(f.perPersonal))
    return null;
  return f as FrozenMonths;
}

/** Mois clos d'une année à une date : ceux avant le mois en cours (0 à 12). */
export function closedMonths(year: number, now: Date) {
  // Fuseau local du serveur, comme la date du jour (today).
  const y = now.getFullYear();
  return year < y ? 12 : year > y ? 0 : now.getMonth();
}

/**
 * Répartit un total annuel sur les mois non fixés : chaque mois fixé (saisi ou figé) garde
 * son montant, les autres se partagent le reste à parts égales. Reste négatif : 0 chacun,
 * l'excédent est rendu dans over (et tout le reste quand aucun mois n'est libre).
 */
export function spread(total: number, fixed: (number | null)[], active: boolean[]) {
  const free = fixed.filter((f, i) => f === null && active[i]).length;
  const rest = total - fixed.reduce<number>((t, f, i) => t + (active[i] && f !== null ? f : 0), 0);
  const base = free > 0 ? Math.max(0, rest) / free : 0;
  return {
    base,
    over: free > 0 ? Math.min(0, rest) : rest,
    values: fixed.map((f, i) => (!active[i] ? 0 : f ?? base)),
  };
}

/** Mois d'encaissement du travail d'un mois : facture au 1er du mois suivant, plus un mois par tranche de 30 jours de délai. */
export function cashMonth(year: number, month: number, paymentDays: number) {
  const i = year * 12 + (month - 1) + 1 + Math.floor(paymentDays / 30);
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

/**
 * Trésorerie de l'EURL mois par mois sur un exercice civil. Le travail d'un mois est
 * facturé le 1er du mois suivant et encaissé un mois plus tard par tranche de 30 jours
 * de délai (mois commercial : à 30 jours, le travail de janvier est encaissé en mars). Rémunération,
 * cotisations, PER et assurance vie payés par l'EURL sont lissés sur 12 mois ; une charge sans mois est
 * payée par douzièmes. IS : acomptes les 15 mars, juin, septembre et décembre (un quart
 * de l'IS de N − 1 au-delà de 3 000 €), solde de N − 1 le 15 mai. Hors TVA.
 */
export function cashFlow(o: {
  year: number;
  openingCash: number;
  /**
   * Chiffre d'affaires HT par mois de travail, avec le délai de paiement du client ; cash : mois
   * d'encaissement connu (facture réelle), à la place de l'estimation.
   */
  invoices: {
    year: number;
    month: number;
    amount: number;
    paymentDays: number;
    cash?: { year: number; month: number };
  }[];
  /** Charges de l'année : montants facturés, sortis en entier (même une dépense partagée). */
  charges: { amount: number; month?: number | null; months?: number[] | null }[];
  pay: number;
  companyPer: number;
  /** Assurance vie payée par l'EURL, lissée comme le PER ; absente : 0. */
  companyLifeInsurance?: number;
  contributions: number;
  /** IS de l'exercice, et des deux précédents (N − 1, N − 2). */
  corporateTax: number;
  corporateTaxPrevious: number;
  corporateTaxBeforePrevious: number;
  /**
   * Seuil sous lequel le compte ne descend pas : la rémunération du mois est réduite
   * d'autant (jusqu'à 0) puis rattrapée dès que le compte le permet. Le total de
   * l'année ne change pas. Null : rémunération lissée, sans ajustement.
   */
  floor?: number | null;
  /**
   * Rémunération minimale d'un mois : pour l'atteindre, le compte peut descendre sous le
   * seuil (réserve de sécurité), jamais sous zéro. 0 : la réserve n'est jamais entamée.
   */
  minPay?: number;
  /**
   * Rémunération de N − 1 restant à verser au 1er janvier : inscrite en charge de N − 1,
   * elle est payée en priorité, sur les factures de fin N − 1 encaissées en début d'année.
   */
  previousPay?: number;
  /**
   * Première année : mois d'ouverture du compte de la société. Rien n'entre ni ne sort
   * avant : ce qui est payé plus tôt l'est à l'ouverture ; rémunération, PER, cotisations
   * et charges mensuelles sont réparties sur les mois ouverts.
   */
  startMonth?: number | null;
  /**
   * Prélèvements URSSAF de l'année, de janvier à décembre : ils remplacent les
   * cotisations lissées. Null : cotisations de l'année lissées sur les mois ouverts.
   */
  contributionDebits?: number[] | null;
  /**
   * Cotisations de N − 1 restant à régulariser (dues moins prélevées), sans
   * prélèvements saisis : réparties de juillet à septembre, comme l'URSSAF en général.
   */
  contributionsCatchUp?: number;
  /**
   * Rémunération réellement versée, de janvier à décembre : un montant remplace le calcul
   * du mois ; null : mois calculé (réserve, minimum, rattrapage).
   */
  payments?: (number | null)[] | null;
  /** PER pro réellement payé, de janvier à décembre : un montant remplace le calcul du mois. */
  companyPerPayments?: (number | null)[] | null;
  /** Assurance vie réellement payée par l'EURL, de janvier à décembre : un montant remplace le calcul du mois. */
  companyLifeInsurancePayments?: (number | null)[] | null;
  /** Dividendes bruts versés, de janvier à décembre (null : rien) ; absents : aucun. */
  dividends?: (number | null)[] | null;
  /**
   * Mois écoulés figés : leurs montants restent ceux du moment où ils se sont clos. Les
   * totaux de l'année moins ces mois (et les versements saisis) sont répartis sur les autres.
   */
  frozen?: FrozenMonths | null;
}) {
  const start = Math.min(12, Math.max(1, o.startMonth ?? 1));
  const open = 13 - start;
  const debits = o.contributionDebits ?? null;
  // Régularisation de N − 1 : de juillet à septembre (à partir de l'ouverture du compte).
  const catchUpFrom = Math.max(7, start);
  const catchUpTo = Math.max(9, start);
  const catchUp = debits ? 0 : (o.contributionsCatchUp ?? 0) / (catchUpTo - catchUpFrom + 1);
  const actives = Array.from({ length: 12 }, (_, i) => i + 1 >= start);
  const fz = o.frozen ?? null;
  const frozenAt = (i: number, a: number[] | undefined) => (fz && i < fz.month ? (a?.[i] ?? null) : null);
  // Mois fixés : versement saisi, sinon mois écoulé figé ; les autres se partagent le reste.
  const fixedPay = actives.map((_, i) => o.payments?.[i] ?? frozenAt(i, fz?.pay));
  const fixedPer = actives.map((_, i) => o.companyPerPayments?.[i] ?? frozenAt(i, fz?.companyPer));
  const fixedContributions = actives.map((_, i) => frozenAt(i, fz?.contributions));
  const pays = spread(o.pay, fixedPay, actives);
  const pers = spread(o.companyPer, fixedPer, actives);
  // Assurance vie : mois saisis, le reste de l'année réparti sur les autres (pas de mois figés).
  const lives = spread(
    o.companyLifeInsurance ?? 0,
    actives.map((_, i) => o.companyLifeInsurancePayments?.[i] ?? null),
    actives,
  );
  const contributionsBase = spread(o.contributions, fixedContributions, actives);
  const months = Array.from({ length: 12 }, (_, i) => {
    const active = actives[i];
    return {
      month: i + 1,
      active,
      receipts: 0,
      receiptsFrom: [] as { year: number; month: number; amount: number }[],
      charges: 0,
      pay: pays.values[i],
      companyPer: pers.values[i],
      companyLifeInsurance: lives.values[i],
      // Versé avant l'ouverture du compte : impossible, compté à l'ouverture.
      dividends: active
        ? i + 1 === start
          ? (o.dividends ?? []).slice(0, start).reduce<number>((t, d) => t + (d ?? 0), 0)
          : (o.dividends?.[i] ?? 0)
        : 0,
      contributions: debits
        ? // Prélevé avant l'ouverture du compte : à l'ouverture.
          i + 1 === start
          ? debits.slice(0, start).reduce((t, d) => t + d, 0)
          : active
            ? debits[i]
            : 0
        : contributionsBase.values[i] + (i + 1 >= catchUpFrom && i + 1 <= catchUpTo ? catchUp : 0),
      corporateTax: 0,
    };
  });
  /** Factures du travail de l'année encaissées après le 31 décembre. */
  let receivables = 0;
  for (const inv of o.invoices) {
    // Pas de date exacte : 30 jours après le 1er tombe le 31 ou le 1er selon la longueur du mois.
    const cash = inv.cash ?? cashMonth(inv.year, inv.month, inv.paymentDays);
    const y = cash.year;
    // Payé avant l'ouverture du compte : encaissé à son ouverture.
    if (y === o.year) {
      const m = months[Math.max(cash.month, start) - 1];
      m.receipts += inv.amount;
      const from = m.receiptsFrom.find((f) => f.year === inv.year && f.month === inv.month);
      if (from) from.amount += inv.amount;
      else m.receiptsFrom.push({ year: inv.year, month: inv.month, amount: inv.amount });
    }
    else if (y > o.year && inv.year === o.year) receivables += inv.amount;
  }
  for (const c of o.charges) {
    if (c.months) c.months.forEach((a, i) => (months[Math.max(i + 1, start) - 1].charges += a));
    else if (c.month) months[Math.max(c.month, start) - 1].charges += c.amount;
    else for (const m of months) if (m.active) m.charges += c.amount / open;
  }
  const installments = isInstallments(o.corporateTaxPrevious);
  for (const m of IS_INSTALLMENT_MONTHS) months[m - 1].corporateTax += installments / 4;
  // Solde de N − 1 : son IS moins les acomptes payés pendant N − 1 (sur l'IS de N − 2).
  months[IS_BALANCE_MONTH - 1].corporateTax +=
    o.corporateTaxPrevious - isInstallments(o.corporateTaxBeforePrevious);

  let balance = o.openingCash;
  /** Rémunération reportée, à rattraper les mois suivants ; d'abord le reste de N − 1. */
  let previousLeft = Math.max(0, o.previousPay ?? 0);
  // Mois fixés au-delà du total de l'année : versé en avance (négatif) ; tous les mois fixés
  // en dessous : reste à verser l'année suivante.
  let deferred = previousLeft + pays.over;
  const floor = o.floor ?? null;
  const minPay = Math.max(0, o.minPay ?? 0);
  const others = months.map(
    (m) => m.receipts - m.charges - m.companyPer - m.companyLifeInsurance - m.dividends - m.contributions - m.corporateTax,
  );
  // Rémunération prévue de chaque mois : saisie ou figée, sinon répartie.
  const planned = months.map((m) => m.pay);
  const result: CashMonth[] = months.map((m, i) => {
    const other = others[i];
    const due = m.pay + deferred;
    const room = balance + other;
    // De quoi couvrir les mois suivants jusqu'en décembre, rémunération normale comprise
    // (régularisation URSSAF, solde d'IS, charges annuelles) : le rattrapage n'y touche pas.
    let need = 0;
    let cum = 0;
    // Pareil avec le minimum seulement : le mois ne verse au-delà du minimum que ce qui
    // laisse aux mois suivants de quoi verser le leur sans passer sous le seuil.
    let needMin = 0;
    let cumMin = 0;
    for (let j = i + 1; j < 12; j++) {
      cum += others[j] - planned[j];
      need = Math.max(need, -cum);
      cumMin += others[j] - (fixedPay[j] ?? Math.min(planned[j], minPay));
      needMin = Math.max(needMin, -cumMin);
    }
    const paid = fixedPay[i];
    const entered = o.payments?.[i] != null;
    let pay: number;
    // Compte pas encore ouvert : rien ne sort, le dû est reporté.
    if (!m.active) pay = 0;
    else if (paid !== null) pay = paid;
    else if (floor === null) pay = Math.max(0, due);
    else {
      // Le mois d'abord, sans passer sous le seuil ; au moins minPay en puisant dans la
      // réserve, tant que le compte reste positif.
      // Une baisse à venir est anticipée au plus tard possible : l'argent versé tôt rapporte
      // sur l'épargne, pas sur le compte de l'EURL.
      const free = room - floor;
      const base = Math.max(0, Math.min(m.pay, Math.max(free - needMin, Math.min(minPay, room))));
      // Puis le rattrapage, sur ce qui reste une fois les mois suivants couverts.
      const catchUp = Math.max(0, Math.min(deferred, free - base - need));
      pay = Math.max(0, Math.min(due, base + catchUp));
    }
    // Versé en plus de ce qui était dû : en avance sur les mois suivants (négatif).
    deferred = due - pay;
    const previousPay = Math.min(previousLeft, pay);
    previousLeft -= previousPay;
    const flow = other - pay;
    balance += flow;
    return {
      ...m,
      pay,
      payEntered: entered,
      frozen: !!fz && i < fz.month && m.active,
      companyPerEntered: o.companyPerPayments?.[i] != null,
      companyLifeInsuranceEntered: o.companyLifeInsurancePayments?.[i] != null,
      previousPay,
      flow,
      balance,
    };
  });
  const lowest = result.filter((m) => m.active).reduce((a, b) => (b.balance < a.balance ? b : a));
  return {
    months: result,
    closing: balance,
    lowest: { month: lowest.month, balance: lowest.balance },
    receivables,
    /** Rémunération de l'année que le seuil n'a pas permis de verser avant le 31 décembre. */
    payDeferred: deferred - previousLeft,
    /** Reste de N − 1 toujours pas versé au 31 décembre. */
    previousPayLeft: previousLeft,
    /** IS de l'exercice restant à payer au solde, le 15 mai suivant. */
    corporateTaxDue: o.corporateTax - installments,
    /**
     * Montant d'un mois non fixé (ni saisi ni figé) : le total de l'année moins les mois fixés,
     * réparti sur les autres. Cotisations hors régularisation de N − 1 et hors prélèvements.
     */
    base: { pay: pays.base, companyPer: pers.base, contributions: contributionsBase.base },
    /** Cotisations de chaque mois hors régularisation de N − 1 (prélèvements saisis tels quels). */
    contributionsBase: result.map((m, i) => (debits ? m.contributions : contributionsBase.values[i])),
  };
}

/** Abattement forfaitaire de 10 % d'un revenu, borné, sans dépasser le revenu. */
export function allowanceOf(income: number, a: TaxValue['allowance']) {
  if (income <= 0) return 0;
  // Arrondi à l'euro, comme sur l'avis d'impôt.
  return Math.round(Math.min(income, Math.max(a.min, Math.min(a.max, income * a.rate))));
}

/** Impôt d'un revenu imposable réparti sur n parts (barème progressif). */
function taxForParts(taxable: number, parts: number, brackets: TaxValue['brackets']) {
  const perPart = taxable / parts;
  let tax = 0;
  brackets.forEach((b, i) => {
    const upper = brackets[i + 1]?.from ?? Infinity;
    if (perPart > b.from) tax += (Math.min(perPart, upper) - b.from) * b.rate;
  });
  return tax * parts;
}

export type IncomeTax = {
  /** Abattement de 10 % total (déclarant et conjoint). */
  allowance: number;
  /** Revenu net imposable, après abattement et déductions (PER). */
  taxable: number;
  /** Impôt avant plafonnement du quotient familial et décote. */
  beforeCap: number;
  /** Impôt après plafonnement du quotient familial. */
  afterCap: number;
  decote: number;
  /** Impôt après décote, avant réductions et crédits. */
  beforeReductions: number;
  /** Réductions et crédits d'impôt retenus (sans rendre l'impôt négatif). */
  reductions: number;
  /** Crédits d'impôt remboursables (emploi à domicile, garde). */
  credits: number;
  /** Impôt dû, à l'euro ; négatif : remboursement. */
  tax: number;
};

/**
 * Impôt sur le revenu du foyer : abattement de 10 % par salaire (pas sur un
 * bénéfice d'entreprise individuelle, passé dans freeIncomes), déduction PER,
 * barème par part, plafonnement du quotient familial, décote, puis réductions.
 */
export function incomeTax(
  t: TaxValue,
  h: {
    couple: boolean;
    parts: number;
    incomes: number[];
    freeIncomes?: number[];
    perDeduction: number;
    /** Autres déductions du revenu global (CSG déductible des dividendes au barème). */
    deductions?: number;
    reductions?: number;
    /** Crédits d'impôt : remboursés s'ils dépassent l'impôt. */
    credits?: number;
  },
): IncomeTax {
  const allowance = h.incomes.reduce((s, i) => s + allowanceOf(i, t.allowance), 0);
  const gross = [...h.incomes, ...(h.freeIncomes ?? [])].reduce((s, i) => s + Math.max(0, i), 0);
  const taxable = Math.max(0, gross - allowance - h.perDeduction - Math.max(0, h.deductions ?? 0));
  const baseParts = h.couple ? 2 : 1;
  const parts = Math.max(baseParts, h.parts);
  const beforeCap = taxForParts(taxable, parts, t.brackets);
  const extraHalfParts = (parts - baseParts) * 2;
  const afterCap = Math.max(
    beforeCap,
    taxForParts(taxable, baseParts, t.brackets) - t.halfPartCap * extraHalfParts,
  );
  const d = h.couple ? t.decote.couple : t.decote.single;
  const decote = Math.min(afterCap, Math.max(0, d - t.decote.rate * afterCap));
  const beforeReductions = Math.round(afterCap - decote);
  const reductions = Math.min(beforeReductions, Math.max(0, h.reductions ?? 0));
  const credits = Math.round(Math.max(0, h.credits ?? 0));
  return {
    allowance,
    taxable,
    beforeCap,
    afterCap,
    decote,
    beforeReductions,
    reductions,
    credits,
    tax: beforeReductions - reductions - credits,
  };
}

/**
 * Ressources retenues par la CAF (revenu net catégoriel du foyer) : salaires après
 * l'abattement de 10 %, bénéfices d'entreprise individuelle tels quels (freeIncomes),
 * sans la déduction PER.
 */
export function cafResources(incomes: number[], a: TaxValue['allowance'], freeIncomes: number[] = []) {
  return (
    incomes.reduce((s, i) => s + Math.max(0, i) - allowanceOf(i, a), 0) +
    freeIncomes.reduce((s, i) => s + Math.max(0, i), 0)
  );
}

/** Plafonds pour un nombre d'enfants ; null sans allocations familiales (moins de 2 enfants). */
export function cafCeilings(c: CafValue, children: number) {
  if (children < 2) return null;
  const extra = (children - 2) * c.perExtraChild;
  return { tier1: c.tier1 + extra, tier2: c.tier2 + extra };
}

/**
 * Allocations familiales mensuelles pour des ressources : taux plein jusqu'au
 * premier plafond, moitié jusqu'au second, quart au-delà. Juste au-dessus d'un
 * plafond, le complément dégressif lisse la baisse : le foyer touche le montant
 * du palier précédent diminué d'un douzième du dépassement, sans descendre sous
 * celui de son palier.
 */
export function cafMonthly(full: number, resources: number, c: { tier1: number; tier2: number }) {
  const levels = [full, full / 2, full / 4];
  const tier = resources <= c.tier1 ? 0 : resources <= c.tier2 ? 1 : 2;
  if (tier === 0) return { tier, monthly: full, supplement: 0 };
  const excess = resources - (tier === 1 ? c.tier1 : c.tier2);
  const monthly = Math.max(levels[tier], levels[tier - 1] - excess / 12);
  return { tier, monthly, supplement: monthly - levels[tier] };
}

/**
 * Chiffre d'affaires annuel maximal pour que les ressources CAF du foyer restent
 * sous le plafond (recherche par dichotomie sur la rémunération du gérant).
 */
export function maxRevenueUnder(
  ceiling: number,
  o: {
    charges: number;
    socialRate: number;
    partnerIncome: number;
    allowance: TaxValue['allowance'];
    /** Bénéfice laissé dans la société, non versé. */
    retained?: number;
    /** PER payé par l'EURL : pris sur la rémunération, hors ressources CAF. */
    companyPer?: number;
    /** Autres ressources de l'année, hors abattement (dividendes, bénéfice d'une SASU à l'IR). */
    otherResources?: number;
    /** EURL à l'IR : le bénéfice compte sans l'abattement de 10 %. */
    ownFree?: boolean;
  },
) {
  const resources = (net: number) =>
    o.ownFree
      ? cafResources([o.partnerIncome], o.allowance, [net, o.otherResources ?? 0])
      : cafResources([net, o.partnerIncome], o.allowance, [o.otherResources ?? 0]);
  const kept = o.retained ?? 0;
  const per = o.companyPer ?? 0;
  if (resources(0) > ceiling) return o.charges + kept;
  let lo = 0;
  let hi = 10_000_000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (resources(mid) <= ceiling) lo = mid;
    else hi = mid;
  }
  return (lo + per) * (1 + o.socialRate) + o.charges + kept;
}

/** Revenu du foyer pour un chiffre d'affaires : rémunération, impôt et allocations (N + 2). */
type TradeoffInput = {
  tax: TaxValue;
  couple: boolean;
  parts: number;
  perDeduction: number;
  reductions: number;
  partnerIncome: number;
  /** Net à payer avant impôt du conjoint, compté dans le revenu ; absent : partnerIncome. */
  partnerNet?: number;
  charges: number;
  socialRate: number;
  /** Bénéfice laissé dans la société, non versé. */
  retained?: number;
  /** PER payé par l'EURL (hors perDeduction, qui ne compte que les versements personnels). */
  companyPer?: number;
  /** Dividendes de l'année : ils ne dépendent pas du chiffre d'affaires. */
  dividends?: Dividends | null;
  /** Allocations mensuelles à taux plein. */
  full: number;
  ceilings: { tier1: number; tier2: number };
};

function householdAt(revenue: number, o: TradeoffInput) {
  const pay = remuneration(revenue, o.charges, o.socialRate, o.retained, o.companyPer).net;
  const d = o.dividends ?? null;
  const tax =
    incomeTax(o.tax, {
      couple: o.couple,
      parts: o.parts,
      incomes: [pay, o.partnerIncome],
      freeIncomes: d ? [d.taxable] : [],
      perDeduction: o.perDeduction,
      deductions: d?.deductible ?? 0,
      reductions: o.reductions,
    }).tax + Math.round(d?.flatTax ?? 0);
  const resources = cafResources([pay, o.partnerIncome], o.tax.allowance, [d?.cafResources ?? 0]);
  const allowances = 12 * cafMonthly(o.full, resources, o.ceilings).monthly;
  return {
    revenue,
    remuneration: pay,
    tax,
    allowances,
    net: pay + (o.partnerNet ?? o.partnerIncome) + (d ? d.gross - d.socialLevies : 0) - tax + allowances,
  };
}

/**
 * Faut-il dépasser le premier plafond CAF ? Compare le revenu du foyer (rémunération +
 * conjoint − impôt + allocations, celles-ci perçues en N + 2) au chiffre d'affaires du
 * plafond et à celui de l'année. Juste au-dessus du plafond, le complément dégressif
 * retire un euro d'allocations par euro de ressources : chaque euro de chiffre
 * d'affaires en plus peut alors faire baisser le revenu du foyer, jusqu'à la perte
 * maximale (allocations tombées à la moitié). Le seuil de rentabilité est le chiffre
 * d'affaires au-delà duquel le foyer gagne de nouveau plus qu'au plafond.
 * null si les revenus du conjoint dépassent à eux seuls le plafond.
 */
export function cafTradeoff(revenue: number, o: TradeoffInput) {
  const under = (ceiling: number) =>
    maxRevenueUnder(ceiling, {
      charges: o.charges,
      socialRate: o.socialRate,
      partnerIncome: o.partnerIncome,
      allowance: o.tax.allowance,
      retained: o.retained,
      companyPer: o.companyPer,
      otherResources: o.dividends?.cafResources ?? 0,
    });
  const others = cafResources([0, o.partnerIncome], o.tax.allowance, [o.dividends?.cafResources ?? 0]);
  if (others > o.ceilings.tier1) return null;
  const ceilingRevenue = under(o.ceilings.tier1);
  const atCeiling = householdAt(ceilingRevenue, o);
  // Fin du complément dégressif : allocations à la moitié (ressources = plafond + 6 mois).
  const halfRevenue = under(Math.min(o.ceilings.tier2, o.ceilings.tier1 + 6 * o.full));
  const worst = householdAt(halfRevenue, o);
  let breakEven: number | null = null;
  if (worst.net < atCeiling.net) {
    // Au-delà, le revenu remonte : dichotomie jusqu'à retrouver celui du plafond.
    let lo = halfRevenue;
    let hi = halfRevenue + 10_000;
    while (householdAt(hi, o).net < atCeiling.net && hi < halfRevenue + 1_000_000) hi += 10_000;
    if (householdAt(hi, o).net >= atCeiling.net) {
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (householdAt(mid, o).net >= atCeiling.net) hi = mid;
        else lo = mid;
      }
      breakEven = hi;
    }
  }
  return {
    ceiling: atCeiling,
    /** Fin du complément dégressif : là où le dépassement coûte le plus. */
    worst,
    /** Chiffre d'affaires à partir duquel dépasser le plafond redevient rentable. */
    breakEven,
    current: householdAt(revenue, o),
  };
}

// ------------------------------------------------------------ Optimisation

/**
 * Réductions et crédits d'impôt (règles en vigueur pour les revenus 2025 et 2026).
 * Réductions : dons (75 % jusqu'à 1 000 € pour l'aide aux personnes en difficulté, puis
 * 66 % dans la limite de 20 % du revenu imposable), enfants scolarisés (forfait par
 * enfant). Crédits, remboursés au-delà de l'impôt : emploi à domicile (50 % de
 * 12 000 € + 1 500 € par enfant à charge, au plus 15 000 €) et garde des enfants de
 * moins de 6 ans (50 % de 3 500 € par enfant).
 */
export const TAX_BREAKS = {
  donationsAidLimit: 1_000,
  donationsRate: 0.66,
  donationsAidRate: 0.75,
  donationsIncomeShare: 0.2,
  schooling: { college: 61, highSchool: 153, higherEducation: 183 },
  homeHelp: { base: 12_000, perChild: 1_500, max: 15_000, rate: 0.5 },
  childcare: { perChild: 3_500, rate: 0.5 },
};

export type TaxBreakInput = {
  donations: number;
  donationsAid: number;
  college: number;
  highSchool: number;
  higherEducation: number;
  homeHelp: number;
  childcare: number;
  childcareKids: number;
};

export function taxBreaks(b: TaxBreakInput, taxable: number, children: number) {
  const k = TAX_BREAKS;
  const aid = Math.min(b.donationsAid, k.donationsAidLimit);
  // Au-delà de 20 % du revenu imposable, l'excédent est reporté sur 5 ans (non compté ici).
  const other = Math.min(b.donations + b.donationsAid - aid, taxable * k.donationsIncomeShare);
  const donations = aid * k.donationsAidRate + Math.max(0, other) * k.donationsRate;
  const schooling =
    b.college * k.schooling.college +
    b.highSchool * k.schooling.highSchool +
    b.higherEducation * k.schooling.higherEducation;
  const homeCap = Math.min(k.homeHelp.max, k.homeHelp.base + k.homeHelp.perChild * children);
  const homeHelp = Math.min(b.homeHelp, homeCap) * k.homeHelp.rate;
  const childcare = Math.min(b.childcare, k.childcare.perChild * b.childcareKids) * k.childcare.rate;
  return {
    donations: Math.round(donations),
    schooling,
    homeHelp: Math.round(homeHelp),
    childcare: Math.round(childcare),
    reductions: Math.round(donations) + schooling,
    credits: Math.round(homeHelp) + Math.round(childcare),
  };
}

export type ProjectionInput = {
  revenue: number;
  charges: number;
  socialRate: number;
  tax: TaxValue;
  couple: boolean;
  parts: number;
  /** Salaire net imposable du conjoint : impôt et CAF. */
  partnerIncome: number;
  /** Net à payer avant impôt du conjoint : ce qui arrive sur le compte ; absent : partnerIncome. */
  partnerNet?: number;
  /** Bénéfice d'entreprise individuelle (année sans EURL) ; null : EURL. */
  selfEmployed: number | null;
  children: number;
  /** Allocations de N + 2 : montant à taux plein et plafonds ; null si inconnus. */
  caf: { full: number; ceilings: { tier1: number; tier2: number } | null } | null;
  /** Plafond PER disponible du foyer (avis d'impôt) ; null : inconnu. */
  perCeiling: number | null;
  /** PASS de l'année, pour le plafond du PER payé par l'EURL (154 bis). */
  pass?: number;
  /** Allocations perçues dans l'année (d'après les ressources de N − 2), par an ; 0 si inconnues. */
  received?: number;
  /** EURL : assurance vie à ton nom payée par la société, par an ; absente : 0. */
  companyLifeInsurance?: number;
  /**
   * PER pro payé par la société et déduit de la rémunération (article 154 bis) : réservé au
   * gérant TNS (EURL) ; faux en SASU. Absent : permis.
   */
  companyPerAllowed?: boolean;
  /** Dividendes versés dans l'année (ils ne dépendent pas des leviers) ; absents : aucun. */
  dividends?: Dividends | null;
  /** Société à l'IR (bénéfice imposé chez l'associé) ; absent : à l'IS. */
  ir?: boolean;
  /** Taux des prélèvements sociaux de l'année (bénéfice laissé d'une SASU à l'IR). */
  levyRate?: number;
};

export type Levers = TaxBreakInput & {
  /** PER personnels, déduits du revenu global (6NS, 6NT) dans le plafond de l'avis. */
  perSelf: number;
  perPartner: number;
  /**
   * EURL : PER pro payé par la société, déduit de ta rémunération (154 bis), plafond
   * propre calculé sur cette rémunération et le PASS.
   */
  perCompany: number;
  retainedProfit: number;
  otherReductions: number;
};

/** Plafond annuel de la sécurité sociale (PASS) ; pour une année non listée, le plus proche avant. */
export const PASS: Record<number, number> = { 2023: 43_992, 2024: 46_368, 2025: 47_100, 2026: 48_060 };
export function passOf(year: number) {
  const years = Object.keys(PASS).map(Number).sort((a, b) => a - b);
  return years.reduce((v, y) => (y <= year ? PASS[y] : v), PASS[years[0]]);
}

/**
 * Estimation du plafond PER du foyer pour N, tant que l'avis de N n'est pas arrivé :
 * - le reste du plafond de N − 1, une fois ses versements déduits (report) ;
 * - pour chaque déclarant, 10 % de ses revenus d'activité de N − 1 (après abattement de
 *   10 %), au moins 10 % et au plus 80 % du PASS de N − 1.
 */
export function estimatePerCeiling(o: {
  previousCeiling: number | null;
  previousPer: number;
  incomes: number[];
  pass: number;
}) {
  const carry = o.previousCeiling === null ? 0 : Math.max(0, o.previousCeiling - o.previousPer);
  const fresh = o.incomes.reduce(
    (s, i) => s + Math.min(0.8 * o.pass, Math.max(0.1 * o.pass, 0.1 * i)),
    0,
  );
  return {
    carry: Math.round(carry),
    fresh: Math.round(fresh),
    total: Math.round(carry + fresh),
    /** Plafond de N − 1 inconnu : le report n'est pas compté. */
    carryKnown: o.previousCeiling !== null,
  };
}

/**
 * Projection d'une année pour un jeu de leviers : rémunération, IS, impôt sur le
 * revenu, ressources CAF et allocations de N + 2, revenu disponible du foyer et sommes
 * mises de côté (PER, trésorerie de l'EURL après IS).
 */
export function projectYear(p: ProjectionInput, l: Levers) {
  const eurl = p.selfEmployed === null;
  const tns = eurl && p.companyPerAllowed !== false;
  const ir = eurl && !!p.ir;
  // EURL à l'IR : bénéfice de l'entreprise, imposé comme celui d'une entreprise individuelle.
  const irProfit = ir && tns;
  const pay = remuneration(
    p.revenue,
    p.charges,
    p.socialRate,
    retainedAllowed(p) ? l.retainedProfit : 0,
    tns ? l.perCompany : 0,
    eurl ? (p.companyLifeInsurance ?? 0) : 0,
  );
  const corporate = eurl && !ir ? corporateTax(pay.retained) : 0;
  // SASU à l'IR : le bénéfice laissé est imposé chez toi (barème, sans abattement) avec les
  // prélèvements sociaux, payés par le foyer ; la société garde tout l'argent.
  const quotaShare = ir && !tns ? pay.retained : 0;
  const quotaLevies = quotaShare * (p.levyRate ?? capitalLevyRate(9999));
  // PER payé par l'EURL : déduit de la rémunération dans son plafond (154 bis) ; l'excédent
  // reste imposable et compte dans les ressources CAF.
  const companyCeiling = tns ? companyPerCeiling(pay.gross, p.pass ?? passOf(9999)) : null;
  const d = eurl && !ir ? (p.dividends ?? null) : null;
  const companyExcess = companyCeiling === null ? 0 : Math.max(0, pay.companyPer - companyCeiling);
  const own = eurl ? pay.net : p.selfEmployed!;
  const taxedOwn = own + companyExcess;
  // Versements personnels : déduits du revenu global, dans le plafond de l'avis.
  const personal = l.perSelf + l.perPartner;
  const per = pay.companyPer + personal;
  // Au-delà du plafond, les versements ne sont pas déductibles.
  const perDeduction = p.perCeiling === null ? personal : Math.min(personal, p.perCeiling);
  const incomes =
    eurl && !irProfit
      ? { incomes: [taxedOwn, p.partnerIncome], freeIncomes: [...(d ? [d.taxable] : []), quotaShare] }
      : { incomes: [p.partnerIncome], freeIncomes: [taxedOwn] };
  const base = { couple: p.couple, parts: p.parts, ...incomes, perDeduction, deductions: d?.deductible ?? 0 };
  const taxable = incomeTax(p.tax, base).taxable;
  const breaks = taxBreaks(l, taxable, p.children);
  const scale = incomeTax(p.tax, {
    ...base,
    reductions: breaks.reductions + l.otherReductions,
    credits: breaks.credits,
  });
  // Dividendes au prélèvement forfaitaire : 12,8 % en plus du barème.
  const tax = { ...scale, tax: scale.tax + Math.round(d?.flatTax ?? 0) };
  const resources =
    eurl && !irProfit
      ? cafResources([taxedOwn, p.partnerIncome], p.tax.allowance, [d?.cafResources ?? 0, quotaShare])
      : cafResources([p.partnerIncome], p.tax.allowance, [taxedOwn]);
  const allowances =
    p.caf === null
      ? null
      : p.caf.ceilings === null
        ? 0
        : 12 * cafMonthly(p.caf.full, resources, p.caf.ceilings).monthly;
  const spending = l.donations + l.donationsAid + l.homeHelp + l.childcare;
  const treasury = pay.retained - corporate;
  // Disponible : revenus + allocations perçues − impôt − versements PER − dépenses qui
  // ouvrent droit aux avantages.
  // Le PER payé par l'EURL ne passe pas par le foyer : seuls les versements personnels sortent.
  // L'assurance vie payée par l'EURL, imposable, va à l'assureur : épargne, pas disponible.
  const lifeInsurance = pay.companyLifeInsurance;
  // Dividendes : brut moins prélèvements sociaux ; leur impôt est dans tax.
  const dividends = d ? d.gross - d.socialLevies : 0;
  const available =
    own - lifeInsurance + (p.partnerNet ?? p.partnerIncome) + dividends + (p.received ?? 0) - tax.tax - quotaLevies - personal - spending;
  return {
    margin: pay.margin,
    retained: pay.retained,
    corporateTax: corporate,
    treasury,
    /** SASU à l'IR : prélèvements sociaux sur le bénéfice laissé, payés par le foyer. */
    quotaLevies,
    /** Trésorerie déjà imposée (société à l'IR) : la sortir ne coûte plus rien. */
    treasuryTaxed: ir,
    remuneration: own,
    contributions: pay.contributions,
    per,
    perDeduction,
    perOverCeiling:
      companyExcess + (p.perCeiling !== null && personal > p.perCeiling ? personal - p.perCeiling : 0),
    /** PER payé par l'EURL et son plafond (154 bis) ; plafond null hors EURL. */
    companyPer: pay.companyPer,
    companyPerCeiling: companyCeiling,
    /** Assurance vie payée par l'EURL : comprise dans remuneration, mise de côté. */
    companyLifeInsurance: lifeInsurance,
    /** Dividendes de l'année, nets de prélèvements sociaux (avant impôt) ; 0 sans dividendes. */
    dividends,
    taxable: tax.taxable,
    breaks,
    reductions: tax.reductions,
    credits: tax.credits,
    incomeTax: tax.tax,
    cafResources: resources,
    allowances,
    spending,
    available,
    monthly: available / 12,
    /** Disponible + mis de côté (PER, assurance vie, trésorerie) : ce que le foyer a gagné en tout. */
    wealth: available + per + lifeInsurance + treasury,
  };
}

/** Objectifs cochés sur la page Optimisation. */
export type Goals = {
  /** Compléter les versements PER jusqu'au plafond disponible. */
  per: boolean;
  /** Ramener les ressources CAF sous le premier plafond (bénéfice laissé dans l'EURL). */
  caf: boolean;
  /**
   * Mois d'intercontrat à couvrir, sur la base de ce qui manque chaque mois au revenu
   * nécessaire une fois le salaire du conjoint et les allocations comptés : par l'épargne
   * personnelle de l'année et par la trésorerie de l'EURL (valeur une fois reprise) ; 0 : aucun.
   */
  reserveMonths: number;
  /** Revenu net mensuel du foyer nécessaire pour vivre ; 0 : pas de contrainte. */
  needMonthly?: number;
  /**
   * Train de vie mensuel : la durée de la réserve se compte sur lui (moins conjoint et
   * allocations), pas sur l'épargne programmée, suspendue pendant l'intercontrat. Absent : le
   * nécessaire.
   */
  reserveLiving?: number;
  /**
   * Épargne de l'année sur le compte courant et les livrets, hors surplus : versements vers
   * les livrets moins dépenses hors train de vie (les soldes au 1er janvier ne comptent pas). Le
   * surplus de chaque stratégie (disponible − nécessaire) s'y ajoute. Absent : 0.
   */
  reserveBase?: number;
  /** Taux d'impôt sur le revenu quand la trésorerie sera reprise en rémunération (intercontrat). */
  payoutRate?: number;
  /** Taux d'impôt sur le revenu à la sortie du PER (retraite). */
  retirementRate?: number;
  /**
   * Coût du blocage du PER jusqu'à la retraite : part de sa valeur retirée pour le comparer
   * à une épargne disponible (assurance vie). 0 : bloqué ou non, c'est pareil.
   */
  lockRate?: number;
  /**
   * Marge de sécurité sous le premier plafond CAF, en euros de ressources : les décisions
   * (objectif CAF, meilleur dosage) visent le plafond moins cette marge, pour absorber une
   * erreur d'estimation (jours, cotisations, charges). 0 : viser le plafond exact.
   */
  cafMargin?: number;
};

/** Plafonds CAF abaissés de la marge de sécurité, pour décider ; les montants restent réels. */
function withCafMargin(p: ProjectionInput, margin: number): ProjectionInput {
  const c = p.caf?.ceilings;
  if (!c || margin <= 0) return p;
  return {
    ...p,
    caf: { ...p.caf!, ceilings: { tier1: c.tier1 - margin, tier2: c.tier2 - margin } },
  };
}

export type OptimizationStep =
  | { key: 'PER'; amount: number; company: number; personal: number }
  | { key: 'PER_NO_CEILING' }
  | { key: 'PER_FULL' }
  | { key: 'CAF'; retained: number }
  | { key: 'CAF_OK' }
  | { key: 'CAF_UNKNOWN' }
  | { key: 'CAF_IMPOSSIBLE' }
  | { key: 'RESERVE_NO_NEED' }
  | { key: 'RESERVE_IMPOSSIBLE'; target: number }
  | { key: 'NOT_EURL' }
  | { key: 'NEED'; monthly: number; retained: number; treasury: number }
  | { key: 'NEED_LIMITS'; retained: number; wanted: number }
  | { key: 'NEED_SHORT'; monthly: number; missing: number };

/** Plus petite valeur de [lo, hi] qui satisfait ok (croissante), à l'euro ; null si aucune. */
function smallest(lo: number, hi: number, ok: (v: number) => boolean) {
  if (!ok(hi)) return null;
  if (ok(lo)) return lo;
  for (let i = 0; i < 50 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi);
}

/**
 * Proposition pour les objectifs cochés, à partir des leviers du foyer :
 * - PER : versements complétés jusqu'au plafond disponible ;
 * - CAF : bénéfice laissé dans l'EURL juste nécessaire pour ramener les ressources sous
 *   le premier plafond ;
 * - intercontrat : bénéfice laissé pour garder, après IS, une trésorerie couvrant N mois
 *   de la rémunération actuelle, cotisations comprises.
 * Le bénéfice laissé retenu est le plus grand des deux. Les étapes expliquent chaque choix.
 */
export function optimize(p: ProjectionInput, current: Levers, goals: Goals) {
  const steps: OptimizationStep[] = [];
  const base = projectYear(p, current);
  // Leviers du bénéfice laissé (CAF, nécessaire) : société où le laisser économise quelque chose.
  const eurl = retainedAllowed(p);
  const maxRetained = Math.max(0, Math.floor(base.margin));
  const tier1 = p.caf?.ceilings?.tier1;
  const sizeCaf = goals.caf && eurl && tier1 !== undefined;

  // PER pro payé par l'EURL d'abord (il réduit aussi les ressources CAF), jusqu'au plafond
  // du 154 bis ; puis les PER personnels, jusqu'au plafond de l'avis.
  const fillPer = (retainedProfit: number) => {
    let next = { ...current, retainedProfit };
    let company = 0;
    let personal = 0;
    const ceiling = projectYear(p, next).companyPerCeiling;
    if (ceiling !== null) {
      company = Math.max(0, Math.floor(ceiling - current.perCompany));
      next = { ...next, perCompany: current.perCompany + company };
    }
    const paid = current.perSelf + current.perPartner;
    if (p.perCeiling !== null && paid < p.perCeiling) {
      personal = p.perCeiling - paid;
      next = { ...next, perSelf: current.perSelf + personal };
    }
    return { levers: next, company, personal, ceiling };
  };
  // Bénéfice laissé juste nécessaire pour rester sous le plafond CAF avec ces leviers : le PER
  // pro baisse les ressources CAF, il y a d'autant moins à laisser (et moins d'IS).
  const cafRetained = (l: Levers) =>
    smallest(0, maxRetained, (v) => projectYear(p, { ...l, retainedProfit: v }).cafResources <= tier1!);

  let levers = { ...current };
  let retained = current.retainedProfit;
  let cafResult: number | null | undefined;

  if (goals.per) {
    // Le plafond du PER pro suit la rémunération, qui baisse avec le bénéfice laissé : avec
    // l'objectif CAF, on cherche ensemble le PER et le bénéfice laissé (point fixe).
    let at = sizeCaf ? 0 : current.retainedProfit;
    let fill = fillPer(at);
    if (sizeCaf) {
      for (let i = 0; i < 8; i++) {
        cafResult = cafRetained(fill.levers);
        if (cafResult === null || cafResult === at) break;
        at = cafResult;
        fill = fillPer(at);
      }
    }
    levers = { ...fill.levers, retainedProfit: current.retainedProfit };
    const added = fill.company + fill.personal;
    if (added > 0) steps.push({ key: 'PER', amount: added, company: fill.company, personal: fill.personal });
    else if (p.perCeiling !== null || fill.ceiling !== null) steps.push({ key: 'PER_FULL' });
    if (p.perCeiling === null) steps.push({ key: 'PER_NO_CEILING' });
  }

  if (goals.caf && !eurl) steps.push({ key: 'NOT_EURL' });

  if (goals.caf && eurl) {
    if (tier1 === undefined) steps.push({ key: 'CAF_UNKNOWN' });
    else {
      const r = cafRetained(levers);
      if (r === null) steps.push({ key: 'CAF_IMPOSSIBLE' });
      else {
        retained = r;
        steps.push(r > 0 ? { key: 'CAF', retained: r } : { key: 'CAF_OK' });
      }
    }
  }

  levers = { ...levers, retainedProfit: retained };

  // Revenu nécessaire : verser juste ce qu'il faut, laisser le reste dans l'EURL (IS).
  const need = (goals.needMonthly ?? 0) * 12;
  if (need > 0 && eurl) {
    const availableAt = (r: number) => projectYear(p, { ...levers, retainedProfit: r }).available;
    // Plus grand bénéfice laissé qui garde le revenu nécessaire (le disponible baisse avec lui).
    const r = smallest(0, maxRetained, (v) => availableAt(maxRetained - v) >= need);
    if (r === null) {
      const missing = need - availableAt(0);
      levers = { ...levers, retainedProfit: 0 };
      steps.push({ key: 'NEED_SHORT', monthly: need / 12, missing: Math.round(missing / 12) });
      if (retained > 0) steps.push({ key: 'NEED_LIMITS', retained: 0, wanted: retained });
    } else {
      const kept = Math.floor(maxRetained - r);
      if (kept < retained) steps.push({ key: 'NEED_LIMITS', retained: kept, wanted: retained });
      levers = { ...levers, retainedProfit: kept };
      steps.push({
        key: 'NEED',
        monthly: need / 12,
        retained: kept,
        treasury: kept - corporateTax(kept),
      });
    }
  } else if (need > 0 && !eurl && !steps.some((x) => x.key === 'NOT_EURL'))
    steps.push({ key: 'NOT_EURL' });

  return { levers, steps, projection: projectYear(p, levers) };
}

// ------------------------------------------------------------ Comparaison

/**
 * Valeur finale d'une année, une fois tout sorti et dans la poche du foyer :
 * - disponible de l'année (le surplus, placé sur une assurance vie personnelle, compte
 *   pour sa valeur : rendement et fiscalité légère après 8 ans ignorés), et de même
 *   l'assurance vie payée par l'EURL ;
 * - allocations de N + 2 ;
 * - PER, imposé à la sortie au taux de la retraite ;
 * - trésorerie de l'EURL, reprise plus tard en rémunération : cotisations, puis impôt au
 *   taux de l'année de reprise (intercontrat, revenus bas, sous le plafond CAF).
 */
export function finalValue(
  r: ReturnType<typeof projectYear>,
  socialRate: number,
  rates: { payout: number; retirement: number; lock?: number },
) {
  // À l'IR, le bénéfice laissé a déjà payé son impôt : il sort sans autre coût.
  const treasury = r.treasuryTaxed ? r.treasury : (r.treasury / (1 + socialRate)) * (1 - rates.payout);
  const per = r.per * (1 - rates.retirement) * (1 - (rates.lock ?? 0));
  return {
    available: r.available,
    allowances: r.allowances ?? 0,
    per,
    treasury,
    total: r.available + r.companyLifeInsurance + (r.allowances ?? 0) + per + treasury,
  };
}

/**
 * Économie d'impôt des derniers euros versés sur le PER (au plus les 1 000 derniers) : le taux
 * baisse à mesure que le revenu imposable descend. null sans versement.
 */
export function perLast(p: ProjectionInput, l: Levers) {
  const per = l.perCompany + l.perSelf + l.perPartner;
  // PER pro possible : gérant d'EURL (154 bis).
  const eurl = p.selfEmployed === null && p.companyPerAllowed !== false;
  if (per <= 0) {
    // Sans versement : économie qu'auraient les premiers euros (1 000, ou le plafond), sur
    // le PER pro en EURL, sinon sur le PER personnel.
    const amount = eurl || p.perCeiling === null ? 1_000 : Math.min(1_000, p.perCeiling);
    const first = eurl ? { perCompany: amount } : { perSelf: amount };
    const saved =
      amount > 0 ? projectYear(p, l).incomeTax - projectYear(p, { ...l, ...first }).incomeTax : 0;
    return {
      perLastAmount: 0,
      perLastRate: null,
      perNextAmount: amount,
      perNextRate: amount > 0 ? saved / amount : null,
    };
  }
  // Les derniers versés : PER personnels (toi, puis conjoint), puis PER pro.
  const amount = Math.min(1_000, per);
  const fromSelf = Math.min(l.perSelf, amount);
  const fromPartner = Math.min(l.perPartner, amount - fromSelf);
  const lower = {
    ...l,
    perSelf: l.perSelf - fromSelf,
    perPartner: l.perPartner - fromPartner,
    perCompany: l.perCompany - (amount - fromSelf - fromPartner),
  };
  const saved = projectYear(p, lower).incomeTax - projectYear(p, l).incomeTax;
  return { perLastAmount: amount, perLastRate: saved / amount, perNextAmount: 0, perNextRate: null };
}

export type StrategyKey = 'ALL_PAID' | 'NEED' | 'CAF' | 'BEST';

/**
 * Compare des partages de la marge, PER selon l'objectif coché : tout verser, verser le
 * nécessaire (le reste dans l'EURL), rester sous le plafond CAF, et le meilleur dosage du
 * bénéfice laissé dans l'EURL (valeur finale maximale).
 *
 * Avec un revenu nécessaire, chaque stratégie se lit en revenu net mensuel (le nécessaire)
 * et épargne personnelle mensuelle (le surplus). La réserve d'intercontrat, en mois de
 * revenu nécessaire, est couverte par l'épargne de l'année et par la trésorerie de l'EURL
 * comptée pour sa valeur une fois reprise. Le meilleur dosage respecte le revenu
 * nécessaire et la réserve.
 */
export function compareStrategies(p: ProjectionInput, current: Levers, goals: Goals) {
  const rates = {
    payout: goals.payoutRate ?? 0.11,
    retirement: goals.retirementRate ?? 0.11,
    lock: goals.lockRate ?? 0.1,
  };
  const eurl = retainedAllowed(p);
  const needMonthly = goals.needMonthly ?? 0;
  const need = needMonthly * 12;
  // Pendant l'intercontrat, le salaire du conjoint et les allocations (ressources de N − 2)
  // continuent, et l'épargne programmée s'arrête : la réserve ne couvre que ce qui manque au
  // train de vie.
  const living = goals.reserveLiving ?? needMonthly;
  const gap = Math.max(0, living - (p.partnerNet ?? p.partnerIncome) / 12 - (p.received ?? 0) / 12);
  const target = need > 0 ? gap * goals.reserveMonths : 0;
  // Décisions prises avec la marge de sécurité CAF ; chiffres affichés avec les vrais plafonds.
  const safe = withCafMargin(p, goals.cafMargin ?? 0);
  const o = optimize(safe, current, { per: goals.per, caf: goals.caf, reserveMonths: 0, needMonthly });
  const notes: OptimizationStep[] = o.steps.filter(
    (x) => !['PER', 'CAF', 'NEED', 'NEED_LIMITS'].includes(x.key),
  );
  if (goals.reserveMonths > 0 && need <= 0) notes.push({ key: 'RESERVE_NO_NEED' });

  const withPer = goals.per
    ? optimize(p, current, { per: true, caf: false, reserveMonths: 0 }).levers
    : current;
  const perNow = withPer.perCompany + withPer.perSelf + withPer.perPartner;
  // Avec l'objectif PER et un plafond connu, le meilleur dosage choisit aussi le montant
  // versé (de 0 au plafond) ; sinon, les versements restent ceux du foyer.
  // PER payé par l'EURL : plafond du 154 bis, le plus haut quand toute la marge est versée.
  const companyCap = Math.floor(
    projectYear(p, { ...withPer, retainedProfit: 0 }).companyPerCeiling ?? 0,
  );
  const personalCap = p.perCeiling ?? current.perSelf + current.perPartner;
  const perRange = goals.per
    ? { min: 0, max: companyCap + personalCap }
    : { min: perNow, max: perNow };
  /**
   * Versements PER d'un total : le PER pro d'abord (plafond du 154 bis), puis ceux du
   * conjoint gardés, le reste à ton PER personnel.
   */
  const perOf = (total: number) => {
    const perCompany = Math.min(companyCap, total);
    const perPartner = Math.min(current.perPartner, total - perCompany);
    return { perCompany, perPartner, perSelf: total - perCompany - perPartner };
  };
  const at = (retainedProfit: number, perTotal = perNow, pp = p) =>
    evaluate({ ...withPer, ...(perTotal === perNow ? {} : perOf(perTotal)), retainedProfit }, pp);
  /** Une répartition jugée sur sa valeur finale, le nécessaire et la réserve. */
  function evaluate(levers: Levers, pp = p) {
    const projection = projectYear(pp, levers);
    const value = finalValue(projection, p.socialRate, rates);
    const enough = need <= 0 || projection.available >= need - 0.5;
    const savings = need > 0 ? Math.max(0, projection.available - need) : 0;
    // Épargne de l'année sur le compte courant et les livrets ; la trésorerie de l'EURL n'y
    // compte pas (à part).
    const reserve = (goals.reserveBase ?? 0) + (need > 0 ? projection.available - need : 0);
    return {
      levers,
      projection,
      value,
      /** Revenu net mensuel du foyer pour vivre (le nécessaire s'il est fixé et atteint). */
      income: need > 0 && enough ? needMonthly : projection.available / 12,
      /** Épargne personnelle mensuelle : le surplus au-delà du nécessaire. */
      savings: savings / 12,
      /** Réserve d'intercontrat : épargne de l'année sur le compte courant et les livrets. */
      reserve,
      /** Durée couverte : réserve ÷ ce qui manque chaque mois ; null sans nécessaire ou sans manque. */
      reserveMonths: needMonthly > 0 && gap > 0 ? Math.max(0, reserve) / gap : null,
      /** En complément, hors objectif : la trésorerie de l'EURL, une fois reprise, en mois. */
      treasuryMonths: needMonthly > 0 && gap > 0 ? value.treasury / gap : null,
      enough,
      reserveOk: target <= 0 || reserve >= target - 0.5,
    };
  }
  type Row = { key: StrategyKey } & ReturnType<typeof at>;
  const out: Row[] = [{ key: 'ALL_PAID', ...at(0) }];
  if (eurl) {
    const only = (g: Partial<Goals>) =>
      optimize(safe, withPer, { per: false, caf: false, reserveMonths: 0, ...g }).levers
        .retainedProfit;
    if (need > 0) out.push({ key: 'NEED', ...at(only({ needMonthly })) });
    if (goals.caf) out.push({ key: 'CAF', ...at(only({ caf: true })) });

    // Meilleur dosage du bénéfice laissé et des versements PER, parmi les partages qui
    // respectent le nécessaire et la réserve : balayage grossier, deux affinages, et points
    // exacts des autres stratégies.
    const margin = Math.max(0, Math.floor(projectYear(p, withPer).margin));
    let best: { r: number; t: number } | null = null;
    let bestValue = -Infinity;
    /** Points de [lo, hi] (bornés à [min, max]) par pas de step, bornes comprises. */
    const points = (lo: number, hi: number, step: number, min: number, max: number) => {
      const a = Math.max(min, Math.ceil(lo));
      const b = Math.min(max, Math.floor(hi));
      const out: number[] = [];
      for (let v = a; v < b; v += step) out.push(v);
      if (b >= a) out.push(b);
      return out;
    };
    const scan = (r: [number, number], t: [number, number], rs: number, ts: number) => {
      for (const ri of points(r[0], r[1], rs, 0, margin))
        for (const ti of points(t[0], t[1], ts, perRange.min, perRange.max)) {
          const x = at(ri, ti, safe);
          if (!x.enough || !x.reserveOk) continue;
          if (x.value.total > bestValue + 0.5) {
            bestValue = x.value.total;
            best = { r: ri, t: ti };
          }
        }
    };
    let rs = Math.max(250, Math.ceil(margin / 80));
    let ts = Math.max(250, Math.ceil((perRange.max - perRange.min) / 40));
    scan([0, margin], [perRange.min, perRange.max], rs, ts);
    for (const div of [20, 25]) {
      const b = best as { r: number; t: number } | null;
      if (b === null) break;
      const [r2, t2] = [Math.max(1, Math.ceil(rs / div)), Math.max(1, Math.ceil(ts / div))];
      scan([b.r - rs, b.r + rs], [b.t - ts, b.t + ts], r2, t2);
      [rs, ts] = [r2, t2];
    }
    for (const x of out) {
      const t = x.levers.perCompany + x.levers.perSelf + x.levers.perPartner;
      scan([x.levers.retainedProfit, x.levers.retainedProfit], [t, t], 1, 1);
    }
    const found = best as { r: number; t: number } | null;
    if (found !== null) out.push({ key: 'BEST', ...at(found.r, found.t) });
    // Revenu nécessaire hors d'atteinte : la réserve ne se pose pas, NEED_SHORT l'explique.
    else if (target > 0 && !notes.some((x) => x.key === 'NEED_SHORT'))
      notes.push({ key: 'RESERVE_IMPOSSIBLE', target });
  }
  const feasible = out.filter((x) => x.enough && x.reserveOk);
  const top = feasible.length
    ? feasible.reduce((a, b) => (b.value.total > a.value.total + 0.5 ? b : a)).key
    : null;
  return {
    rates,
    needMonthly,
    /** Ce qui manque chaque mois pendant l'intercontrat (train de vie − conjoint − allocations). */
    reserveGap: gap,
    reserveLiving: living,
    reserveBase: goals.reserveBase ?? 0,
    reserveTarget: target,
    notes,
    strategies: out.map((x) => ({
      ...x,
      /** Impôt sur le revenu économisé par les versements PER. */
      perSaving:
        projectYear(p, { ...x.levers, perCompany: 0, perSelf: 0, perPartner: 0 }).incomeTax -
        x.projection.incomeTax,
      ...perLast(p, x.levers),
    })),
    best: top,
    /** Le plan du foyer (leviers saisis), jugé comme les stratégies : sert à voir s'il est dépassé. */
    planned: evaluate(current),
  };
}
