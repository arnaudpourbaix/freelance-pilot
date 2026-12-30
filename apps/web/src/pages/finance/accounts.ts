import { MONTHS, type CashFlow, type FinanceSummary, type Savings } from '../../finance.ts'
import type { Expense } from './expenses.ts'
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
 * courant, d'où partent les virements vers les livrets ; assurances vie et PER reçoivent
 * l'épargne programmée et ce que l'EURL y verse. Sans intérêts. Null sans foyer ni impôt.
 */
export function flowsOf(
  s: FinanceSummary,
  c: Extract<CashFlow, { available: true }> | null,
  expenses: (Expense | null)[],
  transfers: number[],
): Flows | null {
  const hm = householdMonthly(s)
  if (!hm) return null
  const months = MONTHS.map((_, i) => i)
  const rest = months.map((i) => householdMonth(c, hm, expenses[i], i + 1).rest)
  return {
    checking: months.map((i) => (rest[i] === null ? null : rest[i]! - transfers[i])),
    savings: months.map((i) => transfers[i]),
    lifeInsurance: months.map((i) => hm.lifeInsurance + (c ? c.months[i].companyLifeInsurance : s.companyLifeInsurance / 12)),
    per: months.map((i) => hm.per + (c ? c.months[i].companyPer : s.companyPer / 12)),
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
