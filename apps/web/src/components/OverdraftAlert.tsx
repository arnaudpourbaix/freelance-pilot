import { Box, Button, Stack, Text, Tooltip } from '@mantine/core'
import { IconAlertOctagon } from '@tabler/icons-react'
import { useNavigate } from 'react-router'
import { MONTHS, euros } from '../finance.ts'
import { today } from '../format.ts'
import { overdraftsOf, useCheckingBalances } from '../pages/finance/accounts.ts'
import { useYear } from '../pages/finance/useYear.ts'
import { requestLeave } from '../unsaved.ts'

/**
 * Alerte permanente de la barre du haut : le compte courant finit un mois à découvert, de
 * maintenant à la fin de l'année prochaine. Un découvert n'est pas possible : épargne
 * programmée ou dépenses sont à revoir. Un clic ouvre le Budget de la première année concernée.
 */
export function OverdraftAlert() {
  const now = today()
  const year = Number(now.slice(0, 4))
  const month = Number(now.slice(5, 7))
  const current = useCheckingBalances(year)
  const next = useCheckingBalances(year + 1)
  const navigate = useNavigate()
  const [, setYear] = useYear()
  const items = [...overdraftsOf(year, current, month), ...overdraftsOf(year + 1, next)]
  if (items.length === 0) return null
  const label = (
    <Stack gap={2}>
      <Text size="sm" fw={600}>
        Compte courant à découvert en fin de mois : réduis l’épargne programmée ou les dépenses.
      </Text>
      {items.map((i) => (
        <Text key={`${i.year}-${i.month}`} size="sm">
          Fin {MONTHS[i.month - 1].toLowerCase()} {i.year} : − {euros(-i.amount)}
        </Text>
      ))}
    </Stack>
  )
  return (
    <Tooltip multiline w={340} label={label}>
      <Button
        color="red"
        variant="light"
        size="compact-md"
        leftSection={<IconAlertOctagon size={16} />}
        onClick={() =>
          requestLeave(() => {
            setYear(items[0].year)
            void navigate('/finances/budget')
          })
        }
      >
        {items.length}
        <Box component="span" visibleFrom="sm">
          &nbsp;à découvert
        </Box>
      </Button>
    </Tooltip>
  )
}
