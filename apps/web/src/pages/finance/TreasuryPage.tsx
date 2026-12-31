import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Center,
  Loader,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from '@mantine/core'
import { IconInfoCircle, IconLock } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import {
  MONTHS,
  euros,
  useCashFlow,
  useFinanceMutations,
  useFinanceSummary,
  type CashFlow,
  type CashMonth,
} from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useExpenses } from './expenses.ts'
import { householdMonthly, yearOf } from './household.ts'
import { useYear } from './useYear.ts'
import { useActing } from '../../sharing.ts'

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
  const lifeInsurance = c.months.some((m) => m.companyLifeInsurance > 0)
  const dividends = c.months.some((m) => m.dividends > 0)
  const sum = (
    k: Exclude<keyof CashMonth, 'receiptsFrom' | 'active' | 'payEntered' | 'frozen' | 'companyPerEntered' | 'companyLifeInsuranceEntered'>,
  ) =>
    c.months.reduce((s, m) => s + m[k], 0)
  const { refreeze } = useFinanceMutations()
  const owner = !useActing()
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
        ) : m.frozen ? (
          <Tooltip label="Mois écoulé, figé : il ne change plus quand tu réoptimises">
            <Text span size="sm">
              {out(m.pay)}
            </Text>
          </Tooltip>
        ) : Math.abs(own - c.basePay) < 0.5 ? (
            out(m.pay)
          ) : (
            <Tooltip
              label={`${euros(own)} de ta rémunération ${c.year} au lieu des ${euros(c.basePay)} lissés${
                own < c.basePay ? ', pour garder la réserve' : ', rattrapage des mois réduits'
              }`}
            >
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
    ...(per
      ? [
          {
            label: 'PER pro',
            value: (m: CashMonth) =>
              m.companyPerEntered ? (
                <Tooltip label="Versement réel, saisi dans Charges et cotisations">
                  <Text span size="sm" c="blue" fw={600}>
                    {out(m.companyPer)}
                  </Text>
                </Tooltip>
              ) : (
                out(m.companyPer)
              ),
            total: out(sum('companyPer')),
          },
        ]
      : []),
    ...(lifeInsurance
      ? [
          {
            label: 'Assurance vie',
            value: (m: CashMonth) =>
              m.companyLifeInsuranceEntered ? (
                <Tooltip label="Versement réel, saisi dans Charges et cotisations">
                  <Text span size="sm" c="blue" fw={600}>
                    {out(m.companyLifeInsurance)}
                  </Text>
                </Tooltip>
              ) : (
                out(m.companyLifeInsurance)
              ),
            total: out(sum('companyLifeInsurance')),
          },
        ]
      : []),
    ...(dividends
      ? [
          {
            label: 'Dividendes',
            value: (m: CashMonth) => out(m.dividends),
            total: out(sum('dividends')),
          },
        ]
      : []),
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
      <Notes size="sm">
        <Note term="Réserve de sécurité">{euros(c.floor)} gardés sur le compte.</Note>
        <Note term="Rémunération minimale">
          {c.minPay > 0 ? `${euros(c.minPay)} par mois, quitte à puiser dans la réserve` : 'aucune'}
          {c.minPaySource === 'need'
            ? ' : de quoi couvrir le nécessaire du foyer (dépenses et épargne programmée), avec l’impôt, moins le salaire du conjoint et les allocations.'
            : c.minPaySource === 'entered'
              ? ' (forcée).'
              : '.'}
        </Note>
        <Note>
          À régler avec l’entreprise {c.year}, dans les {toParameters}.
        </Note>
      </Notes>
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
      {c.frozenMonth > 0 && (
        <Alert color="gray" icon={<IconLock />}>
          <Group justify="space-between" wrap="nowrap" align="flex-start">
            <Text size="sm">
              {c.frozenMonth === 12 ? 'Toute l’année est écoulée' : `Janvier à ${MONTHS[c.frozenMonth - 1].toLowerCase()} sont écoulés`}{' '}
              : rémunération, PER pro et cotisations y sont figés, une réoptimisation ne les change plus.
              {c.frozenMonth < 12 && (
                <>
                  {' '}
                  Ce qui reste de l’année est réparti sur {MONTHS[c.frozenMonth].toLowerCase()} à décembre
                  ({euros(c.basePay)} par mois avant ajustement).
                </>
              )}{' '}
              Un versement réel saisi dans Charges et cotisations l’emporte toujours.
            </Text>
            {owner && (
              <Tooltip
                multiline
                w={300}
                label="Après une correction d’un mois passé (charges, calendrier) : recalcule les mois écoulés avec les données et le plan actuels, puis les refige."
              >
                <Button
                  size="xs"
                  variant="default"
                  loading={refreeze.isPending}
                  onClick={() => refreeze.mutate(c.year)}
                  style={{ flexShrink: 0 }}
                >
                  Recalculer les mois écoulés
                </Button>
              </Tooltip>
            )}
          </Group>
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
                    <Table.Td>
                      <Anchor component={Link} to={`/finances?mois=${m.month}`} size="sm" c="inherit">
                        {MONTHS[m.month - 1]}
                      </Anchor>
                      {m.frozen && (
                        <Tooltip label="Mois écoulé, figé">
                          <IconLock size={12} style={{ marginLeft: 4, verticalAlign: 'middle', opacity: 0.5 }} />
                        </Tooltip>
                      )}
                    </Table.Td>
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
      <Notes>
        <Note term="Encaissé">
          le travail du mois est facturé le 1er du mois suivant, puis payé un mois plus tard par tranche de 30 jours
          du délai de la{' '}
          <Anchor component={Link} to="/finances/missions" size="xs">
            mission
          </Anchor>
          . À 30 jours, le travail de janvier est encaissé en mars, celui de décembre {c.year - 1} en février.
          Montants HT, hors TVA.
          {c.invoices.length > 0 &&
            ' Un mois déjà facturé prend ses vraies factures : leur montant, et la date de leur arrivée sur le compte ou leur échéance.'}
        </Note>
        {c.previousSelfEmployed && (
          <Note>
            {c.year - 1} était en entreprise individuelle : son travail, payé début {c.year}, revient à l’EI, pas à
            l’EURL.
          </Note>
        )}
        <Note term="Charges">
          les montants mois par mois de la page{' '}
          <Anchor component={Link} to="/finances/charges" size="xs">
            Charges et cotisations
          </Anchor>
          . Une charge saisie à l’année est répartie par douzièmes, sauf celles payées un mois donné
          {dated.length > 0 &&
            ` (${dated.map((x) => `${x.label} en ${MONTHS[x.month! - 1].toLowerCase()}`).join(', ')})`}
          .
        </Note>
        <Note term="Cotisations">
          les prélèvements URSSAF saisis avec le taux de l’année, sinon les cotisations de l’année lissées
          {dividends && ', cotisations sur les dividendes au-delà du seuil comprises'}.
        </Note>
        {dividends && (
          <Note term="Dividendes">
            montant brut, saisi dans Charges et cotisations : la société en retient les prélèvements sociaux et
            l’acompte d’impôt, et les reverse à l’administration.
          </Note>
        )}
        <Note term="Rémunération">
          le montant de l’année, lissé, sauf là où la réserve l’ajuste. Le total de l’année ne change pas.
        </Note>
        <Note term="Ajustée par la réserve">
          un mois où le compte passerait dessous, la rémunération est réduite d’autant (en orange). Elle est
          rattrapée (en vert) sur ce qui reste une fois couverts les mois suivants jusqu’en décembre (rémunération
          du mois, régularisation URSSAF, IS, charges).
        </Note>
        <Note term="Minimum">pour le verser, la réserve peut être entamée, jamais le compte mis sous zéro.</Note>
        <Note term="Reporté">
          ce qui n’est pas versé au 31 décembre est versé l’année suivante, en priorité sur les premiers
          encaissements.
        </Note>
        {c.previousPay === null && (
          <Note>
            Reste de la rémunération {c.year - 1} non calculé : saisis le solde du compte au 1er janvier {c.year - 1}{' '}
            avec l’entreprise {c.year - 1}.
          </Note>
        )}
        <Note term="IS">
          acomptes les 15 mars, juin, septembre et décembre si l’IS {c.year - 1} ({euros(c.corporateTax.previous)})
          dépasse 3 000 €, et solde de {c.year - 1} le 15 mai. L’IS {c.year} ({euros(c.corporateTax.current)}) laisse{' '}
          {euros(c.corporateTax.due)} à payer le 15 mai {c.year + 1}.
        </Note>
      </Notes>
    </>
  )
}

/**
 * Côté foyer, mois par mois : la rémunération réellement versée ce mois-là, plus les autres
 * revenus du foyer (lissés), moins l'épargne programmée et les dépenses (Budget s'il est tenu,
 * sinon revenu nécessaire pour vivre) ; le reste s'accumule sur le compte courant, ou y est pris. Pas de
 * solde : seulement ce que l'année ajoute ou retire.
 */
function HouseholdSavings({ c }: { c: Extract<CashFlow, { available: true }> }) {
  const { expenses, kept, budgetShown } = useExpenses(c.year)
  const { data: s } = useFinanceSummary(c.year)
  if (!s) return null
  const toOptimization = (
    <Anchor component={Link} to="/finances/optimisation" size="xs">
      Optimisation
    </Anchor>
  )
  const hm = householdMonthly(s)
  const missing = !hm ? 'Saisis le foyer de l’année dans les paramètres pour le calculer.' : null
  const header = (
    <Title order={4} mb="xs">
      Côté foyer : épargne du mois
    </Title>
  )
  if (missing || expenses.some((e) => e === null))
    return (
      <Card withBorder>
        {header}
        <Text size="sm" c="dimmed">
          {missing ?? (
            <>
              Tiens le{' '}
              <Anchor component={Link} to="/finances/budget" size="xs">
                Budget
              </Anchor>{' '}
              ou fixe le revenu nécessaire pour vivre dans {toOptimization} pour voir ce que chaque mois laisse à
              épargner.
            </>
          )}
        </Text>
      </Card>
    )
  // Autres revenus du foyer, lissés : conjoint et allocations, moins l'impôt prélevé à la source.
  const { others, scheduled, lifeInsurance, per, savings: toSavings } = hm!
  const dividends = c.months.some((m) => m.dividendsReceived > 0)
  type SavingsRow = { month: number; pay: number; spent: number; exceptional: number; savings: number; cum: number }
  const rows = c.months.reduce<SavingsRow[]>((acc, m) => {
    // Rémunération et dividendes arrivés sur ton compte ce mois-là.
    const pay = Math.round(m.pay + m.dividendsReceived)
    const e = expenses[m.month - 1]!
    // Dépenses ordinaires, puis exceptionnelles (payées par l'épargne) à part.
    const spent = e.amount - e.exceptional
    const savings = pay + others - e.amount - scheduled[m.month - 1]
    return [
      ...acc,
      { month: m.month, pay, spent, exceptional: e.exceptional, savings, cum: (acc.at(-1)?.cum ?? 0) + savings },
    ]
  }, [])
  const withExceptional = rows.some((x) => x.exceptional > 0.5)
  const cum = rows[11].cum
  const lowest = rows.reduce((a, b) => (b.cum < a.cum ? b : a))
  const total = (f: (x: (typeof rows)[number]) => number) => rows.reduce((t, x) => t + f(x), 0)
  return (
    <Card withBorder>
      {header}
      <Text size="sm" mb="xs">
        {lowest.cum < 0 ? (
          <>
            Au plus bas fin {MONTHS[lowest.month - 1].toLowerCase()} : {euros(-lowest.cum)} pris sur le compte courant
            depuis janvier. L’année se termine à <Signed value={cum} strong /> de reste.
          </>
        ) : (
          <>
            Le reste n’est jamais négatif : <Signed value={cum} strong /> mis de côté sur l’année, avant les virements
            vers les livrets.
          </>
        )}
      </Text>
      <Table.ScrollContainer minWidth={withExceptional ? 760 : 640}>
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Mois</Table.Th>
              <Table.Th ta="right">{dividends ? 'Rémunération et dividendes' : 'Rémunération versée'}</Table.Th>
              <Table.Th ta="right">Autres revenus, impôt déduit</Table.Th>
              <Table.Th ta="right">{!kept ? 'Train de vie' : withExceptional ? 'Dépenses du train de vie' : 'Dépenses'}</Table.Th>
              {withExceptional && <Table.Th ta="right">Dépenses hors train de vie</Table.Th>}
              <Table.Th ta="right">Épargne programmée</Table.Th>
              <Table.Th ta="right">Reste du mois</Table.Th>
              <Table.Th ta="right">Reste depuis janvier</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((x) => (
              <Table.Tr key={x.month}>
                <Table.Td>{MONTHS[x.month - 1]}</Table.Td>
                <Table.Td ta="right">{euros(x.pay)}</Table.Td>
                <Table.Td ta="right">
                  <Signed value={others} />
                </Table.Td>
                <Table.Td ta="right">{out(x.spent)}</Table.Td>
                {withExceptional && <Table.Td ta="right">{out(x.exceptional)}</Table.Td>}
                <Table.Td ta="right">{out(scheduled[x.month - 1])}</Table.Td>
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {x.savings > 0.5 ? `+ ${euros(x.savings)}` : <Signed value={x.savings} />}
                </Table.Td>
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  <Signed value={x.cum} />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
          <Table.Tfoot>
            <Table.Tr fw={700}>
              <Table.Td>Année</Table.Td>
              <Table.Td ta="right">{euros(total((x) => x.pay))}</Table.Td>
              <Table.Td ta="right">
                <Signed value={others * 12} strong />
              </Table.Td>
              <Table.Td ta="right">{out(total((x) => x.spent))}</Table.Td>
              {withExceptional && <Table.Td ta="right">{out(total((x) => x.exceptional))}</Table.Td>}
              <Table.Td ta="right">{out(scheduled.reduce((t, v) => t + v, 0))}</Table.Td>
              <Table.Td ta="right">
                <Signed value={cum} strong />
              </Table.Td>
              <Table.Td />
            </Table.Tr>
          </Table.Tfoot>
        </Table>
      </Table.ScrollContainer>
      <Notes mt="xs">
        <Note term="Rémunération">ce qui sort du compte de l’EURL ce mois-là, tableau du dessus.</Note>
        {dividends && (
          <Note term="Dividendes">
            ce qui arrive sur ton compte, prélèvements sociaux et acompte d’impôt déjà retenus.
          </Note>
        )}
        <Note term="Autres revenus">
          salaire net imposable du conjoint et allocations familiales, moins l’impôt sur le revenu {c.year}{' '}
          (prélèvement à la source), répartis sur 12 mois.
        </Note>
        {kept ? (
          <Note term="Dépenses">
            celles du{' '}
            <Anchor component={Link} to="/finances/budget" size="xs">
              Budget
            </Anchor>
            : le réel des relevés, puis le prévu (mois en cours : le plus grand des deux).
            {withExceptional &&
              ' Celles hors train de vie (vacances, gros achats : catégories marquées dans les Paramètres) sont payées par l’épargne.'}
          </Note>
        ) : (
          <Note term="Train de vie">
            le revenu nécessaire pour vivre de la page {toOptimization}
            {budgetShown ? ', faute de budget tenu' : ''}.
          </Note>
        )}
        <Note term="Épargne programmée">
          sur l’année, assurances vie {euros(yearOf(lifeInsurance))}, PER perso {euros(yearOf(per))}, livrets{' '}
          {euros(yearOf(toSavings))} : le réel des opérations classées en épargne, sinon les versements saisis avec le foyer.
        </Note>
        <Note term="Reste">
          il s’accumule sur le compte courant ; négatif, il y est pris. Les soldes des comptes et les virements vers les
          livrets sont dans la Synthèse annuelle.
        </Note>
      </Notes>
    </Card>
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
        <>
          <Treasury c={data} />
          <HouseholdSavings c={data} />
        </>
      ) : (
        <Alert color="gray" icon={<IconInfoCircle />}>
          {UNAVAILABLE[data.reason]}
        </Alert>
      )}
    </Stack>
  )
}
