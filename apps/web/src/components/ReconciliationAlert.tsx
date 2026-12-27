import { Box, Button, Tooltip } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useNavigate } from 'react-router'
import { MONTHS } from '../finance.ts'
import type { OperationsState } from '../pages/finance/OperationsPage.tsx'
import { useReconciliationIssues } from '../pages/finance/pro.ts'
import { useYear } from '../pages/finance/useYear.ts'

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/**
 * Alerte permanente de la barre du haut : tant qu'une opération du compte pro ne correspond
 * pas au prévu (même d'un centime), les prévisions sont faussées. Ouvre le premier mois à
 * traiter dans le rapprochement.
 */
export function ReconciliationAlert({ enabled }: { enabled: boolean }) {
  const issues = useReconciliationIssues(enabled)
  const navigate = useNavigate()
  const [, setYear] = useYear()
  if (!issues?.first) return null
  const { gaps, unmatched, first } = issues
  const total = gaps + unmatched
  const detail = [
    gaps ? plural(gaps, 'poste en écart avec le prévu', 'postes en écart avec le prévu') : null,
    unmatched ? plural(unmatched, 'opération sans correspondance', 'opérations sans correspondance') : null,
  ]
    .filter(Boolean)
    .join(' et ')
  return (
    <Tooltip
      multiline
      w={300}
      label={`Compte pro : ${detail}, à partir de ${MONTHS[first.month - 1].toLowerCase()} ${first.year}. Trésorerie, IS et rémunération sont faussés tant que ce n’est pas traité.`}
    >
      <Button
        color="red"
        variant="light"
        size="compact-md"
        leftSection={<IconAlertTriangle size={16} />}
        onClick={() => {
          setYear(first.year)
          void navigate('/finances/operations', { state: { account: 'PRO', month: first.month } satisfies OperationsState })
        }}
      >
        {total}
        <Box component="span" visibleFrom="sm">
          &nbsp;à rapprocher
        </Box>
      </Button>
    </Tooltip>
  )
}
