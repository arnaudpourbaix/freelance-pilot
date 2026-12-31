import {
  MONTHS,
  useCashFlow,
  useFinanceSummary,
  useSavings,
  type CashFlow,
  type FinanceSummary,
  type Savings,
} from '../../finance.ts'
import { useExpenses, type Expense } from './expenses.ts'
import { householdMonth, householdMonthly } from './household.ts'

export const ACCOUNTS = ['checking', 'savings', 'lifeInsurance', 'per'] as const
export type Account = (typeof ACCOUNTS)[number]

export const ACCOUNT_LABEL: Record<Account, string> = {
  checking: 'Compte courant',
  savings: 'Livrets',
  lifeInsurance: 'Assurances vie',
  per: 'PER',
}

/** Ce qui entre sur chaque compte, mois par mois ; null : inconnu (dépenses du foyer). */
export type Flows = Record<Account, (number | null)[]>

const add = (xs: number[]) => xs.reduce((t, x) => t + x, 0)

/**
 * Mouvements des comptes du foyer sur l'année : le reste du mois s'accumule sur le compte
 * courant ; livrets, assurances vie et PER reçoivent l'épargne programmée, et ce que l'EURL y
 * verse. Sans intérêts. Null sans foyer ni impôt.
 */
export function flowsOf(
  s: FinanceSummary,
  c: Extract<CashFlow, { available: true }> | null,
  expenses: (Expense | null)[],
): Flows | null {
  const hm = householdMonthly(s)
  if (!hm) return null
  const months = MONTHS.map((_, i) => i)
  const rest = months.map((i) => householdMonth(c, hm, expenses[i], i + 1).rest)
  return {
    checking: rest,
    savings: hm.savings,
    lifeInsurance: months.map((i) => hm.lifeInsurance[i] + (c ? c.months[i].companyLifeInsurance : s.companyLifeInsurance / 12)),
    per: months.map((i) => hm.per[i] + (c ? c.months[i].companyPer : s.companyPer / 12)),
  }
}

/** Total de l'année d'un compte ; null si un mois est inconnu. */
export const yearFlow = (f: (number | null)[]) => (f.every((x) => x !== null) ? add(f as number[]) : null)

export type Opening = { amount: number | null; source: 'entered' | 'previous' | null }

/**
 * Solde au 1er janvier : celui saisi, sinon le 31 décembre projeté de l'année précédente
 * (son solde saisi et ses mouvements), sinon inconnu.
 */
export function openingOf(account: Account, current: Savings, previous: Savings, previousFlows: Flows | null): Opening {
  const entered = current[account]
  if (entered !== null) return { amount: entered, source: 'entered' }
  const before = previous[account]
  const moved = previousFlows ? yearFlow(previousFlows[account]) : null
  if (before !== null && moved !== null) return { amount: Math.round(before + moved), source: 'previous' }
  return { amount: null, source: null }
}

/** Solde de chaque fin de mois ; null dès qu'un solde ou un mouvement manque. */
export function balances(opening: number | null, flow: (number | null)[]) {
  let b = opening
  return flow.map((x) => (b = b === null || x === null ? null : b + x))
}

/**
 * Soldes saisis de l'année et de la précédente, et les mouvements de la précédente : de quoi
 * reprendre son 31 décembre projeté pour un solde non saisi.
 */
export function useSavingsWithPrevious(year: number) {
  const savings = useSavings(year)
  const prevSummary = useFinanceSummary(year - 1)
  const prevCash = useCashFlow(year - 1)
  const prevExpenses = useExpenses(year - 1).expenses
  const prevC = prevCash.data?.available ? prevCash.data : null
  const prevFlows = prevSummary.data ? flowsOf(prevSummary.data, prevC, prevExpenses) : null
  return { savings, prevFlows }
}

/** Soldes au 1er janvier de chaque compte. */
export const openingsOf = (current: Savings, previous: Savings, prevFlows: Flows | null) =>
  Object.fromEntries(ACCOUNTS.map((a) => [a, openingOf(a, current, previous, prevFlows)])) as Record<Account, Opening>

/**
 * Compte courant en fin de chaque mois de l'année : son solde au 1er janvier et le reste de
 * chaque mois. Null sans trésorerie calculable (rémunération inconnue), foyer ou solde.
 */
export function useCheckingBalances(year: number) {
  const summary = useFinanceSummary(year)
  const cash = useCashFlow(year)
  const { expenses } = useExpenses(year)
  const { savings, prevFlows } = useSavingsWithPrevious(year)
  const c = cash.data?.available ? cash.data : null
  if (!summary.data || !c || !savings.data) return null
  const flows = flowsOf(summary.data, c, expenses)
  if (!flows) return null
  const opening = openingOf('checking', savings.data.current, savings.data.previous, prevFlows)
  return opening.amount === null ? null : balances(opening.amount, flows.checking)
}

export type Overdraft = { year: number; month: number; amount: number }

/** Fins de mois à découvert de l'année, à partir du mois donné. */
export const overdraftsOf = (year: number, months: (number | null)[] | null, from = 1): Overdraft[] =>
  (months ?? []).flatMap((b, i) => (b !== null && b < -0.5 && i + 1 >= from ? [{ year, month: i + 1, amount: b }] : []))

/** Ce qu'un solde vide reprendrait : le 31 décembre projeté de l'année précédente. */
export const suggestedOf = (current: Savings, previous: Savings, prevFlows: Flows | null) =>
  Object.fromEntries(
    ACCOUNTS.map((a) => [a, openingOf(a, { ...current, [a]: null }, previous, prevFlows).amount]),
  ) as Record<Account, number | null>
