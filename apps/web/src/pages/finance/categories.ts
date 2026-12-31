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
