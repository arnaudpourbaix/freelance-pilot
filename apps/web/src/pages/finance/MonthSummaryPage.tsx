import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Card,
  Center,
  Group,
  Loader,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { IconChevronLeft, IconChevronRight, IconInfoCircle } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  MONTHS,
  decimal,
  euros,
  useCashFlow,
  useFinanceSummary,
  type CashFlow,
  type FinanceSummary,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { EXPENSE_HINT, useExpenses, type Expense } from './expenses.ts'
import { householdMonthly, type HouseholdMonthly } from './household.ts'
import { chargeMonths } from './pro.ts'
import { useYear } from './useYear.ts'

type Cash = Extract<CashFlow, { available: true }>

const lower = (month: number) => MONTHS[month - 1].toLowerCase()

const link = (to: string, label: string) => (
  <Anchor component={Link} to={to} size="xs">
    {label}
  </Anchor>
)
const toParameters = link('/finances/parametres', 'Paramètres des finances')

/** Montant signé, en rouge s'il est négatif. */
function Signed({ value, strong }: { value: number; strong?: boolean }) {
  return (
    <Text span size="sm" fw={strong ? 700 : undefined} c={value < -0.5 ? 'red' : undefined}>
      {value < -0.5 ? `− ${euros(-value)}` : euros(value)}
    </Text>
  )
}

function Row({
  label,
  value,
  strong,
  hint,
}: {
  label: ReactNode
  value: ReactNode
  strong?: boolean
  hint?: ReactNode
}) {
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={strong ? 700 : undefined}>
          {label}
        </Text>
        {hint && (
          <Text size="xs" c="dimmed">
            {hint}
          </Text>
        )}
      </Table.Td>
      <Table.Td ta="right" style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
        <Text size="sm" fw={strong ? 700 : undefined}>
          {value}
        </Text>
      </Table.Td>
    </Table.Tr>
  )
}

const plus = (v: number) => `+ ${euros(v)}`
const minus = (v: number) => (v < -0.5 ? `+ ${euros(-v)}` : `− ${euros(v)}`)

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

/** Mois de travail : « janvier », ou « décembre 2025 » s'il est d'une autre année. */
const workMonth = (f: { year: number; month: number }, year: number) =>
  f.year === year ? lower(f.month) : `${lower(f.month)} ${f.year}`

// ---------------------------------------------------------------- Cartes

function WorkCard({ s, c, month }: { s: FinanceSummary; c: Cash | null; month: number }) {
  const r = s.revenue.months[month - 1]
  const cashed = c
    ? c.months.flatMap((m) =>
        m.receiptsFrom.filter((f) => f.year === s.year && f.month === month).map((f) => ({ ...f, in: m.month })),
      )
    : []
  const later = r.revenue - cashed.reduce((t, f) => t + f.amount, 0)
  const next = month === 12 ? `janvier ${s.year + 1}` : lower(month + 1)
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Travail du mois
      </Title>
      <Table>
        <Table.Tbody>
          <Row
            label="Jours travaillés"
            value={r.days ? decimal(r.days) : '—'}
            hint={<>Saisis dans le {link(`/finances/calendrier#mois-${month}`, 'calendrier')}</>}
          />
          <Row label="Chiffre d’affaires HT" value={r.revenue ? euros(r.revenue) : '—'} strong />
          {r.revenue > 0 && !s.selfEmployed && (
            <Row
              label="Encaissement"
              value=""
              hint={
                <>
                  Facturé le 1er {next}
                  {cashed.map((f) => `, ${euros(f.amount)} encaissés en ${lower(f.in)}`).join('')}
                  {later > 0.5 && `, ${euros(later)} encaissés en ${s.year + 1}`}.
                </>
              }
            />
          )}
        </Table.Tbody>
      </Table>
    </Card>
  )
}

