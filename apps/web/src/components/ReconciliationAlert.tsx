import { Box, Button, Stack, Text, Tooltip } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useNavigate } from 'react-router'
import { MONTHS } from '../finance.ts'
import type { OperationsState } from '../pages/finance/OperationsPage.tsx'
import { useReconciliationIssues, type RowState } from '../pages/finance/pro.ts'
import { useYear } from '../pages/finance/useYear.ts'
import { requestLeave } from '../unsaved.ts'

/** Éléments listés dans l'infobulle ; au-delà, un décompte. */
const SHOWN = 10

const STATE: Partial<Record<RowState, string>> = {
  GAP: 'écart',
  MISSING: 'pas d’opération',
  UNPLANNED: 'non prévu',
}

/**
 * Alerte permanente de la barre du haut : tant qu'une opération du compte pro ne correspond
 * pas au prévu (même d'un centime), les prévisions sont faussées. L'infobulle liste chaque
 * élément à traiter ; un clic ouvre le premier mois dans le rapprochement.
 */
export function ReconciliationAlert({ enabled }: { enabled: boolean }) {
  const issues = useReconciliationIssues(enabled)
  const navigate = useNavigate()
  const [, setYear] = useYear()
  if (!issues?.first) return null
  const { items, first } = issues
  const label = (
    <Stack gap={2}>
      <Text size="sm" fw={600}>
        Compte pro : trésorerie, IS et rémunération sont faussés tant que ce n’est pas traité.
      </Text>
      {items.slice(0, SHOWN).map((i, k) => (
        <Text key={k} size="sm">
          {MONTHS[i.month - 1]} {i.year} · {i.label} : {i.state ? STATE[i.state] : 'sans correspondance'}
        </Text>
      ))}
      {items.length > SHOWN && <Text size="sm">et {items.length - SHOWN} de plus</Text>}
    </Stack>
  )
  return (
    <Tooltip multiline w={340} label={label}>
      <Button
        color="red"
        variant="light"
        size="compact-md"
        leftSection={<IconAlertTriangle size={16} />}
        onClick={() =>
          // Une seule confirmation pour l'année et la page, s'il y a des saisies non enregistrées.
          requestLeave(() => {
            setYear(first.year)
            void navigate('/finances/operations', { state: { account: 'PRO', month: first.month } satisfies OperationsState })
          })
        }
      >
        {items.length}
        <Box component="span" visibleFrom="sm">
          &nbsp;à rapprocher
        </Box>
      </Button>
    </Tooltip>
  )
}
