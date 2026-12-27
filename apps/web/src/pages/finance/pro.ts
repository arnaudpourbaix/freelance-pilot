import { TO_CLASSIFY } from './categories.ts'
import {
  useCashFlow,
  useFinanceParameters,
  type Account,
  type BankTransaction,
  type MerchantGroup,
  type CashFlow,
  type Charge,
  type ParameterInfo,
} from '../../finance.ts'

/** Postes calculés par la trésorerie (mêmes libellés que l'API) ; les charges gardent le leur. */
export const PRO_TARGETS = {
  RECEIPTS: 'Encaissements clients',
  PAY: 'Rémunération',
  COMPANY_PER: 'PER pro',
  LIFE_INSURANCE: 'Assurance vie (EURL)',
  CONTRIBUTIONS: 'Cotisations URSSAF',
  CORPORATE_TAX: 'Impôt sur les sociétés',
  VAT: 'TVA',
  INTERNAL: 'Mouvement interne',
} as const

/** Opération pro qui ne correspond encore à aucun poste prévu. */
export const NO_MATCH = 'Sans correspondance'

/** Opération pas encore classée : « À classer » au compte du foyer, sans poste au compte pro. */
export const unclassified = (account: Account) => (account === 'PRO' ? NO_MATCH : TO_CLASSIFY)

/** Opération ou fournisseur sans correspondance, à ajouter aux charges prévues. */
export type ChargeSource = {
  merchant: string
  /** Opération seule ; absente : toutes les opérations sans correspondance du fournisseur. */
  txId?: number
  /** Année et mois de l'opération (la plus récente pour un fournisseur). */
  year: number
  month: number
  /** Montant payé, positif. */
  amount: number
}

/** Opération ou fournisseur à ajouter aux charges : montant payé (moyen), mois de la plus récente. */
export function chargeSource(target: { tx: BankTransaction } | { group: MerchantGroup }): ChargeSource {
  const t = 'tx' in target ? target.tx : target.group.transactions[0]
  const amount = 'tx' in target ? -target.tx.amount : -target.group.total / Math.max(1, target.group.count)
  return {
    merchant: 'tx' in target ? target.tx.merchant : target.group.merchant,
    txId: 'tx' in target ? target.tx.id : undefined,
    year: Number(t.date.slice(0, 4)),
    month: Number(t.date.slice(5, 7)),
    amount: Math.max(0, Math.round(amount * 100) / 100),
  }
}

/** Les factures sont prévues hors taxes, encaissées TTC : TVA au taux normal. */
export const VAT_RATE = 0.2

/** Postes sans montant prévu par l'appli : vérifiés au réel seulement. */
const UNPLANNED: string[] = [PRO_TARGETS.VAT, PRO_TARGETS.INTERNAL]

/** Charges de l'année saisies (page Charges et cotisations). */
export function useProCharges(year: number): Charge[] {
  const { data } = useFinanceParameters()
  const info = data?.parameters.find((p) => p.key === 'CHARGES') as ParameterInfo<'CHARGES'> | undefined
  return info?.years.find((y) => y.year === year)?.value.items ?? []
}

/** Postes triés par ordre alphabétique (accents et casse ignorés), sans doublon. */
export const sortTargets = (targets: string[]) =>
  [...new Set(targets)].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))

/** Postes auxquels rattacher une opération pro : postes calculés et charges de l'année, triés. */
export function useProTargets(year: number) {
  const charges = useProCharges(year)
  const fixed = Object.values(PRO_TARGETS) as string[]
  return sortTargets([...fixed, ...charges.map((c) => c.label)])
}

/**
 * Montants d'une charge mois par mois, comme la trésorerie : douze montants, un mois, ou par
 * parts égales sur les mois où le compte est ouvert (avant l'ouverture : payé à l'ouverture).
 */
export function chargeMonths(c: Charge, startMonth: number | null): number[] {
  const start = Math.min(12, Math.max(1, startMonth ?? 1))
  const out = Array(12).fill(0) as number[]
  if (c.months) c.months.forEach((a, i) => (out[Math.max(i + 1, start) - 1] += a))
  else if (c.month) out[Math.max(c.month, start) - 1] += c.amount
  else for (let m = start; m <= 12; m++) out[m - 1] += c.amount / (13 - start)
  return out
}

/** Prévu de chaque poste, mois par mois (sorties en positif) ; null : poste sans prévu. */
export function plannedByTarget(cash: Extract<CashFlow, { available: true }>): Map<string, number[] | null> {
  const m = cash.months
  const planned = new Map<string, number[] | null>([
    [PRO_TARGETS.RECEIPTS, m.map((x) => x.receipts * (1 + VAT_RATE))],
    [PRO_TARGETS.PAY, m.map((x) => x.pay)],
    [PRO_TARGETS.COMPANY_PER, m.map((x) => x.companyPer)],
    [PRO_TARGETS.LIFE_INSURANCE, m.map((x) => x.companyLifeInsurance)],
    [PRO_TARGETS.CONTRIBUTIONS, m.map((x) => x.contributions)],
    [PRO_TARGETS.CORPORATE_TAX, m.map((x) => x.corporateTax)],
  ])
  for (const c of cash.charges) {
    // Charges saisies HT : prélevées TTC si elles sont facturées avec TVA.
    const months = chargeMonths(c, cash.accountOpenMonth).map((a) => (c.vat ? a * (1 + VAT_RATE) : a))
    const before = planned.get(c.label)
    planned.set(c.label, before ? before.map((a, i) => a + months[i]) : months)
  }
  for (const t of UNPLANNED) planned.set(t, null)
  return planned
}

