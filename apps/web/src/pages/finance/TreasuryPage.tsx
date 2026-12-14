import {
  Alert,
  Anchor,
  Card,
  Center,
  Group,
  Loader,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { MONTHS, euros, useCashFlow, type CashFlow, type CashMonth } from '../../finance.ts'
import { useGoals } from './goals.ts'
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
    {
      label: 'Rémunération',
      value: (m) => {
        // Mois ajusté par le seuil : en orange, avec le montant lissé en info-bulle.
        const own = m.pay - m.previousPay
        const amount =
          Math.abs(own - c.basePay) < 0.5 ? (
            out(m.pay)
          ) : (
            <Tooltip label={`Au lieu de ${euros(c.basePay)} lissés pour ${c.year}`}>
              <Text span size="sm" c="orange" fw={600}>
                {out(m.pay)}
              </Text>
            </Tooltip>
          )
        if (m.previousPay < 0.5) return amount
        return (
          <>
            {amount}
            <Text size="xs" c="dimmed">
              dont {euros(m.previousPay)} de {c.year - 1}
            </Text>
          </>
        )
      },
      total: out(sum('pay')),
    },
    ...(per ? [{ label: 'PER', value: (m: CashMonth) => out(m.companyPer), total: out(sum('companyPer')) }] : []),
    { label: 'Cotisations', value: (m) => out(m.contributions), total: out(sum('contributions')) },
    { label: 'IS', value: (m) => out(m.corporateTax), total: out(sum('corporateTax')) },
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
      {c.previousPay !== null && c.previousPay > 0.5 && (
        <Alert color="blue" icon={<IconInfoCircle />}>
          Au 1er janvier, {euros(c.previousPay)} de ta rémunération {c.year - 1} restaient à verser
          (rémunération à payer au bilan {c.year - 1}). Ils sont versés en priorité, sur les factures
          de fin {c.year - 1} encaissées en début d’année.
        </Alert>
      )}
      {c.previousPayLeft > 0.5 && (
        <Alert color="orange" icon={<IconInfoCircle />}>
          {euros(c.previousPayLeft)} de ta rémunération {c.year - 1} ne sont toujours pas versés au
          31 décembre {c.year} : à voir avec ton expert-comptable.
        </Alert>
      )}
      {c.payDeferred > 0.5 &&
        (c.payDeferred + c.previousPayLeft <= c.receivables + 0.5 ? (
          <Alert color="blue" icon={<IconInfoCircle />}>
            {euros(c.payDeferred)} de ta rémunération {c.year} restent à verser au 31 décembre :
            inscrits en rémunération à payer, ils comptent bien en {c.year} (IS, cotisations, impôt)
            et seront versés début {c.year + 1}, sur les {euros(c.receivables)} encore à encaisser.
          </Alert>
        ) : (
          <Alert color="orange" icon={<IconInfoCircle />}>
            {euros(c.payDeferred)} de ta rémunération {c.year} restent à verser au 31 décembre, plus
            que les {euros(c.receivables)} encore à encaisser : le compte ne suffira pas à les verser
            début {c.year + 1}. Baisse le seuil, ou laisse davantage de bénéfice dans l’EURL.
          </Alert>
        ))}
      {c.lowest.balance < 0 && (
        <Alert color="red" icon={<IconInfoCircle />}>
          Même sans te verser de rémunération, le compte passerait à − {euros(-c.lowest.balance)} fin{' '}
          {MONTHS[c.lowest.month - 1].toLowerCase()} : charges, cotisations et IS dépassent ce qui
          est encaissé, et la banque rejetterait un prélèvement. Il faut apporter au moins{' '}
          {euros(-c.lowest.balance)} avant (compte courant d’associé), ou étaler une charge (la
          mutuelle par mois, par exemple).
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
          . Rémunération et cotisations : les montants de l’année, lissés sur 12 mois, sauf la
          rémunération ajustée par le seuil. Ce qui n’est pas versé au 31 décembre est versé
          l’année suivante, en priorité sur les premiers encaissements.
          {c.previousPay === null &&
            ` Reste de la rémunération ${c.year - 1} non calculé : saisis le solde du compte au 1er janvier ${c.year - 1} avec le foyer ${c.year - 1}.`}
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

/** Réglage du seuil : reporter la rémunération pour garder un minimum sur le compte. */
function FloorControl() {
  const [goals, set] = useGoals()
  return (
    <Card withBorder padding="sm">
      <Group gap="sm" wrap="wrap">
        <Text size="sm">Garder au moins</Text>
        <NumberInput
          aria-label="Seuil du compte"
          value={Math.max(0, goals.cashFloor)}
          onChange={(v) => set({ cashFloor: typeof v === 'number' ? Math.max(0, v) : 0 })}
          min={0}
          allowNegative={false}
          allowDecimal={false}
          thousandSeparator=" "
          suffix=" €"
          step={500}
          w={130}
        />
        <Text size="sm">sur le compte de l’EURL (réserve de sécurité)</Text>
      </Group>
      <Group gap="sm" wrap="wrap" mt="xs">
        <Text size="sm">Me verser au moins</Text>
        <NumberInput
          aria-label="Rémunération minimale du mois"
          value={Math.max(0, goals.minPay)}
          onChange={(v) => set({ minPay: typeof v === 'number' ? Math.max(0, v) : 0 })}
          min={0}
          allowNegative={false}
          allowDecimal={false}
          thousandSeparator=" "
          suffix=" €"
          step={500}
          w={130}
        />
        <Text size="sm">par mois, quitte à puiser dans la réserve</Text>
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        Le compte n’a pas de découvert : un mois où il passerait sous la réserve, ta rémunération
        est réduite d’autant, puis rattrapée dès que les factures sont payées. Pour verser au moins
        le minimum, la réserve peut être entamée, jamais le compte mis sous zéro ; elle se
        reconstitue avant les rattrapages. Le total de l’année ne change pas : ni l’IS, ni les
        cotisations, ni ton impôt. Les mois ajustés sont en orange.
      </Text>
    </Card>
  )
}

/** Trésorerie de l'EURL mois par mois : ce qui entre, ce qui sort, le solde du compte. */
export function TreasuryPage() {
  const [year] = useYear()
  const [goals] = useGoals()
  const { data, isPending, isError, error } = useCashFlow(
    year,
    Math.max(0, goals.cashFloor),
    Math.max(0, goals.minPay),
  )
  return (
    <Stack>
      <Title order={2}>Trésorerie {year}</Title>
      {!(data && !data.available) && <FloorControl />}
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
