import type { NotificationType } from '../generated/prisma/enums.js';
import type { CategoryYear } from './budget.js';

export type FinanceAlert = {
  type: NotificationType;
  message: string;
  dedupeKey: string;
};

export const MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

/** Montant avec ses centimes s'il y en a. */
export const euros = (n: number) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} €`;

/** Dépassement à partir duquel une catégorie est signalée (€). */
export const OVERRUN_MIN = 1;
/** Jours sans import au-delà desquels un relevé est réclamé. */
export const IMPORT_DAYS = 30;

/** Jours pendant lesquels la hausse d'un paiement récurrent est signalée. */
export const INCREASE_DAYS = 60;

/**
 * Catégories au-dessus de leur budget d'un mois (1 à 12), le plus gros dépassement d'abord. Sans
 * montant prévu ce mois-là, une catégorie n'a pas de budget à dépasser.
 */
export function overruns(categories: CategoryYear[], month: number) {
  return categories
    .map(({ category, months }) => {
      const { planned, actual } = months[month - 1];
      return { category, planned, actual, over: Math.round((actual - planned) * 100) / 100 };
    })
    .filter((c) => c.planned > 0 && c.over >= OVERRUN_MIN)
    .sort((a, b) => b.over - a.over);
}

/** Un relevé est-il à importer ? Seulement pour un compte déjà importé (dernier import connu). */
export const importDue = (last: Date | null, day: Date) =>
  last !== null && day.getTime() - last.getTime() > IMPORT_DAYS * 86_400_000;
