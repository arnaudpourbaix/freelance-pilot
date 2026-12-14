import {
  Alert,
  Anchor,
  Card,
  Center,
  Loader,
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
  const sum = (k: Exclude<keyof CashMonth, 'active' | 'payEntered'>) => c.months.reduce((s, m) => s + m[k], 0)
  const dated = c.charges.filter((x) => x.month)
  const columns: { label: string; value: (m: CashMonth) => ReactNode; total: ReactNode }[] = [
    { label: 'Encaissé', value: (m) => (m.receipts ? `+ ${euros(m.receipts)}` : '—'), total: `+ ${euros(sum('receipts'))}` },
    { label: 'Charges', value: (m) => out(m.charges), total: out(sum('charges')) },
    {
      label: 'Rémunération',
      value: (m) => {
        // Mois ajusté : en orange s'il est réduit, en vert s'il rattrape, avec le montant
        // lissé en info-bulle ; en bleu s'il est saisi.
        const own = m.pay - m.previousPay
        const amount = m.payEntered ? (
          <Tooltip label="Versement réel, saisi dans Charges et cotisations">
            <Text span size="sm" c="blue" fw={600}>
              {out(m.pay)}
            </Text>
          </Tooltip>
        ) : Math.abs(own - c.basePay) < 0.5 ? (
            out(m.pay)
          ) : (
            <Tooltip label={`Au lieu de ${euros(c.basePay)} lissés pour ${c.year}`}>
              {/* Rattrapage en vert, versement réduit en orange. */}
              <Text span size="sm" c={own > c.basePay ? 'green' : 'orange'} fw={600}>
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
    ...(per ? [{ label: 'PER pro', value: (m: CashMonth) => out(m.companyPer), total: out(sum('companyPer')) }] : []),
    { label: 'Cotisations', value: (m) => out(m.contributions), total: out(sum('contributions')) },
    { label: 'IS', value: (m) => out(m.corporateTax), total: out(sum('corporateTax')) },
    { label: 'Compte en fin de mois', value: (m) => <Signed value={m.balance} strong />, total: <Signed value={c.closing} strong /> },
  ]

  return (
    <>
      {c.openingCash === null && (
        <Alert color="orange" icon={<IconInfoCircle />}>
          Solde du compte de l’EURL {c.accountOpenMonth ? 'à son ouverture' : `au 1er janvier ${c.year}`} non saisi, et
          pas de trésorerie {c.year - 1} pour le reprendre : la trésorerie part de zéro. Saisis-le
          avec l’entreprise {c.year} dans les {toParameters}.
        </Alert>
      )}
      <Text size="sm" c="dimmed">
        Réserve de sécurité : <b>{euros(c.floor)}</b> gardés sur le compte ; rémunération minimale :{' '}
        {c.minPay > 0 ? <b>{euros(c.minPay)} par mois</b> : 'aucune'}, quitte à puiser dans la
        réserve. À régler avec l’entreprise {c.year}, dans les {toParameters}.
      </Text>
      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Stat
          label={c.accountOpenMonth ? `À l’ouverture (${MONTHS[c.accountOpenMonth - 1].toLowerCase()})` : 'Au 1er janvier'}
          value={c.openingCash === null ? '—' : <Signed value={c.openingCash} />}
          hint={
            c.openingSource === 'previous'
              ? `Repris du 31 décembre ${c.year - 1}`
              : c.openingSource === 'entered'
                ? 'Saisi avec l’entreprise'
                : undefined
          } />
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
      {c.payDeferred < -0.5 && (
        <Alert color="orange" icon={<IconInfoCircle />}>
          Tu t’es versé {euros(-c.payDeferred)} de plus que ta rémunération {c.year} calculée :
          à voir avec ton expert-comptable (avance sur l’année suivante, ou rémunération à revoir).
        </Alert>
      )}
      {c.payDeferred > 0.5 &&
        // Pour la verser début N + 1 : le compte au 31 décembre, plus ce qui reste à encaisser.
        (c.payDeferred + c.previousPayLeft <= Math.max(0, c.closing) + c.receivables + 0.5 ? (
          <Alert color="blue" icon={<IconInfoCircle />}>
            {euros(c.payDeferred)} de ta rémunération {c.year} restent à verser au 31 décembre :
            inscrits en rémunération à payer, ils comptent bien en {c.year} (IS, cotisations, impôt)
            et seront versés début {c.year + 1}, avec les {euros(Math.max(0, c.closing))} du compte
            au 31 décembre et les {euros(c.receivables)} encore à encaisser.
          </Alert>
        ) : (
          <Alert color="orange" icon={<IconInfoCircle />}>
            {euros(c.payDeferred)} de ta rémunération {c.year} restent à verser au 31 décembre, plus
            que le compte au 31 décembre ({euros(Math.max(0, c.closing))}) et les{' '}
            {euros(c.receivables)} encore à encaisser réunis : il manquera{' '}
            {euros(c.payDeferred + c.previousPayLeft - Math.max(0, c.closing) - c.receivables)} pour
            la verser début {c.year + 1}. À voir avec ton expert-comptable.
          </Alert>
        ))}
      {c.contributions.debits && Math.abs(c.contributions.gap) > 0.5 && (
        <Alert color="blue" icon={<IconInfoCircle />}>
          Cotisations {c.year} : {euros(c.contributions.due)} dues sur ta rémunération
          {Math.abs(c.contributions.previous) > 0.5 &&
            `, ${c.contributions.previous > 0 ? 'plus' : 'moins'} ${euros(Math.abs(c.contributions.previous))} de régularisation ${c.year - 1}`}
          , {euros(c.contributions.paid)} prélevées par l’URSSAF.{' '}
          {c.contributions.gap > 0 ? (
            <>
              Reste <b>{euros(c.contributions.gap)}</b> à régulariser en {c.year + 1}, après ta
              déclaration de revenus : à garder sur le compte, comme l’IS.
            </>
          ) : (
            <>
              Trop prélevé : <b>{euros(-c.contributions.gap)}</b>, remboursés ou déduits en{' '}
              {c.year + 1}.
            </>
          )}
        </Alert>
      )}
      {!c.contributions.debits && Math.abs(c.contributions.previous) > 0.5 && (
        <Alert color="blue" icon={<IconInfoCircle />}>
          Régularisation des cotisations {c.year - 1} :{' '}
          {c.contributions.previous > 0
            ? `${euros(c.contributions.previous)} à payer`
            : `${euros(-c.contributions.previous)} trop prélevés, à récupérer`}
          , répartis de juillet à septembre (période habituelle de l’URSSAF) faute d’échéancier. Saisis les prélèvements URSSAF{' '}
          {c.year} dans les {toParameters} quand tu les connais.
        </Alert>
      )}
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
              {c.months.map((m) =>
                m.active ? (
                  <Table.Tr key={m.month}>
                    <Table.Td>{MONTHS[m.month - 1]}</Table.Td>
                    {columns.map((col) => (
                      <Table.Td key={col.label} ta="right" style={{ whiteSpace: 'nowrap' }}>
                        {col.value(m)}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ) : (
                  <Table.Tr key={m.month} c="dimmed">
                    <Table.Td>{MONTHS[m.month - 1]}</Table.Td>
                    <Table.Td colSpan={columns.length} ta="center" fz="xs">
                      Compte pas encore ouvert
                    </Table.Td>
                  </Table.Tr>
                ),
              )}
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
          {c.previousSelfEmployed &&
            ` ${c.year - 1} était en entreprise individuelle : son travail, payé début ${c.year}, revient à l’EI, pas à l’EURL.`}
        </Text>
        <Text size="xs" c="dimmed">
          Charges : les montants mois par mois de la page{' '}
          <Anchor component={Link} to="/finances/charges" size="xs">
            Charges et cotisations
          </Anchor>
          ; une charge saisie à l’année est répartie par douzièmes, sauf celles payées un mois donné
          {dated.length > 0 &&
            ` (${dated.map((x) => `${x.label} en ${MONTHS[x.month! - 1].toLowerCase()}`).join(', ')})`}
          . Cotisations : les prélèvements URSSAF saisis avec le taux de l’année, sinon les
          cotisations de l’année lissées. Rémunération : le montant de l’année, lissé, sauf la
          rémunération ajustée par la réserve : un mois où le compte passerait dessous, elle est
          réduite d’autant (en orange), puis rattrapée (en vert) sur ce qui reste une fois couverts les mois
          suivants jusqu’en décembre (rémunération du mois, régularisation URSSAF, IS, charges) ; pour
          verser le minimum, la réserve peut être entamée, jamais le compte mis sous zéro. Le
          total de l’année ne change pas. Ce qui n’est pas versé au 31 décembre est versé l’année
          suivante, en priorité sur les premiers encaissements.
          {c.previousPay === null &&
            ` Reste de la rémunération ${c.year - 1} non calculé : saisis le solde du compte au 1er janvier ${c.year - 1} avec l’entreprise ${c.year - 1}.`}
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