function CompanyCard({ c, month }: { c: Cash; month: number }) {
  const m = c.months[month - 1]
  if (!m.active)
    return (
      <Card withBorder>
        <Title order={4} mb="xs">
          Compte de l’EURL
        </Title>
        <Text size="sm" c="dimmed">
          Compte pas encore ouvert en {lower(month)}.
        </Text>
      </Card>
    )
  const start = m.balance - m.flow
  const charges = c.charges
    .map((x) => ({ label: x.label, amount: chargeMonths(x, c.accountOpenMonth)[month - 1] }))
    .filter((x) => Math.abs(x.amount) >= 0.5)
  const own = m.pay - m.previousPay
  // Le virement solde d'abord la rémunération de N − 1, puis verse celle de l'année du mois,
  // comparée au montant lissé (basePay) : réduite pour la réserve, ou rattrapée.
  const previous = m.previousPay > 0.5
  const yearPart =
    m.payEntered || m.frozen
      ? null
      : Math.abs(own - c.basePay) < 0.5
        ? previous
          ? `${euros(own)} de ta rémunération ${c.year}, le montant lissé`
          : `Ta rémunération ${c.year}, lissée`
        : own < c.basePay
          ? own < 0.5
            ? `Rien sur ta rémunération ${c.year} : les ${euros(c.basePay)} lissés du mois sont reportés aux mois suivants, pour garder la réserve de sécurité de ${euros(c.floor)}`
            : `${euros(own)} de ta rémunération ${c.year} au lieu des ${euros(c.basePay)} lissés : ${euros(c.basePay - own)} reportés aux mois suivants, pour garder la réserve de sécurité de ${euros(c.floor)}`
          : `${euros(own)} de ta rémunération ${c.year} : les ${euros(c.basePay)} lissés, plus ${euros(own - c.basePay)} de rattrapage des mois réduits`
  const payHint = [
    m.payEntered ? 'Versement réel, saisi dans Charges et cotisations' : m.frozen ? 'Mois écoulé, figé' : null,
    previous
      ? Math.abs(m.previousPay - m.pay) < 0.5
        ? `Tout le virement solde ta rémunération ${c.year - 1}, restée due au 31 décembre`
        : `${euros(m.previousPay)} pour solder ta rémunération ${c.year - 1}, restée due au 31 décembre`
      : null,
    yearPart,
  ]
    .filter(Boolean)
    .join('. ')
  const catchUp = !c.contributions.debits && Math.abs(c.contributions.previous) > 0.5 && month >= 7 && month <= 9
  const isHint = [
    month === 5 ? `solde de l’IS ${c.year - 1}` : null,
    [3, 6, 9, 12].includes(month) && c.corporateTax.previous > 3_000 ? `acompte de l’IS ${c.year}` : null,
  ].filter(Boolean)
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Compte de l’EURL
      </Title>
      <Table>
        <Table.Tbody>
          <Row
            label={month === 1 || month === c.accountOpenMonth ? 'Solde de départ' : `Solde fin ${lower(month - 1)}`}
            value={<Signed value={start} />}
          />
          <Row
            label="Factures encaissées"
            value={m.receipts ? plus(m.receipts) : '—'}
            hint={
              m.receiptsFrom.length
                ? m.receiptsFrom.map((f) => `travail de ${workMonth(f, c.year)} ${euros(f.amount)}`).join(' · ') + ' (HT)'
                : 'Aucune facture payée ce mois-là'
            }
          />
          <Row
            label="Charges"
            value={m.charges ? minus(m.charges) : '—'}
            hint={charges.length ? charges.map((x) => `${x.label} ${euros(x.amount)}`).join(' · ') : undefined}
          />
          <Row label="Ta rémunération" value={m.pay ? minus(m.pay) : '—'} hint={payHint} />
          {m.companyPer > 0.5 && (
            <Row
              label="PER pro"
              value={minus(m.companyPer)}
              hint={m.companyPerEntered ? 'Versement réel, saisi dans Charges et cotisations' : undefined}
            />
          )}
          {m.companyLifeInsurance > 0.5 && (
            <Row
              label="Assurance vie payée par l’EURL"
              value={minus(m.companyLifeInsurance)}
              hint={m.companyLifeInsuranceEntered ? 'Versement réel, saisi dans Charges et cotisations' : undefined}
            />
          )}
          {m.dividends > 0.5 && (
            <Row
              label="Dividendes, bruts"
              value={minus(m.dividends)}
              hint={`Dont ${euros(m.dividendsReceived)} arrivés sur ton compte ; la société reverse le reste (prélèvements sociaux, acompte d’impôt)`}
            />
          )}
          <Row
            label="Cotisations URSSAF"
            value={m.contributions ? minus(m.contributions) : '—'}
            hint={
              c.contributions.debits
                ? 'Prélèvement saisi avec le taux de l’année'
                : `Cotisations de l’année, lissées${catchUp ? `, régularisation ${c.year - 1} comprise` : ''}`
            }
          />
          {Math.abs(m.corporateTax) >= 0.5 && (
            <Row
              label="Impôt sur les sociétés"
              value={minus(m.corporateTax)}
              hint={isHint.length ? isHint.join(' et ') : undefined}
            />
          )}
          <Row
            label={`Solde fin ${lower(month)}`}
            value={<Signed value={m.balance} strong />}
            strong
            hint={
              m.balance < c.floor - 0.5 ? (
                <Text span size="xs" c="orange">
                  Sous la réserve de sécurité de {euros(c.floor)}
                </Text>
              ) : c.floor > 0 ? (
                `Réserve de sécurité de ${euros(c.floor)} gardée`
              ) : undefined
            }
          />
        </Table.Tbody>
      </Table>
    </Card>
  )
}

