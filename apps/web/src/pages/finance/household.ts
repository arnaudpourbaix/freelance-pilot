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
  /** Épargne programmée : assurances vie… (saisie par mois), PER perso, et livrets (mois par mois). */
  lifeInsurance: number
  per: number
  /** Versements vers les livrets, de janvier à décembre. */
  savings: number[]
  /** Épargne programmée de chaque mois (index 0 : janvier) : assurances vie + PER perso + livrets. */
  scheduled: number[]
}

/**
 * Revenus du foyer hors rémunération, et épargne programmée, lissés par mois. Null tant
 * que le foyer ou l'impôt de l'année manquent. Utilisé par la Trésorerie et le Budget.
 */
export function householdMonthly(s: FinanceSummary): HouseholdMonthly | null {
  const h = s.household
  if (!h || !s.tax) return null
  const partner = monthly(s.partnerIncome)
  const allowances = monthly(s.allowances.available ? s.allowances.annual : 0)
  const tax = monthly(s.tax.amount - (s.dividends?.withheld ?? 0))
  const lifeInsurance = Math.round(h.scheduledSavings ?? 0)
  const per = monthly(h.perSelf + h.perPartner)
  const savings = h.savingsTransfers ?? Array<number>(12).fill(0)
  return {
    partner,
    allowances,
    tax,
    others: partner + allowances - tax,
    lifeInsurance,
    per,
    savings,
    scheduled: savings.map((x) => lifeInsurance + per + x),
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

/** Épargne programmée de l'année, et sa part vers les livrets. */
export const scheduledYear = (hm: HouseholdMonthly) => hm.scheduled.reduce((t, x) => t + x, 0)
export const savingsYear = (hm: HouseholdMonthly) => hm.savings.reduce((t, x) => t + x, 0)
