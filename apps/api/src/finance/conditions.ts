import { normalize } from './bank.js';

/** Jours d'une règle : du lundi au vendredi, ou samedi et dimanche. */
export const RULE_DAYS = ['WEEKDAY', 'WEEKEND'] as const;
export type RuleDays = (typeof RULE_DAYS)[number];

export type Condition = {
  /** Début d'un mot du commerce : « BOULANG » vaut pour « LA BOULANGERIE ». */
  text: string;
  /** À partir de ce montant (compris) ; null : pas de minimum. */
  minAmount: number | null;
  /** Moins que ce montant (non compris) ; null : pas de maximum. */
  maxAmount: number | null;
  days: string | null;
  category: string;
};

type Operation = { merchant: string; amount: number; date: Date };

/** Une dépense remplit-elle toutes les conditions ? Une rentrée ou un remboursement, jamais. */
export function matches(c: Condition, o: Operation): boolean {
  if (o.amount >= 0) return false;
  const spent = Math.round(-o.amount * 100) / 100;
  if (c.minAmount !== null && spent < c.minAmount) return false;
  if (c.maxAmount !== null && spent >= c.maxAmount) return false;
  if (c.days !== null) {
    const weekend = [0, 6].includes(o.date.getUTCDay());
    if (weekend !== (c.days === 'WEEKEND')) return false;
  }
  return ` ${normalize(o.merchant)}`.includes(` ${normalize(c.text)}`);
}

/** Première règle remplie, dans l'ordre de la liste. */
export const conditionFor = <C extends Condition>(rules: C[], o: Operation): C | null =>
  rules.find((c) => matches(c, o)) ?? null;
