import type { ComboboxItem, OptionsFilter } from '@mantine/core'
import { useBudget, useCategoryList, useCategoryRules } from '../../finance.ts'

/** Catégories proposées, complétées par celles déjà utilisées. */
export const CATEGORIES = [
  'Logement',
  'Énergie et eau',
  'Courses',
  'Repas au travail',
  'Transport',
  'Enfants',
  'Santé',
  'Assurances',
  'Abonnements',
  'Loisirs',
  'Vacances',
  'Impôts locaux',
  'Banque',
  'Divers',
  'Inconnu',
]

/** Marque des catégories payées par l'épargne, hors du revenu nécessaire pour vivre. */
export const OFF_LIVING = 'hors train de vie'
/** Liste vide stable (pas de nouvelle référence à chaque rendu). */
export const EMPTY: string[] = []

/** Opérations qu'on ne sait pas identifier : une dépense comme une autre, mais plus à classer. */
export const UNKNOWN = 'Inconnu'

/**
 * Recherche web d'un commerce, pour l'identifier ; null pour ce qu'une recherche n'éclaire pas
 * (virements, qui portent le nom d'une personne, retraits, chèques, banque).
 */
export function searchUrl(merchant: string) {
  if (/^(VIR |RETRAIT|CHEQUE|ECHEANCE PRET|BANQUE)/.test(merchant)) return null
  const q = merchant.replace(/^PRLV /, '').trim()
  return q ? `https://www.google.com/search?q=${encodeURIComponent(q)}` : null
}

/** Opérations qui ne sont pas des dépenses : rentrées, impôt à la source, épargne, virements internes. */
export const OUTSIDE = 'Hors budget'
/** Versements vers l'épargne du foyer : ils suivent les comptes du foyer, pas le budget. */
export const SAVINGS = ['Épargne (livrets)', 'Épargne (assurance vie)', 'Épargne (PER)']
/**
 * Regroupement d'affichage des trois épargnes, comme une catégorie parente : il n'est pas une
 * dépense ni une catégorie où classer, mais un filtre le choisit pour les trois. Nom réservé.
 */
export const SAVINGS_GROUP = 'Épargne'
/** Une dépense du budget (ou une opération à classer), ni hors budget ni épargne. */
export const isExpense = (category: string | null) =>
  category === null || (category !== OUTSIDE && !SAVINGS.includes(category))
/** Réel des opérations pas encore classées. */
export const TO_CLASSIFY = 'À classer'

/** Catégories à proposer pour classer une opération : de départ, du budget, des règles, hors budget. */
export function useCategories(year: number) {
  const budget = useBudget(year)
  const rules = useCategoryRules()
  // Catégories de départ renommées dans les Paramètres : proposées sous leur nouveau nom.
  const categoryList = useCategoryList().data
  const renames = categoryList?.renames ?? {}
  // Catégories utilisées, et celles créées dans les Paramètres même sans usage.
  const list = categoryList?.categories.filter((c) => !c.fixed).map((c) => c.name) ?? []
  const used = [...(budget.data?.categories ?? []), ...(rules.data ?? []).map((r) => r.category), ...list]
  const defaults = CATEGORIES.map((c) => renames[c] ?? c)
  return [...new Set([...defaults, ...used].filter(isExpense)), ...SAVINGS, OUTSIDE]
}

/** Sous-catégorie → catégorie parente, d'après les Paramètres. */
export type Parents = Record<string, string>

/** Les trois épargnes, rangées sous leur regroupement. */
const SAVINGS_PARENTS: Parents = Object.fromEntries(SAVINGS.map((s) => [s, SAVINGS_GROUP]))

/**
 * Sous-catégories des Paramètres (sous-catégorie → parente), et les épargnes sous leur
 * regroupement ; seulement celles-ci tant que les Paramètres chargent.
 */
export function useParents(): Parents {
  const list = useCategoryList().data
  if (!list) return SAVINGS_PARENTS
  const parents: Parents = { ...SAVINGS_PARENTS }
  for (const c of list.categories) if (c.parent) parents[c.name] = c.parent
  return parents
}

/** Catégorie de premier niveau : la parente d'une sous-catégorie, sinon elle-même. */
export const topOf = (parents: Parents, category: string) => parents[category] ?? category

/**
 * Catégories rangées par famille : chaque catégorie de premier niveau, suivie de ses
 * sous-catégories (une sous-catégorie dont le parent manque à la liste le suit quand même).
 * L'ordre de départ des catégories de premier niveau est gardé.
 */
export function byFamily(categories: string[], parents: Parents): string[] {
  const list = [...new Set(categories)]
  const tops = [...new Set(list.map((c) => topOf(parents, c)))]
  const out: string[] = []
  for (const t of tops) {
    if (list.includes(t)) out.push(t)
    out.push(
      ...list
        .filter((c) => c !== t && parents[c] === t)
        .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })),
    )
  }
  return out
}

/** Recherche dans une liste de catégories : le nom, ou celui de sa catégorie parente. */
export function familyFilter(parents: Parents): OptionsFilter {
  return ({ options, search }) => {
    const q = search.trim().toLocaleLowerCase('fr')
    if (!q) return options
    return (options as ComboboxItem[]).filter((o) =>
      `${o.value} ${parents[o.value] ?? ''}`.toLocaleLowerCase('fr').includes(q),
    )
  }
}

/** Une catégorie retenue par un filtre : elle-même, ou sa catégorie parente, est choisie. */
export const chosenIn = (chosen: string[], parents: Parents, category: string) =>
  chosen.includes(category) || (parents[category] !== undefined && chosen.includes(parents[category]))

/** 1 234 € ou 37,50 € : les centimes seulement s'il y en a. */
export const money = (n: number) => {
  const cents = Math.abs(Math.round(n * 100)) % 100 !== 0
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })} €`
}

/** Décode un relevé : UTF-8, sinon Windows-1252 (accents des relevés des banques françaises). */
export async function readStatement(file: File) {
  const buf = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}