/** Rentrées du foyer d'un mois, et ce qui va sur les livrets une fois l'épargne et les dépenses payées. */
function householdMonth(c: Cash | null, hm: HouseholdMonthly, expense: Expense | null, month: number) {
  const m = c?.months[month - 1]
  const pay = m ? Math.round(m.pay) : 0
  const dividends = m ? Math.round(m.dividendsReceived) : 0
  // Arrondi comme le Budget : rémunération et dividendes ensemble.
  const income = (m ? Math.round(m.pay + m.dividendsReceived) : 0) + hm.others
  const rest = expense ? income - hm.scheduled - expense.amount : null
  return { pay, dividends, income, rest }
}

function HouseholdCard({
  s,
  c,
  month,
  hm,
  expenses,
  need,
  budgetShown,
  exceptionalCategories,
}: {
  s: FinanceSummary
  c: Cash | null
  month: number
  hm: HouseholdMonthly | null
  expenses: (Expense | null)[]
  need: number
  budgetShown: boolean
  exceptionalCategories: string[]
}) {
  const header = (
    <Title order={4} mb="xs">
      Ton foyer
    </Title>
  )
  if (!hm)
    return (
      <Card withBorder>
        {header}
        <Text size="sm" c="dimmed">
          Foyer ou barème de l’impôt {s.year} non saisi : à compléter dans les {toParameters}.
        </Text>
      </Card>
    )
  const expense = expenses[month - 1]
  const x = householdMonth(c, hm, expense, month)
  const months = Array.from({ length: month }, (_, i) => householdMonth(c, hm, expenses[i], i + 1).rest)
  const cum = months.every((r) => r !== null) ? months.reduce<number>((t, r) => t + r!, 0) : null
  return (
    <Card withBorder>
      {header}
      <Table>
        <Table.Tbody>
          {c ? (
            <Row
              label="Rémunération reçue"
              value={plus(x.pay)}
              hint="Le virement de l’EURL ce mois-là, ci-contre"
            />
          ) : (
            <Row
              label="Rémunération reçue"
              value="—"
              hint={s.selfEmployed ? 'Entreprise individuelle : pas de virement mensuel suivi' : 'Trésorerie non calculable'}
            />
          )}
          {x.dividends > 0 && (
            <Row
              label="Dividendes reçus"
              value={plus(x.dividends)}
              hint="Prélèvements sociaux et acompte d’impôt déjà retenus"
            />
          )}
          <Row label="Revenus du conjoint" value={plus(hm.partner)} hint="Salaire net imposable de l’année, ÷ 12" />
          {hm.allowances > 0 && (
            <Row label="Allocations familiales" value={plus(hm.allowances)} hint="Montant de l’année, ÷ 12" />
          )}
          <Row
            label="Impôt sur le revenu"
            value={minus(hm.tax)}
            hint={`Prélèvement à la source : impôt sur les revenus ${s.year}, ÷ 12`}
          />
          <Row label="Rentrées du foyer" value={euros(x.income)} strong />
          {hm.scheduled > 0 && (
            <Row
              label="Épargne programmée"
              value={minus(hm.scheduled)}
              hint={`Assurances vie ${euros(hm.lifeInsurance)} · PER perso ${euros(hm.per)}, saisis avec le foyer`}
            />
          )}
          <Row
            label={expense && expense.exceptional > 0.5 ? 'Dépenses du train de vie' : 'Dépenses du foyer'}
            value={expense ? minus(expense.amount - expense.exceptional) : '—'}
            hint={
              expense ? (
                <>
                  {EXPENSE_HINT[expense.source](expense)}
                  {expense.source !== 'need' &&
                    need > 0 &&
                    ` ; revenu nécessaire pour vivre : ${euros(need)}, ${
                      expense.amount - expense.exceptional <= need
                        ? `${euros(need - expense.amount + expense.exceptional)} de marge`
                        : `${euros(expense.amount - expense.exceptional - need)} de plus`
                    }`}
                  {budgetShown && expense.source !== 'need' && <> · {link('/finances/budget', 'Budget')}</>}
                </>
              ) : (
                <>
                  Tiens le {link('/finances/budget', 'Budget')} ou fixe le revenu nécessaire pour vivre dans{' '}
                  {link('/finances/optimisation', 'Optimisation')}
                </>
              )
            }
          />
          {expense && expense.exceptional > 0.5 && (
            <Row
              label="Dépenses hors train de vie"
              value={minus(expense.exceptional)}
              hint={`Payées par l’épargne, hors du revenu nécessaire pour vivre${
                exceptionalCategories.length ? ` : ${exceptionalCategories.join(', ')}` : ''
              }`}
            />
          )}
          <Row
            label="Pour les livrets"
            value={x.rest === null ? '—' : <Signed value={x.rest} strong />}
            strong
            hint={
              x.rest === null
                ? undefined
                : (x.rest < -0.5 ? 'Pris sur les livrets ce mois-ci' : 'Ce qui reste, à placer') +
                  (cum !== null && month > 1 ? ` ; depuis janvier : ${cum < -0.5 ? '− ' : ''}${euros(Math.abs(cum))}` : '')
            }
          />
        </Table.Tbody>
      </Table>
    </Card>
  )
}

