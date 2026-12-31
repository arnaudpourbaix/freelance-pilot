import type { ComboboxItem, ComboboxParsedItem, OptionsFilter } from '@mantine/core'

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/**
 * Filtre des listes déroulantes, sans tenir compte des accents ni de la casse (« epargne » trouve
 * « Épargne ») : celui de Mantine distingue les accents.
 */
export const optionsFilter: OptionsFilter = ({ options, search, limit }) => {
  const q = fold(search)
  const matches = (o: ComboboxItem) => fold(o.label).includes(q)
  let left = limit
  const take = (items: ComboboxItem[]) => {
    const kept = items.filter(matches).slice(0, left)
    left -= kept.length
    return kept
  }
  return options.flatMap((o): ComboboxParsedItem[] => {
    if (!('group' in o)) return take([o])
    const items = take(o.items)
    return items.length ? [{ ...o, items }] : []
  })
}
