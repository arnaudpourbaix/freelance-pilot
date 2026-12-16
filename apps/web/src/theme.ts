import { createTheme, Table } from '@mantine/core'

export const theme = createTheme({
  primaryColor: 'indigo',
  defaultRadius: 'md',
  components: {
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
