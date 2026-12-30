import { MONTHS, euros, useBudget, type Budget } from '../../finance.ts'
import { useActing } from '../../sharing.ts'
import { useGoals } from './goals.ts'

export type Expense = {
  amount: number
  /** Part des catégories exceptionnelles (vacances, gros achats), payée par l'épargne. */
  exceptional: number
  /** D'où vient le montant : relevés, budget prévu, ou revenu nécessaire d'Optimisation. */
  source: 'actual' | 'current' | 'planned' | 'need'
  planned?: number
  actual?: number
}

/**
 * Dépenses du foyer d'un mois : l'estimé du Budget s'il est tenu (réel des relevés, prévu
 * ensuite), sinon le revenu nécessaire pour vivre ; null sans l'un ni l'autre.
 */
export function expenseOf(budget: Budget | null, need: number, year: number, month: number): Expense | null {
  const t = budget?.totals[month - 1]
  const kept = budget && (budget.lines.length > 0 || budget.lastDay !== null)
  if (!t || !kept) return need > 0 ? { amount: need, exceptional: 0, source: 'need' } : null
  const last = budget.lastDay ? Number(budget.lastDay.slice(0, 4)) * 12 + Number(budget.lastDay.slice(5, 7)) : null
  const at = year * 12 + month
  const source = last === null || at > last ? 'planned' : at < last ? 'actual' : 'current'
  return {
    amount: t.estimated,
    exceptional: budget.exceptionalTotals[month - 1]?.estimated ?? 0,
    source,
    planned: t.planned,
    actual: t.actual,
  }
}

export const EXPENSE_HINT: Record<Expense['source'], (e: Expense) => string> = {
  actual: () => 'Réel, d’après les relevés du compte du foyer',
  current: (e) =>
    `Mois en cours dans les relevés : le plus grand du réel (${euros(e.actual ?? 0)}) et du prévu (${euros(e.planned ?? 0)})`,
  planned: () => 'Prévu au budget',
  need: () => 'Revenu nécessaire pour vivre, fixé dans Optimisation (pas de budget tenu)',
}

/**
 * Dépenses du foyer des 12 mois, partagées par la Synthèse mensuelle et la Trésorerie. Une
 * personne invitée sans accès au Budget les voit d'après le revenu nécessaire pour vivre.
 */
export function useExpenses(year: number) {
  const acting = useActing()
  const budgetShown = !acting || !!acting.access.budget || !!acting.access.operations
  const budget = useBudget(year, budgetShown)
  const [goals] = useGoals()
  const b = budgetShown && budget.data ? budget.data : null
  return {
    expenses: MONTHS.map((_, i) => expenseOf(b, goals.need, year, i + 1)),
    need: goals.need,
    budgetShown,
    /** Catégories exceptionnelles du budget. */
    exceptionalCategories: b?.exceptional ?? [],
    /** Budget tenu : ses dépenses remplacent le revenu nécessaire. */
    kept: !!b && (b.lines.length > 0 || b.lastDay !== null),
    pending: budgetShown && budget.isPending,
  }
}
