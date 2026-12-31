import { Autocomplete, Group, Text, type AutocompleteProps } from '@mantine/core'
import { OFF_LIVING, byFamily, familyFilter, useParents, type Parents } from './categories.ts'

/**
 * Option d'une liste de catégories : une sous-catégorie est décalée sous sa parente, avec son
 * nom ; marquée si elle est hors train de vie.
 */
export function FamilyOption({
  value,
  parents,
  offLiving = [],
}: {
  value: string
  parents: Parents
  offLiving?: string[]
}) {
  const parent = parents[value]
  return (
    <Group gap={6} wrap="nowrap" justify="space-between" w="100%" pl={parent ? 'md' : 0}>
      <span>
        {parent && (
          <Text span size="xs" c="dimmed">
            {parent} ›{' '}
          </Text>
        )}
        {value}
      </span>
      {offLiving.includes(value) && (
        <Text span size="xs" c="grape">
          {OFF_LIVING}
        </Text>
      )}
    </Group>
  )
}

/**
 * Champ de catégorie (texte libre : un nouveau nom crée la catégorie) : les catégories rangées
 * par famille, une sous-catégorie sous sa parente ; chercher le parent montre aussi ses
 * sous-catégories.
 */
export function CategoryPicker({
  categories,
  offLiving,
  ...props
}: Omit<AutocompleteProps, 'data' | 'renderOption' | 'filter'> & { categories: string[]; offLiving?: string[] }) {
  const parents = useParents()
  return (
    <Autocomplete
      {...props}
      data={byFamily(categories, parents)}
      filter={familyFilter(parents)}
      renderOption={({ option }) => <FamilyOption value={option.value} parents={parents} offLiving={offLiving} />}
    />
  )
}
