import {
  Alert,
  Button,
  Card,
  Collapse,
  Group,
  Modal,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { IconChevronDown, IconChevronRight, IconPencil } from '@tabler/icons-react'
import { useState } from 'react'
import {
  MONTHS,
  euros,
  useCashFlow,
  useFinanceSummary,
  useSaveSavings,
  useSavings,
  type CashFlow,
  type FinanceSummary,
  type Savings,
} from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useCanWrite } from '../../sharing.ts'
import { ACCOUNTS, ACCOUNT_LABEL, balances, flowsOf, openingOf, yearFlow, type Account, type Opening } from './accounts.ts'
import { useExpenses, type Expense } from './expenses.ts'
import { MonthAmounts } from './MonthAmounts.tsx'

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
 * avec le détail mois par mois et la saisie des soldes et des virements vers les livrets.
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
  const savings = useSavings(year)
  // Année précédente : pour reprendre son 31 décembre projeté quand un solde n'est pas saisi.
  const prevSummary = useFinanceSummary(year - 1)
  const prevCash = useCashFlow(year - 1)
  const prevExpenses = useExpenses(year - 1).expenses
  const canWrite = useCanWrite('summary')
  const [editing, setEditing] = useState(false)
  const [detailed, setDetailed] = useState(false)

  const header = (
    <Group justify="space-between" mb="xs">
      <Title order={4}>Comptes du foyer</Title>
      {canWrite && savings.data && (
        <Button size="xs" variant="light" leftSection={<IconPencil size={14} />} onClick={() => setEditing(true)}>
          Soldes et virements
        </Button>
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
  const flows = flowsOf(s, c, expenses, current.transfers)
  const prevC = prevCash.data?.available ? prevCash.data : null
  const prevFlows = prevSummary.data ? flowsOf(prevSummary.data, prevC, prevExpenses, previous.transfers) : null
  const openings = Object.fromEntries(ACCOUNTS.map((a) => [a, openingOf(a, current, previous, prevFlows)])) as Record<
    Account,
    Opening
  >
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
  const transferred = current.transfers.reduce((t, x) => t + x, 0)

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
                Saisis les soldes au 1er janvier {year} de tes comptes pour suivre l’épargne constituée, pas seulement
                celle de l’année.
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
                réduis les virements vers les livrets.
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
              reçoit le reste de chaque mois (rentrées − épargne programmée − dépenses) ; en partent les virements vers
              les livrets{transferred > 0 ? ` (${euros(transferred)} sur l’année)` : ', aucun saisi'}.
            </Note>
            <Note term="Assurances vie et PER">
              l’épargne programmée du foyer et ce que l’EURL y verse.
            </Note>
            <Note>Sans intérêts ni rendement : saisis les vrais soldes au 1er janvier suivant pour recaler.</Note>
          </Notes>
        </Stack>
      )}
      <SavingsEditor
        opened={editing}
        onClose={() => setEditing(false)}
        current={current}
        suggested={Object.fromEntries(
          ACCOUNTS.map((a) => {
            const o = openingOf(a, { ...current, [a]: null }, previous, prevFlows)
            return [a, o.amount]
          }),
        ) as Record<Account, number | null>}
      />
    </Card>
  )
}

function SavingsEditor({
  opened,
  onClose,
  current,
  suggested,
}: {
  opened: boolean
  onClose: () => void
  current: Savings
  /** Soldes repris du 31 décembre projeté de l'année précédente, proposés si rien n'est saisi. */
  suggested: Record<Account, number | null>
}) {
  const phone = useMediaQuery('(max-width: 48em)')
  return (
    <Modal opened={opened} onClose={onClose} title={`Comptes du foyer ${current.year}`} fullScreen={phone} size="lg">
      {opened && <SavingsForm key={current.year} current={current} suggested={suggested} onClose={onClose} />}
    </Modal>
  )
}

function SavingsForm({
  current,
  suggested,
  onClose,
}: {
  current: Savings
  suggested: Record<Account, number | null>
  onClose: () => void
}) {
  const save = useSaveSavings()
  const [d, setD] = useState(current)
  const year = current.year
  return (
    <Stack>
      <Text size="sm" fw={600}>
        Soldes au 1er janvier {year}
      </Text>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        {ACCOUNTS.map((a) => (
          <NumberInput
            key={a}
            label={ACCOUNT_LABEL[a]}
            description={
              suggested[a] !== null ? `Vide : ${signed(suggested[a]!)}, le 31 décembre ${year - 1} projeté` : 'Vide : inconnu'
            }
            value={d[a] ?? ''}
            onChange={(v) => setD({ ...d, [a]: v === '' ? null : Math.round(Number(v)) })}
            suffix=" €"
            thousandSeparator=" "
            decimalSeparator=","
            allowDecimal={false}
            allowNegative={a === 'checking'}
          />
        ))}
      </SimpleGrid>
      <div>
        <Text size="sm" fw={600}>
          Virements du compte courant vers les livrets
        </Text>
        <Text size="xs" c="dimmed" mb="xs">
          Le reste de chaque mois s’accumule sur le compte courant ; seuls ces virements alimentent les livrets.
        </Text>
        <MonthAmounts initial={current.transfers} onChange={(transfers) => setD((x) => ({ ...x, transfers }))} />
      </div>
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button
          loading={save.isPending}
          onClick={() =>
            save.mutate(d, {
              onSuccess: () => {
                notifications.show({ message: 'Comptes du foyer enregistrés' })
                onClose()
              },
              onError: (err) => notifications.show({ color: 'red', message: err.message }),
            })
          }
        >
          Enregistrer
        </Button>
      </Group>
    </Stack>
  )
}
