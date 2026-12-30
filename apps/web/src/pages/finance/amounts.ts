import { money } from './categories.ts'

export const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export const round2 = (x: number) => Math.max(0, Math.round(x * 100) / 100)
export const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
export const num = (v: string | number) => (typeof v === 'number' ? v : Number(String(v).replace(',', '.')) || 0)

/** Total arrondi à l'euro supérieur, plus lisible : 2 655,50 € → 2 656 €. */
export const total = (n: number) => money(Math.sign(n) * Math.ceil(Math.round(Math.abs(n) * 100) / 100))

/** Répartition de montants sur l'année : un seul montant, certains mois, ou mois par mois. */
export type AmountsMode = 'same' | 'some' | 'each'

/** Mode qui décrit le mieux des montants, sur les mois à partir de open (1 à 12). */
export function modeOf(amounts: number[], open = 1): AmountsMode {
  const months = amounts.slice(open - 1)
  const set = months.filter((a) => a > 0)
  if (set.length === 0 || (set.length === months.length && set.every((a) => a === set[0]))) return 'same'
  return set.every((a) => a === set[0]) ? 'some' : 'each'
}

/**
 * Montants d'une ligne en clair : « 1 200 €/mois », « 180 €/sem », « 450 € en oct. »,
 * « 100 €/mois, janv., avr. », « variable ». open : premier mois possible (1 à 12).
 */
export function amountsSummary(amounts: number[], weekly = false, open = 1) {
  const per = weekly ? '/sem' : '/mois'
  const set = amounts.map((a, i) => ({ a, i })).filter((x) => x.a > 0)
  if (set.length === 0) return 'aucun montant'
  const same = set.every((x) => x.a === set[0].a)
  if (same && set.length === 13 - open) return `${money(set[0].a)}${per}`
  if (same && set.length === 1)
    return weekly ? `${money(set[0].a)}/sem en ${SHORT_MONTHS[set[0].i]}` : `${money(set[0].a)} en ${SHORT_MONTHS[set[0].i]}`
  if (same && set.length <= 4) return `${money(set[0].a)}${per}, ${set.map((x) => SHORT_MONTHS[x.i]).join(', ')}`
  if (same) return `${money(set[0].a)}${per}, ${set.length} mois`
  return 'variable'
}
