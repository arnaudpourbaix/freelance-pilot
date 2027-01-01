import { cents } from './budget.js';

/**
 * Épargne du foyer versée depuis le compte commun. Une opération classée dans l'une de ces
 * catégories n'est pas une dépense : elle va sur le compte d'épargne correspondant.
 */
export const SAVINGS_CATEGORIES = {
  savings: 'Épargne (livrets)',
  lifeInsurance: 'Épargne (assurance vie)',
  per: 'Épargne (PER)',
} as const;
export type SavingsAccount = keyof typeof SAVINGS_CATEGORIES;

export const SAVINGS_ACCOUNTS = Object.keys(SAVINGS_CATEGORIES) as SavingsAccount[];
export const SAVINGS_NAMES: string[] = Object.values(SAVINGS_CATEGORIES);
/** Regroupement d'affichage des trois épargnes : ce n'est pas une catégorie, le nom est réservé. */
export const SAVINGS_GROUP = 'Épargne';

/** Versements de chaque compte, de janvier à décembre (négatif : retrait vers le compte courant). */
export type SavingsFlows = Record<SavingsAccount, number[]>;

const signedCents = (x: number) => (x < 0 ? -cents(-x) : cents(x));

/**
 * Épargne de chaque mois : le réel des relevés pour les mois qu'ils couvrent, le prévu ailleurs.
 * Premier et dernier mois des relevés, incomplets : le plus grand du réel et du prévu, sauf
 * retrait. Un compte sans opération classée dans l'année garde le prévu partout.
 */
export function savingsFlows(
  planned: SavingsFlows,
  transactions: { date: string; amount: number; category: string | null }[],
  year: number,
  firstDay: string | null,
  lastDay: string | null,
): { flows: SavingsFlows; actual: SavingsAccount[] } {
  const index = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
  const flows = {} as SavingsFlows;
  const actual: SavingsAccount[] = [];
  for (const account of SAVINGS_ACCOUNTS) {
    const ops = transactions.filter(
      (t) => t.category === SAVINGS_CATEGORIES[account] && Number(t.date.slice(0, 4)) === year,
    );
    if (!ops.length || !firstDay || !lastDay) {
      flows[account] = planned[account];
      continue;
    }
    actual.push(account);
    const paid = Array<number>(12).fill(0);
    for (const t of ops) paid[Number(t.date.slice(5, 7)) - 1] -= t.amount;
    const [first, last] = [index(firstDay), index(lastDay)];
    flows[account] = planned[account].map((p, i) => {
      const m = year * 12 + i;
      const a = signedCents(paid[i]);
      if (m < first || m > last) return p;
      return (m === first || m === last) && a >= 0 ? Math.max(a, p) : a;
    });
  }
  return { flows, actual };
}
