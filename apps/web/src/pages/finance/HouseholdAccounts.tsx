import { Alert, Anchor, Button, Card, Collapse, Group, Stack, Table, Text, Title } from '@mantine/core'
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { MONTHS, euros, type CashFlow, type FinanceSummary } from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useCanWrite } from '../../sharing.ts'
import {
  ACCOUNTS,
  ACCOUNT_LABEL,
  balances,
  flowsOf,
  openingsOf,
  useSavingsWithPrevious,
  yearFlow,
  type Account,
} from './accounts.ts'
import type { Expense } from './expenses.ts'

type Cash = Extract<CashFlow, { available: true }>

const signed = (v: number) => (v < -0.5 ? `− ${euros(-v)}` : euros(v))
const delta = (v: number) => (Math.abs(v) < 0.5 ? '—' : v < 0 ? `− ${euros(-v)}` : `+ ${euros(v)}`)
const short = (m: number) => MONTHS[m].toLowerCase()

function Amount({ value, strong }: { value: number | null; strong?: boolean }) {
  return (
    <Text span size="sm" fw={strong ? 700 : undefined} c={value === null ? 'dimmed' : value < -0.5 ? 'red' : undefined}>
      {value === null ? '—' : signed(value)}
    </Text>
  )
}

/**
 * Comptes du foyer : soldes au 1er janvier, mouvements de l'année et 31 décembre projeté,
 * avec le détail mois par mois. Les soldes se saisissent dans les Paramètres (Foyer).
 */
