/**
 * Budget du foyer : règles de calcul, sans accès à la base.
 *
 * Une ligne est « au mois » (un montant par mois) ou « à la semaine » (un montant par
 * semaine, selon le mois). Une semaine appartient au mois de son lundi : un mois en
 * compte 4 ou 5, et rien ne se perd ni ne compte deux fois sur l'année.
 *
 * Réel non saisi et réel à 0 sont distincts : sans saisie, on estime avec le prévu ;
 * 0 veut dire « rien dépensé ».
 */

export const RHYTHMS = ['MONTH', 'WEEK'] as const;
export type Rhythm = (typeof RHYTHMS)[number];

/** Montant au centime, jamais négatif. */
export const cents = (x: number) => Math.max(0, Math.round(x * 100) / 100);

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Lundis d'un mois (1 à 12), au format AAAA-MM-JJ. */
export function mondaysOf(year: number, month: number): string[] {
  const dow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const first = 1 + ((8 - dow) % 7);
  const out: string[] = [];
  for (let d = first; d <= daysIn(year, month); d += 7) out.push(dayOf(year, month, d));
  return out;
}

/** Date d'un réel : le 1er du mois (ligne au mois) ou chaque lundi (ligne à la semaine). */
export function actualDates(rhythm: Rhythm, year: number, month: number): string[] {
  return rhythm === 'WEEK' ? mondaysOf(year, month) : [dayOf(year, month, 1)];
}

/**
 * Erreur d'une date de réel pour une ligne, sinon null : un 1er du mois (au mois) ou un
 * lundi (à la semaine), dans l'année de la ligne.
 */
export function actualDateError(rhythm: Rhythm, year: number, date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return 'La date doit être au format AAAA-MM-JJ';
  const [y, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y !== year) return `La date doit être en ${year}, l’année de la dépense`;
  if (month < 1 || month > 12 || day < 1 || day > daysIn(y, month)) return 'Date invalide';
  if (!actualDates(rhythm, year, month).includes(date))
    return rhythm === 'WEEK'
      ? 'Une dépense à la semaine se saisit au lundi de la semaine'
      : 'Une dépense au mois se saisit au 1er du mois';
  return null;
}

export type LineInput = {
  rhythm: Rhythm;
  /** 12 montants prévus, de janvier à décembre ; par semaine si « WEEK ». */
  amounts: number[];
};
/** Réels saisis d'une ligne, par date (AAAA-MM-JJ). */
export type Actuals = ReadonlyMap<string, number>;

/** Prévu du mois (1 à 12) : le montant, ou le montant par semaine × nombre de lundis. */
export function plannedOf(line: LineInput, year: number, month: number): number {
  const a = cents(line.amounts[month - 1] ?? 0);
  return line.rhythm === 'WEEK' ? cents(a * mondaysOf(year, month).length) : a;
}

export type Period = {
  /** 1er du mois ou lundi de la semaine. */
  date: string;
  planned: number;
  /** null : non saisi. */
  actual: number | null;
};

export type LineMonth = {
  month: number;
  planned: number;
  /** Somme des réels saisis ; null : rien de saisi ce mois-là. */
  actual: number | null;
  /** Réel là où il est saisi, prévu ailleurs (semaine par semaine). */
  estimated: number;
  /** Une période par réel possible : le mois, ou chacune de ses semaines. */
  periods: Period[];
};

/** Prévu, réel et estimé d'une ligne pour un mois. */
export function lineMonth(line: LineInput, actuals: Actuals, year: number, month: number): LineMonth {
  const each = cents(line.amounts[month - 1] ?? 0);
  const periods = actualDates(line.rhythm, year, month).map((date) => {
    const a = actuals.get(date);
    return { date, planned: each, actual: a === undefined ? null : cents(a) };
  });
  const entered = periods.filter((p) => p.actual !== null);
  return {
    month,
    planned: plannedOf(line, year, month),
    actual: entered.length ? cents(entered.reduce((s, p) => s + p.actual!, 0)) : null,
    estimated: cents(periods.reduce((s, p) => s + (p.actual ?? p.planned), 0)),
    periods,
  };
}

/** Les 12 mois d'une ligne. */
export function lineYear(line: LineInput, actuals: Actuals, year: number): LineMonth[] {
  return Array.from({ length: 12 }, (_, i) => lineMonth(line, actuals, year, i + 1));
}

export type MonthTotal = { month: number; planned: number; actual: number; estimated: number };

/** Totaux de toutes les lignes, mois par mois ; actual : somme des réels saisis. */
export function monthTotals(lines: LineMonth[][]): MonthTotal[] {
  return Array.from({ length: 12 }, (_, i) => {
    const ms = lines.map((l) => l[i]);
    const sum = (f: (m: LineMonth) => number) => cents(ms.reduce((s, m) => s + f(m), 0));
    return {
      month: i + 1,
      planned: sum((m) => m.planned),
      actual: sum((m) => m.actual ?? 0),
      estimated: sum((m) => m.estimated),
    };
  });
}

/** Clé de doublon pour la reprise d'une année : même libellé et même catégorie. */
export const sameLine = (a: { label: string; category: string }) =>
  `${a.label.trim().toLowerCase()}\u0000${a.category.trim().toLowerCase()}`;
