import { Alert, Anchor, Card, Center, Loader, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { MONTHS, euros, useCashFlow, type CashFlow, type CashMonth } from '../../finance.ts'
import { useYear } from './useYear.ts'

const toParameters = (
  <Anchor component={Link} to="/finances/parametres">
    Paramètres des finances
  </Anchor>
)

const UNAVAILABLE: Record<Extract<CashFlow, { available: false }>['reason'], ReactNode> = {
  SELF_EMPLOYED: 'Année en entreprise individuelle : pas de compte de société à suivre.',
  PAY: <>Saisis les charges et le taux de cotisations de l’année : sans eux, la rémunération n’est pas calculable. {toParameters}</>,
}

/** Montant signé, en rouge s'il est négatif. */
function Signed({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <Text span size="sm" fw={strong ? 700 : undefined} c={value < -0.5 ? 'red' : undefined}>
      {value < -0.5 ? `− ${euros(-value)}` : euros(value)}
    </Text>
  )
}

/** Sortie d'argent : « − montant », ou un tiret à zéro. */
const out = (v: number) => (Math.abs(v) < 0.5 ? '—' : v < 0 ? `+ ${euros(-v)}` : `− ${euros(v)}`)

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card withBorder padding="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="lg" fw={700}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Card>
  )
}

function Treasury({ c }: { c: Extract<CashFlow, { available: true }> }) {
  const per = c.months.some((m) => m.companyPer > 0)
  const sum = (k: keyof CashMonth) => c.months.reduce((s, m) => s + m[k], 0)
  const dated = c.charges.filter((x) => x.month)
  const columns: { label: string; value: (m: CashMonth) => ReactNode; total: ReactNode }[] = [
    { label: 'Encaissé', value: (m) => (m.receipts ? `+ ${euros(m.receipts)}` : '—'), total: `+ ${euros(sum('receipts'))}` },
    { label: 'Charges', value: (m) => out(m.charges), total: out(sum('charges')) },
    { label: 'Rémunération', value: (m) => out(m.pay), total: out(sum('pay')) },
    ...(per ? [{ label: 'PER', value: (m: CashMonth) => out(m.companyPer), total: out(sum('companyPer')) }] : []),
    { label: 'Cotisations', value: (m) => out(m.contributions), total: out(sum('contributions')) },
    { label: 'IS', value: (m) => out(m.corporateTax), total: out(sum('corporateTax')) },
    { label: 'Solde du mois', value: (m) => <Signed value={m.flow} />, total: <Signed value={sum('flow')} /> },
    { label: 'Compte en fin de mois', value: (m) => <Signed value={m.balance} strong />, total: <Signed value={c.closing} strong /> },
  ]

  return (
    <>
      {c.openingCash === null && (
        <Alert color="orange" icon={<IconInfoCircle />}>
          Solde du compte de l’EURL au 1er janvier {c.year} non saisi : la trésorerie part de zéro.
          Saisis-le avec le foyer {c.year} dans les {toParameters}.
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Stat label="Au 1er janvier" value={c.openingCash === null ? '—' : <Signed value={c.openingCash} />} />
        <Stat
          label="Point bas"
          value={<Signed value={c.lowest.balance} />}
          hint={`Fin ${MONTHS[c.lowest.month - 1].toLowerCase()}`}
        />
        <Stat label="Au 31 décembre" value={<Signed value={c.closing} />} />
        <Stat
          label="Encore à encaisser"
          value={euros(c.receivables)}
          hint={`Travail ${c.year} payé en ${c.year + 1}`}
        />
      </SimpleGrid>
      {c.lowest.balance < 0 && (
        <Alert color="red" icon={<IconInfoCircle />}>
          Le compte passe sous zéro fin {MONTHS[c.lowest.month - 1].toLowerCase()} (
          − {euros(-c.lowest.balance)}) : la rémunération lissée sort avant que les factures soient
          payées. Il faut une avance de trésorerie, ou verser moins ces mois-là.
        </Alert>
      )}
      <Card withBorder>
        <Table.ScrollContainer minWidth={800}>
          <Table striped fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Mois</Table.Th>
                {columns.map((col) => (
                  <Table.Th key={col.label} ta="right">
                    {col.label}
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {c.months.map((m) => (
                <Table.Tr key={m.month}>
                  <Table.Td>{MONTHS[m.month - 1]}</Table.Td>
                  {columns.map((col) => (
                    <Table.Td key={col.label} ta="right" style={{ whiteSpace: 'nowrap' }}>
                      {col.value(m)}
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr fw={700}>
                <Table.Td>Année</Table.Td>
                {columns.map((col) => (
                  <Table.Td key={col.label} ta="right" style={{ whiteSpace: 'nowrap' }}>
                    {col.total}
                  </Table.Td>
                ))}
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        </Table.ScrollContainer>
      </Card>
      <Stack gap={4}>
        <Text size="xs" c="dimmed">
          Encaissé : le travail du mois est facturé le 1er du mois suivant, puis payé un mois plus
          tard par tranche de 30 jours du délai de la{' '}
          <Anchor component={Link} to="/finances/missions" size="xs">
            mission
          </Anchor>{' '}
          : à 30 jours, le travail de janvier est encaissé en mars, celui de décembre {c.year - 1} en
          février. Montants HT, hors TVA.
        </Text>
        <Text size="xs" c="dimmed">
          Charges : par douzièmes, sauf celles payées un mois donné
          {dated.length > 0 &&
            ` (${dated.map((x) => `${x.label} en ${MONTHS[x.month! - 1].toLowerCase()}`).join(', ')})`}
          . Rémunération et cotisations : les montants de l’année, lissés sur 12 mois.
        </Text>
        <Text size="xs" c="dimmed">
          IS : acomptes les 15 mars, juin, septembre et décembre si l’IS {c.year - 1} (
          {euros(c.corporateTax.previous)}) dépasse 3 000 €, et solde de {c.year - 1} le 15 mai. L’IS{' '}
          {c.year} ({euros(c.corporateTax.current)}) laisse {euros(c.corporateTax.due)} à payer le 15
          mai {c.year + 1}.
        </Text>
      </Stack>
    </>
  )
}

/** Trésorerie de l'EURL mois par mois : ce qui entre, ce qui sort, le solde du compte. */
export function TreasuryPage() {
  const [year] = useYear()
  const { data, isPending, isError, error } = useCashFlow(year)
  return (
    <Stack>
      <Title order={2}>Trésorerie {year}</Title>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : data.available ? (
        <Treasury c={data} />
      ) : (
        <Alert color="gray" icon={<IconInfoCircle />}>
          {UNAVAILABLE[data.reason]}
        </Alert>
      )}
    </Stack>
  )
}