export function HouseholdAccounts({
  s,
  c,
  expenses,
}: {
  s: FinanceSummary
  c: Cash | null
  expenses: (Expense | null)[]
}) {
  const year = s.year
  // Année précédente : pour reprendre son 31 décembre projeté quand un solde n'est pas saisi.
  const { savings, prevFlows } = useSavingsWithPrevious(year)
  // Les Paramètres ne se partagent pas : le lien est pour le propriétaire.
  const own = useCanWrite('summary')
  const [detailed, setDetailed] = useState(false)

  const header = (
    <Group justify="space-between" mb="xs">
      <Title order={4}>Comptes du foyer</Title>
      {own && (
        <Anchor component={Link} to="/finances/parametres?onglet=foyer" size="sm">
          Saisir les soldes
        </Anchor>
      )}
    </Group>
  )
  if (!savings.data)
    return (
      <Card withBorder>
        {header}
        <Text size="sm" c={savings.isError ? 'red' : 'dimmed'}>
          {savings.isError ? savings.error.message : 'Chargement…'}
        </Text>
      </Card>
    )

  const { current, previous } = savings.data
  const flows = flowsOf(s, c, expenses)
  const openings = openingsOf(current, previous, prevFlows)
  const monthly = Object.fromEntries(
    ACCOUNTS.map((a) => [a, flows ? balances(openings[a].amount, flows[a]) : Array<null>(12).fill(null)]),
  ) as Record<Account, (number | null)[]>
  const moved = (a: Account) => (flows ? yearFlow(flows[a]) : null)
  const sumOf = (xs: (number | null)[]) => (xs.every((x) => x !== null) ? xs.reduce<number>((t, x) => t + x!, 0) : null)
  const openingTotal = sumOf(ACCOUNTS.map((a) => openings[a].amount))
  const closingTotal = sumOf(ACCOUNTS.map((a) => monthly[a][11]))
  const movedTotal = sumOf(ACCOUNTS.map(moved))
  const checking = monthly.checking
  const lowest = checking.every((x) => x !== null)
    ? checking.reduce<{ m: number; v: number }>((lo, v, m) => (v! < lo.v ? { m, v: v! } : lo), { m: 0, v: checking[0]! })
    : null
  const anyEntered = ACCOUNTS.some((a) => openings[a].source !== null)
  const transferred = flows ? flows.savings.reduce<number>((t, x) => t + (x ?? 0), 0) : 0

  return (
    <Card withBorder>
      {header}
      {!flows ? (
        <Text size="sm" c="dimmed">
          Foyer ou barème de l’impôt {year} non saisi : les mouvements des comptes ne sont pas calculables.
        </Text>
      ) : (
        <Stack gap="sm">
          {!anyEntered && (
            <Alert color="blue" p="xs">
              <Text size="sm">
                Saisis les soldes au 1er janvier {year} de tes comptes, dans les Paramètres (Foyer), pour suivre
                l’épargne constituée, pas seulement celle de l’année.
              </Text>
            </Alert>
          )}
          <Table.ScrollContainer minWidth={420}>
            <Table fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th ta="right">1er janvier</Table.Th>
                  <Table.Th ta="right">Dans l’année</Table.Th>
                  <Table.Th ta="right">31 décembre</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {ACCOUNTS.map((a) => {
                  const m = moved(a)
                  return (
                    <Table.Tr key={a}>
                      <Table.Td>
                        {ACCOUNT_LABEL[a]}
                        {openings[a].source === 'previous' && (
                          <Text size="xs" c="dimmed">
                            repris du 31 décembre {year - 1} projeté
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right">
                        <Amount value={openings[a].amount} />
                      </Table.Td>
                      <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                        {m === null ? '—' : delta(m)}
                      </Table.Td>
                      <Table.Td ta="right">
                        <Amount value={monthly[a][11]} />
                      </Table.Td>
                    </Table.Tr>
                  )
                })}
              </Table.Tbody>
              <Table.Tfoot>
                <Table.Tr fw={700}>
                  <Table.Td>Total</Table.Td>
                  <Table.Td ta="right">
                    <Amount value={openingTotal} strong />
                  </Table.Td>
                  <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                    {movedTotal === null ? '—' : delta(movedTotal)}
                  </Table.Td>
                  <Table.Td ta="right">
                    <Amount value={closingTotal} strong />
                  </Table.Td>
                </Table.Tr>
              </Table.Tfoot>
            </Table>
          </Table.ScrollContainer>

          {lowest && lowest.v < -0.5 && (
            <Alert color="orange" p="xs">
              <Text size="sm">
                Le compte courant passe à {signed(lowest.v)} fin {short(lowest.m)} : prévois de quoi le couvrir, ou
                réduis les versements vers les livrets.
              </Text>
            </Alert>
          )}

          <Button
            variant="subtle"
            size="compact-sm"
            style={{ alignSelf: 'flex-start' }}
            leftSection={detailed ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
            onClick={() => setDetailed((v) => !v)}
          >
            Fin de chaque mois
          </Button>
          <Collapse expanded={detailed}>
            <Table.ScrollContainer minWidth={560}>
              <Table striped fz="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Fin du mois</Table.Th>
                    {ACCOUNTS.map((a) => (
                      <Table.Th key={a} ta="right">
                        {ACCOUNT_LABEL[a]}
                      </Table.Th>
                    ))}
                    <Table.Th ta="right">Total</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {MONTHS.map((label, m) => (
                    <Table.Tr key={m}>
                      <Table.Td>{label}</Table.Td>
                      {ACCOUNTS.map((a) => (
                        <Table.Td key={a} ta="right" style={{ whiteSpace: 'nowrap' }}>
                          <Amount value={monthly[a][m]} />
                        </Table.Td>
                      ))}
                      <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                        <Amount value={sumOf(ACCOUNTS.map((a) => monthly[a][m]))} strong />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Collapse>

          <Notes>
            <Note term="Compte courant">
              reçoit le reste de chaque mois : rentrées − épargne programmée − dépenses.
            </Note>
            <Note term="Livrets, assurances vie, PER">
              l’épargne programmée du foyer (livrets{transferred > 0 ? ` ${euros(transferred)} sur l’année` : ' : aucun versement saisi'}),
              et ce que l’EURL verse en assurance vie et PER pro.
            </Note>
            <Note>Sans intérêts ni rendement : saisis les vrais soldes au 1er janvier suivant pour recaler.</Note>
          </Notes>
        </Stack>
      )}
    </Card>
  )
}