export type CheckStatus = 'OK' | 'GAP' | 'MISSING' | 'UNPLANNED' | 'INFO'

export type CheckRow = {
  target: string
  /** Prévu du mois ; null : poste sans prévu (TVA, mouvements internes). */
  planned: number | null
  /** Réel du mois, dans le sens du poste : encaissé pour les factures, payé pour le reste. */
  actual: number
  count: number
  /** Opérations du mois rattachées au poste. */
  transactions: BankTransaction[]
  status: CheckStatus
}

/** Arrondi au centime, sans « −0 » (une sortie nulle s'affiche 0 €). */
const round2 = (x: number) => Math.round(x * 100) / 100 + 0

/**
 * Rapprochement d'un mois : chaque poste prévu ou rencontré, son prévu, son réel et l'état.
 * Écart toléré : 1 € ou 2 % du prévu. Les opérations sans correspondance sont à part.
 */
export function monthCheck(
  planned: Map<string, number[] | null>,
  transactions: BankTransaction[],
  month: number,
): { rows: CheckRow[]; unmatched: BankTransaction[] } {
  const ofMonth = transactions.filter((t) => Number(t.date.slice(5, 7)) === month)
  const unmatched = ofMonth.filter((t) => t.category === null)
  const actual = new Map<string, { sum: number; count: number; transactions: BankTransaction[] }>()
  for (const t of ofMonth) {
    if (t.category === null) continue
    const a = actual.get(t.category) ?? { sum: 0, count: 0, transactions: [] }
    a.sum += t.amount
    a.count++
    a.transactions.push(t)
    actual.set(t.category, a)
  }
  const targets = [...new Set([...planned.keys(), ...actual.keys()])]
  const rows: CheckRow[] = []
  for (const target of targets) {
    const p = planned.get(target)
    const a = actual.get(target)
    // Encaissements : rentrées en positif ; ailleurs, les sorties en positif.
    const real = round2(target === PRO_TARGETS.RECEIPTS ? (a?.sum ?? 0) : -(a?.sum ?? 0))
    const plan = p === undefined ? 0 : p === null ? null : round2(p[month - 1])
    if (plan === 0 && !a) continue
    let status: CheckStatus
    if (plan === null) status = 'INFO'
    else if (!a) status = 'MISSING'
    else if (plan === 0) status = 'UNPLANNED'
    else status = Math.abs(real - plan) <= Math.max(1, Math.abs(plan) * 0.02) ? 'OK' : 'GAP'
    rows.push({ target, planned: plan, actual: real, count: a?.count ?? 0, transactions: a?.transactions ?? [], status })
  }
  return { rows, unmatched }
}

/** Prévu de chaque poste de l'année, si la trésorerie est calculable. */
export function usePlanned(year: number) {
  const cash = useCashFlow(year)
  const data = cash.data
  return {
    isPending: cash.isPending,
    planned: data?.available ? plannedByTarget(data) : null,
    reason: data && !data.available ? data.reason : null,
  }
}

/** Montant saisi d'une charge (HT si elle est facturée avec TVA) pour un prélèvement TTC. */
const entered = (c: Charge, paid: number) => (c.vat ? paid / (1 + VAT_RATE) : paid)

/** Charge payée une fois par an (un seul mois non nul), reprise d'une année sur l'autre. */
export function isAnnual(c: Charge, startMonth: number | null) {
  return (c.recurring ?? true) && chargeMonths(c, startMonth).filter((a) => a > 0).length === 1
}

/**
 * La charge avec le prélèvement réel (TTC, payé en positif) d'un mois à la place du prévu de ce
 * mois ; les autres mois gardent leur prévu. La charge est enregistrée mois par mois.
 */
export function withActual(c: Charge, startMonth: number | null, month: number, paid: number): Charge {
  const months = chargeMonths(c, startMonth)
  months[month - 1] = entered(c, paid)
  const rounded = months.map(round2)
  return { ...c, month: null, months: rounded, amount: round2(rounded.reduce((t, a) => t + a, 0)) }
}

/**
 * Charge annuelle de l'année suivante alignée sur le prélèvement réel (hausse de tarif), à son
 * mois de paiement ; null si elle n'est pas annuelle ou déjà à ce montant.
 */
export function alignedNextYear(c: Charge, paid: number): Charge | null {
  if (!isAnnual(c, null)) return null
  const months = chargeMonths(c, null)
  const i = months.findIndex((a) => a > 0)
  const value = round2(entered(c, paid))
  if (Math.abs(months[i] - value) < 0.005) return null
  const next = months.map((a, j) => (j === i ? value : round2(a)))
  return { ...c, month: null, months: next, amount: value }
}

/** « HOSTINGER » → « Hostinger » : libellé proposé pour une nouvelle charge. */
export const chargeLabel = (merchant: string) =>
  merchant
    .toLowerCase()
    .replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())
    .slice(0, 80)
