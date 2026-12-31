import type { MerchantGroup } from '../../finance.ts'

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Montant tapé (« 250 », « 12,5 », « 1 500 € »), sans son signe ; null : du texte. */
function amountOf(query: string) {
  const m = /^[+\-−]?(\d+)(?:[.,](\d{0,2}))?€?$/.exec(query.replace(/\s/g, ''))
  return m && { units: String(Number(m[1])), cents: m[2] ?? '' }
}

export type FilteredGroup = {
  group: MerchantGroup
  /** Opérations du commerce avant le filtre. */
  of: number
}

/**
 * Commerces à classer dont des opérations correspondent : par montant si la recherche en est un
 * (« 250 » : de 250,00 à 250,99 ; « 12,5 » : de 12,50 à 12,59), sinon par commerce ou libellé. Un
 * commerce ne garde que ses opérations trouvées.
 */
export function filterGroups(groups: MerchantGroup[], query: string): FilteredGroup[] {
  const text = fold(query)
  const amount = amountOf(query)
  return groups.flatMap((g) => {
    const transactions = g.transactions.filter((t) => {
      if (!text) return true
      if (!amount) return fold(`${t.merchant} ${t.label} ${t.memo}`).includes(text)
      const [units, cents] = Math.abs(t.amount).toFixed(2).split('.')
      return units === amount.units && cents.startsWith(amount.cents)
    })
    if (!transactions.length) return []
    const total = Math.round(transactions.reduce((s, t) => s + t.amount, 0) * 100) / 100
    return { group: { ...g, transactions, count: transactions.length, total }, of: g.count }
  })
}
