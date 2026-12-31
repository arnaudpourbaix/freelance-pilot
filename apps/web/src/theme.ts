import { Autocomplete, createTheme, MultiSelect, Select, Table, TagsInput } from '@mantine/core'
import { optionsFilter } from './optionsFilter.ts'

export const theme = createTheme({
  primaryColor: 'indigo',
  defaultRadius: 'md',
  components: {
    // Recherche sans accents dans toutes les listes déroulantes.
    Select: Select.extend({ defaultProps: { filter: optionsFilter } }),
    MultiSelect: MultiSelect.extend({ defaultProps: { filter: optionsFilter } }),
    Autocomplete: Autocomplete.extend({ defaultProps: { filter: optionsFilter } }),
    TagsInput: TagsInput.extend({ defaultProps: { filter: optionsFilter } }),
    // Lignes alternées dans tous les tableaux, plus marquées que le gris par défaut de Mantine (à peine
    // visible sur fond blanc) ; le survol reste plus foncé que la ligne alternée.
    Table: Table.extend({
      defaultProps: {
        striped: true,
        stripedColor: 'light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-6))',
        highlightOnHover: true,
        highlightOnHoverColor: 'light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-5))',
      },
    }),
  },
})
