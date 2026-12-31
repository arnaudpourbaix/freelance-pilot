import type { CashFlow, FinanceSummary } from '../../finance.ts'
import type { Expense } from './expenses.ts'

/** Montant annuel ramené au mois, à l'euro. */
const monthly = (x: number) => Math.round(x / 12)

export type HouseholdMonthly = {
  /** Salaire net imposable du conjoint, par mois. */
  partner: number
  /** Allocations familiales, par mois (0 si non calculables). */
  allowances: number
  /**
   * Impôt sur le revenu de l'année (prélèvement à la source), par mois, hors acompte retenu sur
   * les dividendes (déjà déduit du dividende versé).
   */
  tax: number
  /** Autres revenus du foyer, impôt déduit : conjoint + allocations − impôt. */
  others: number
  /**
   * Épargne de chaque mois (index 0 : janvier), par compte : réel des opérations classées en
   * épargne, sinon versements programmés saisis avec le foyer. Négatif : retrait.
   */
  lifeInsurance: number[]
  per: number[]
  savings: number[]
  /** Total de chaque mois. */
  scheduled: number[]
}

/**
 * Revenus du foyer hors rémunération, et épargne programmée, lissés par mois. Null tant
 * que le foyer ou l'impôt de l'année manquent. Utilisé par la Trésorerie et le Budget.
 */
export function householdMonthly(s: FinanceSummary): HouseholdMonthly | null {
  const h = s.household
  if (!h || !s.tax) return null
  const partner = monthly(s.partnerNet)
  const allowances = monthly(s.allowances.available ? s.allowances.annual : 0)
  const tax = monthly(s.tax.amount - (s.dividends?.withheld ?? 0))
  const { lifeInsurance, per, savings } = s.saved
  return {
    partner,
    allowances,
    tax,
    others: partner + allowances - tax,
    lifeInsurance,
    per,
    savings,
    scheduled: savings.map((x, i) => lifeInsurance[i] + per[i] + x),
  }
}

/**
 * Rentrées du foyer d'un mois, et ce qui reste sur le compte courant une fois l'épargne programmée
 * (livrets compris) et
 * les dépenses payées (null sans dépenses connues).
 */
export function householdMonth(
  c: Extract<CashFlow, { available: true }> | null,
  hm: HouseholdMonthly,
  expense: Expense | null,
  month: number,
) {
  const m = c?.months[month - 1]
  const pay = m ? Math.round(m.pay) : 0
  const dividends = m ? Math.round(m.dividendsReceived) : 0
  // Arrondi comme le Budget : rémunération et dividendes ensemble.
  const income = (m ? Math.round(m.pay + m.dividendsReceived) : 0) + hm.others
  const rest = expense ? income - hm.scheduled[month - 1] - expense.amount : null
  return { pay, dividends, income, rest }
}

/** Total de l'année de versements mensuels. */
export const yearOf = (months: number[]) => months.reduce((t, x) => t + x, 0)