// ---------------------------------------------------------------- Page

const MONTH_OPTIONS = MONTHS.map((label, i) => ({ value: String(i + 1), label }))

/** Synthèse d'un mois donné : le travail, le compte de l'EURL, puis le foyer. */
export function MonthSummaryPage() {
  const [year] = useYear()
  const [params, setParams] = useSearchParams()
  const now = today()
  const currentYear = Number(now.slice(0, 4))
  const currentMonth = Number(now.slice(5, 7))
  const asked = Number(params.get('mois'))
  const month = Number.isInteger(asked) && asked >= 1 && asked <= 12 ? asked : year === currentYear ? currentMonth : 1
  const go = (m: number) => setParams({ mois: String(m) }, { replace: true })

  const summary = useFinanceSummary(year)
  const cash = useCashFlow(year)
  const { expenses, need, budgetShown, exceptionalCategories } = useExpenses(year)

  const status =
    year < currentYear || (year === currentYear && month < currentMonth)
      ? { color: 'gray', label: 'Écoulé' }
      : year === currentYear && month === currentMonth
        ? { color: 'blue', label: 'En cours' }
        : { color: 'teal', label: 'Prévu' }

  const header = (
    <Group justify="space-between" wrap="wrap">
      <Group gap="xs">
        <Title order={2}>Synthèse mensuelle</Title>
        <Badge color={status.color} variant="light">
          {status.label}
        </Badge>
      </Group>
      <Group gap={4} wrap="nowrap">
        <ActionIcon variant="default" aria-label="Mois précédent" disabled={month === 1} onClick={() => go(month - 1)}>
          <IconChevronLeft size={16} />
        </ActionIcon>
        <Select
          aria-label="Mois"
          data={MONTH_OPTIONS}
          value={String(month)}
          onChange={(v) => v && go(Number(v))}
          allowDeselect={false}
          w={140}
          rightSection={<Text size="xs">{year}</Text>}
        />
        <ActionIcon variant="default" aria-label="Mois suivant" disabled={month === 12} onClick={() => go(month + 1)}>
          <IconChevronRight size={16} />
        </ActionIcon>
      </Group>
    </Group>
  )

  if (summary.isPending || cash.isPending)
    return (
      <Stack>
        {header}
        <Center p="xl">
          <Loader />
        </Center>
      </Stack>
    )
  if (summary.isError) return <Stack>{header}<Alert color="red">{summary.error.message}</Alert></Stack>

  const s = summary.data
  const c = cash.data?.available ? cash.data : null
  const hm = householdMonthly(s)
  const m = c?.months[month - 1]
  const x = hm ? householdMonth(c, hm, expenses[month - 1], month) : null

  return (
    <Stack>
      {header}
      {cash.data && !cash.data.available && cash.data.reason === 'PAY' && (
        <Alert color="orange" icon={<IconInfoCircle />}>
          Charges ou taux de cotisations {year} non saisis : le compte de l’EURL et ta rémunération ne sont pas
          calculables. {toParameters}
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Stat
          label="Chiffre d’affaires du mois"
          value={euros(s.revenue.months[month - 1].revenue)}
          hint={`${decimal(s.revenue.months[month - 1].days)} jours`}
        />
        <Stat
          label={`Compte de l’EURL fin ${lower(month)}`}
          value={m?.active ? <Signed value={m.balance} /> : '—'}
        />
        <Stat
          label="Arrivé sur ton compte"
          value={m ? euros(Math.round(m.pay + m.dividendsReceived)) : '—'}
          hint={m && m.dividendsReceived > 0.5 ? 'Rémunération et dividendes' : 'Rémunération'}
        />
        <Stat
          label="Pour les livrets"
          value={x?.rest == null ? '—' : <Signed value={x.rest} />}
          hint={x?.rest == null ? undefined : x.rest < -0.5 ? 'Pris dessus' : 'À placer'}
        />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Stack>
          <WorkCard s={s} c={c} month={month} />
          {c && <CompanyCard c={c} month={month} />}
        </Stack>
        <HouseholdCard s={s} c={c} month={month} hm={hm} expenses={expenses} need={need} budgetShown={budgetShown} exceptionalCategories={exceptionalCategories} />
      </SimpleGrid>
      <Notes>
        <Note term="Compte de l’EURL">
          les montants du mois de la {link('/finances/tresorerie', 'Trésorerie')}, détaillés.
        </Note>
        <Note term="Revenus du conjoint, allocations, impôt">montants de l’année répartis sur 12 mois.</Note>
        <Note term="Pour les livrets">
          rentrées − épargne programmée − dépenses ; le même reste que la Trésorerie et, avec un budget tenu, que le{' '}
          {link('/finances/budget', 'Budget')}.
        </Note>
        <Note>
          Le plan de l’année (marge, bénéfice laissé dans l’EURL, cotisations) est dans la{' '}
          {link('/finances/annuelle', 'Synthèse annuelle')}.
        </Note>
      </Notes>
    </Stack>
  )
}
