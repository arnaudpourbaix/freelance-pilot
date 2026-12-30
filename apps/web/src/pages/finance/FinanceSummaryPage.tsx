import {
  Alert,
  Anchor,
  Badge,
  Card,
  Center,
  Group,
  Loader,
  Progress,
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
import {
  MONTHS,
  decimal,
  euros,
  percent,
  useCashFlow,
  useFinanceSummary,
  type CafPoint,
  type CashFlow,
  type CafStatus,
  type FinanceSummary,
} from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useExpenses, type Expense } from './expenses.ts'
import { HouseholdAccounts } from './HouseholdAccounts.tsx'
import { householdMonth, householdMonthly, savingsYear, scheduledYear } from './household.ts'
import { useYear } from './useYear.ts'

const STATUS: Record<CafStatus, { color: string; label: string }> = {
  OK: { color: 'teal', label: 'Sous le plafond' },
  NEAR: { color: 'orange', label: 'Proche du plafond' },
  EXCEEDED: { color: 'red', label: 'Plafond dépassé' },
}

const MISSING: Record<string, string> = {
  PAY: 'Saisis les charges et le taux de cotisations de l’année dans les paramètres : sans eux, la rémunération n’est pas calculable.',
  HOUSEHOLD: 'Renseigne le foyer (revenus du conjoint, enfants) dans les paramètres.',
  CEILINGS: 'Saisis les allocations familiales (plafonds de ressources) dans les paramètres.',
  CHILDREN: 'Pas d’allocations familiales avec moins de 2 enfants à charge.',
  TAX: 'Saisis le barème de l’impôt (abattement pour frais professionnels) dans les paramètres.',
}

const MISSING_LABEL: Record<FinanceSummary['missing'][number], string> = {
  CHARGES: 'charges de la société',
  SOCIAL: 'taux de cotisations',
  HOUSEHOLD: 'foyer',
  TAX: 'barème de l’impôt',
}

const toParameters = <Anchor component={Link} to="/finances/parametres">Paramètres des finances</Anchor>

function CafCard({ s }: { s: FinanceSummary }) {
  const caf = s.caf
  if (!caf.available) {
    return (
      <Card withBorder>
        <Title order={4}>Plafond CAF</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Revenus {s.year}, retenus pour les allocations familiales {caf.allowanceYear}.
        </Text>
        <Alert color="gray" icon={<IconInfoCircle />}>
          {MISSING[caf.reason]} {toParameters}
        </Alert>
      </Card>
    )
  }
  const { color, label } = STATUS[caf.status]
  const lost = caf.amounts && (caf.amounts.monthly[0] - caf.amounts.monthly[1]) * 12
  return (
    <Card withBorder>
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={4}>Plafond CAF</Title>
          <Text size="sm" c="dimmed">
            Revenus {s.year}, retenus pour les allocations familiales {caf.allowanceYear}
          </Text>
        </div>
        <Badge color={color} size="lg" variant="light">
          {label}
        </Badge>
      </Group>
      <Group justify="space-between" mt="md" mb={4}>
        <Text size="sm">
          Ressources du foyer projetées : <b>{euros(caf.resources)}</b>
        </Text>
        <Text size="sm">
          Plafond : <b>{euros(caf.tier1)}</b>
        </Text>
      </Group>
      <Progress
        value={Math.min(100, caf.ratio * 100)}
        color={color}
        size="xl"
        aria-label={`${percent(caf.ratio)} du plafond`}
      />
      <Text size="sm" mt="sm">
        {caf.revenueMargin === null ? (
          <>Année en entreprise individuelle : bénéfice déclaré, pas de marge à calculer.</>
        ) : caf.revenueMargin >= 0 && caf.daysMargin !== null && caf.daysMargin < 0.5 ? (
          <>
            <b>Pile au plafond</b> ({euros(caf.revenueMargin)} de chiffre d’affaires possible) : le
            moindre jour facturé en plus le dépasse. Garde une marge de sécurité dans{' '}
            <Anchor component={Link} to="/finances/optimisation" size="sm">
              Optimisation
            </Anchor>
            .
          </>
        ) : caf.revenueMargin >= 0 ? (
          <>
            Encore <b>{euros(caf.revenueMargin)}</b> de chiffre d’affaires possible
            {caf.daysMargin !== null && (
              <>
                , soit <b>{decimal(caf.daysMargin)} jours</b> à {euros(caf.tjm!)}
              </>
            )}
            .
          </>
        ) : (
          <>
            Dépassement de <b>{euros(-caf.revenueMargin)}</b> de chiffre d’affaires
            {caf.daysMargin !== null && (
              <>
                , soit <b>{decimal(-caf.daysMargin)} jours</b> de trop à {euros(caf.tjm!)}
              </>
            )}
            .
          </>
        )}
      </Text>
      {caf.amounts && (
        <Text size="sm" mt={4}>
          Allocations ({caf.children} enfants) : {euros(caf.monthly!)} par mois
          {caf.supplement ? ` (complément dégressif de ${euros(caf.supplement)} compris)` : ''}
          {caf.tier > 0
            ? `, au lieu de ${euros(caf.amounts.monthly[0])}`
            : lost
              ? ` ; au-dessus du plafond : ${euros(caf.amounts.monthly[1])}, soit ${euros(lost)} de moins par an`
              : ''}
          .
        </Text>
      )}
      {caf.tradeoff && (
        <Tradeoff t={caf.tradeoff} allowanceYear={caf.allowanceYear} tjm={caf.tjm} year={s.year} />
      )}
      <Notes mt="sm">
        <Note term="Plafond">
          celui de {caf.ceilingsYear} pour {caf.children} enfants
          {caf.ceilingsYear < caf.allowanceYear && ` (dernier connu : celui de ${caf.allowanceYear} sera revalorisé)`}.
        </Note>
        <Note term="Second plafond">{euros(caf.tier2)}.</Note>
        <Note term="Ressources">
          rémunération et revenus du conjoint, après l’abattement pour frais professionnels.
        </Note>
      </Notes>
    </Card>
  )
}

/** Bilan du dépassement du premier plafond : revenu du foyer au plafond, à la perte maximale et pour l'année. */
function Tradeoff({
  t,
  allowanceYear,
  tjm,
  year,
}: {
  t: { ceiling: CafPoint; worst: CafPoint; current: CafPoint; breakEven: number | null }
  allowanceYear: number
  tjm: number | null
  year: number
}) {
  const cols: { label: string; p: CafPoint }[] = [
    { label: 'Au plafond', p: t.ceiling },
    ...(t.breakEven !== null ? [{ label: 'Perte maximale', p: t.worst }] : []),
    { label: `Ton année ${year}`, p: t.current },
  ]
  const diff = (p: CafPoint) => {
    const raw = p.net - t.ceiling.net
    const d = Math.abs(raw) < 1 ? 0 : Math.round(raw)
    return d === 0 ? '—' : `${d > 0 ? '+ ' : '− '}${euros(Math.abs(d))}`
  }
  const loss = Math.round(t.ceiling.net - t.worst.net)
  const days = (revenue: number) =>
    tjm ? `, soit ${decimal(Math.ceil(((revenue - t.ceiling.revenue) / tjm) * 2) / 2)} jours de plus qu’au plafond à ${euros(tjm)}` : ''
  const lines: { label: string; value: (p: CafPoint) => string; strong?: boolean }[] = [
    { label: 'Chiffre d’affaires', value: (p) => euros(p.revenue) },
    { label: 'Rémunération nette', value: (p) => euros(p.remuneration) },
    { label: `Impôt sur les revenus ${year}`, value: (p) => `− ${euros(p.tax)}` },
    { label: `Allocations ${allowanceYear} (par an)`, value: (p) => `+ ${euros(p.allowances)}` },
    { label: 'Revenu du foyer', value: (p) => euros(p.net), strong: true },
    { label: 'Écart avec le plafond', value: diff, strong: true },
  ]
  return (
    <>
      <Title order={5} mt="lg">
        Dépasser le plafond : combien ça rapporte ?
      </Title>
      <Table mt={4} fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {cols.map((c) => (
              <Table.Th key={c.label} ta="right">
                {c.label}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {lines.map((l) => (
            <Table.Tr key={l.label}>
              <Table.Td fw={l.strong ? 700 : undefined}>{l.label}</Table.Td>
              {cols.map((c) => (
                <Table.Td key={c.label} ta="right" fw={l.strong ? 700 : undefined} style={{ whiteSpace: 'nowrap' }}>
                  {l.value(c.p)}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="sm" mt="xs">
        {t.breakEven === null ? (
          <>
            Le complément dégressif compense : dépasser le plafond ne fait pas baisser le revenu
            du foyer.
          </>
        ) : (
          <>
            Entre <b>{euros(t.ceiling.revenue)}</b> et <b>{euros(t.breakEven)}</b> de chiffre
            d’affaires, le foyer gagne moins qu’au plafond (jusqu’à <b>{euros(loss)}</b> de moins
            par an, à {euros(t.worst.revenue)}). Dépasser n’est rentable qu’au-delà de{' '}
            <b>{euros(t.breakEven)}</b>
            {days(t.breakEven)}.
          </>
        )}
      </Text>
      <Notes mt={4}>
        <Note term="Revenu du foyer">
          rémunération + conjoint − impôt {year} + allocations {allowanceYear}, perçues deux ans plus tard.
        </Note>
        <Note term="Juste au-dessus du plafond">
          le complément dégressif retire 1 € d’allocations par euro de ressources, jusqu’à la moitié du taux plein.
        </Note>
        <Note term="PER perso">baisse l’impôt, pas les ressources retenues par la CAF.</Note>
        <Note term="PER pro">payé par l’EURL, il baisse les deux.</Note>
      </Notes>
    </>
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
      <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
        <Text size="sm" fw={strong ? 700 : undefined}>
          {value}
        </Text>
      </Table.Td>
    </Table.Tr>
  )
}

/** Barème officiel (impôt, CAF) pas encore publié : celui d'une année antérieure est repris. */
const provisional = (used: number | null, expected: number) =>
  used !== null && used !== expected ? (
    <Tooltip label={`Valeur ${expected} non saisie : celle de ${used} est reprise`}>
      <Badge size="xs" color="orange" variant="light" ml={6}>
        {used}
      </Badge>
    </Tooltip>
  ) : null

const ALLOWANCES_MISSING = {
  INCOME_YEAR: (y: number) =>
    `Foyer, charges ou cotisations ${y} non saisis : les allocations dépendent des revenus de ${y}`,
  CEILINGS: () => 'Allocations familiales à saisir dans les paramètres',
  AMOUNT: () => 'Montant mensuel à taux plein à saisir dans les paramètres',
  TAX: () => 'Barème de l’impôt à saisir (abattement pour frais professionnels)',
}
const TIERS = ['taux plein', 'moitié', 'quart']

/** Allocations familiales perçues dans l'année, calculées sur les ressources de N − 2. */
function AllowancesRow({ s }: { s: FinanceSummary }) {
  const a = s.allowances
  if (!a.available) {
    return (
      <Row
        label="Allocations familiales"
        value={<Text span c="dimmed" size="sm">N/A</Text>}
        hint={ALLOWANCES_MISSING[a.reason](a.incomeYear)}
      />
    )
  }
  return (
    <Row
      label={<>Allocations familiales{provisional(a.ceilingsYear, s.year)}</>}
      value={`+ ${euros(a.annual)}`}
      hint={
        a.tier === null
          ? `Moins de 2 enfants à charge : pas d’allocations`
          : `${euros(a.monthly)} par mois (${TIERS[a.tier]}` +
            (a.supplement ? `, complément dégressif ${euros(a.supplement)}` : '') +
            `), ressources ${a.incomeYear} : ${euros(a.resources!)}`
      }
    />
  )
}

const NA = (
  <Text span c="dimmed" size="sm">
    N/A
  </Text>
)

function IncomeCard({ s }: { s: FinanceSummary }) {
  const miss = (k: FinanceSummary['missing'][number]) => s.missing.includes(k)
  // Sans charges ni cotisations de l'année, rien après la marge n'est calculable.
  const pay = !miss('CHARGES') && !miss('SOCIAL')
  const household = pay && !!s.household
  const net = household && !!s.tax
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Revenus {s.year}
      </Title>
      <Table>
        <Table.Tbody>
          <Row
            label="Chiffre d’affaires HT"
            value={euros(s.revenue.total)}
            strong
            hint={`${decimal(s.revenue.done.days)} jours faits, ${decimal(s.revenue.planned.days)} prévus`}
          />
          {s.selfEmployed ? (
            <Row
              label="Bénéfice imposable (entreprise individuelle)"
              value={euros(s.remuneration)}
              strong
              hint="Déclaré dans le foyer, sans abattement de 10 % : remplace la rémunération calculée"
            />
          ) : (
          <>
          <Row
            label="Charges de la société"
            value={miss('CHARGES') ? NA : `− ${euros(s.charges.total)}`}
            hint={
              miss('CHARGES')
                ? `Charges ${s.year} non saisies`
                : s.charges.items
                    .map((c) =>
                      c.share && c.share < 100
                        ? `${c.label} ${euros((c.amount * c.share) / 100)} (${c.share} %)`
                        : `${c.label} ${euros(c.amount)}`,
                    )
                    .join(' · ')
            }
          />
          <Row label="Marge" value={miss('CHARGES') ? NA : euros(s.margin)} strong />
          {s.retained > 0 && (
            <Row
              label={`Bénéfice laissé dans la société`}
              value={`− ${euros(s.retained)}`}
              hint={
                s.taxRegime === 'IR'
                  ? `Non versé mais imposé chez toi (barème, sans abattement), avec ${euros(s.quotaLevies)} de prélèvements sociaux payés par le foyer ; il reste dans la société`
                  : `Non versé : il reste dans la société, imposé à l’IS`
              }
            />
          )}
          {s.taxRegime === 'IS' && !miss('CHARGES') && (
            <Row
              label="Impôt sur les sociétés"
              value={`− ${euros(s.corporateTax)}`}
              hint={`Payé par la société sur le bénéfice laissé : ${isRate} ; trésorerie après IS ${euros(s.treasury)}`}
            />
          )}
          <Row
            label="Cotisations sociales"
            value={pay ? `− ${euros(s.contributions)}` : NA}
            hint={
              miss('SOCIAL')
                ? `Taux ${s.year} non saisi`
                : `${percent(s.social.rate, 1)} de la rémunération nette`
            }
          />
          {s.companyPer > 0 && (
            <Row
              label="PER pro payé par l’EURL"
              value={`− ${euros(s.companyPer)}`}
              hint="Pris sur ta rémunération et déduit de tes revenus professionnels (154 bis) : hors impôt et ressources CAF"
            />
          )}
          <Row
            label={
              s.taxRegime === 'IR' && s.legalForm === 'EURL'
                ? 'Bénéfice imposable (EURL à l’IR, sans abattement de 10 %)'
                : 'Rémunération nette (avant impôt)'
            }
            value={pay ? euros(s.remuneration) : NA}
            strong
            hint={
              pay && s.companyLifeInsurance > 0
                ? `Dont ${euros(s.companyLifeInsurance)} d’assurance vie payée par l’EURL (imposable, versée à l’assureur) : ${euros(s.remunerationPaid)} sur ton compte`
                : undefined
            }
          />
          </>
          )}
          {s.dividends && (
            <Row
              label="Dividendes, nets de prélèvements sociaux"
              value={`+ ${euros(s.dividends.net)}`}
              hint={
                `${euros(s.dividends.gross)} bruts, ${euros(s.dividends.socialLevies)} de prélèvements sociaux` +
                (s.dividends.excess > 0.5
                  ? ` ; ${euros(s.dividends.excess)} au-delà du seuil de ${euros(s.dividends.threshold ?? 0)}, cotisations TNS ${euros(s.dividends.contributions)} payées par l’EURL`
                  : '') +
                (s.dividends.progressive ? ' ; imposés au barème' : ' ; prélèvement forfaitaire de 12,8 % dans l’impôt')
              }
            />
          )}
          {s.quotaShare > 0 && (
            <Row
              label="Prélèvements sociaux sur le bénéfice laissé"
              value={`− ${euros(s.quotaLevies)}`}
              hint={`SASU à l’IR : ${euros(s.quotaShare)} imposés chez toi, payés par le foyer`}
            />
          )}
          <Row
            label="Revenus du conjoint"
            value={s.household ? `+ ${euros(s.partnerNet)}` : NA}
            hint={
              !s.household
                ? `Foyer ${s.year} non saisi`
                : s.household.partnerNet === null
                  ? `Net à payer non saisi : net imposable en attendant`
                  : `Net à payer avant impôt ; ${euros(s.partnerIncome)} net imposable pour l’impôt`
            }
          />
          <Row label="Revenu du foyer avant impôt" value={household ? euros(s.householdIncome) : NA} strong />
          <Row
            label="Revenu net imposable"
            value={net ? euros(s.tax!.taxable) : NA}
            strong
            hint={
              net && s.tax
                ? `Après l’abattement de 10 % pour frais (${euros(s.tax.allowance)})` +
                  (s.household!.perSelf + s.household!.perPartner
                    ? ` et les versements PER perso (${euros(s.household!.perSelf + s.household!.perPartner)})`
                    : '') +
                  ` : ligne « Revenu imposable » de l’avis d’impôt ${s.year + 1}`
                : undefined
            }
          />
          <Row
            label={
              <>
                Impôt sur les revenus {s.year}
                {s.tax && provisional(s.tax.year, s.year)}
                <Text span size="xs" c="dimmed" display="block">
                  à comparer à l’avis d’impôt {s.year + 1}, pas à l’avis {s.year}
                </Text>
              </>
            }
            value={net ? `− ${euros(s.tax!.amount)}` : NA}
            hint={
              net && s.tax
                ? `${decimal(s.household!.taxParts)} parts` +
                  (s.tax.decote ? `, décote ${euros(s.tax.decote)} sur ${euros(s.tax.beforeDecote)}` : '') +
                  (s.tax.reductions
                    ? `, réductions ${euros(s.tax.reductions)} sur ${euros(s.tax.beforeReductions)}`
                    : '') +
                  (s.tax.dividendFlatTax ? `, dont ${euros(s.tax.dividendFlatTax)} de prélèvement forfaitaire sur les dividendes` : '')
                : miss('TAX')
                  ? `Barème des revenus ${s.year} non saisi`
                  : 'Foyer, charges et cotisations nécessaires'
            }
          />
          <AllowancesRow s={s} />
          <Row label="Revenu net du foyer" value={net ? euros(s.net) : NA} strong />
        </Table.Tbody>
      </Table>
    </Card>
  )
}

function MonthsCard({ s }: { s: FinanceSummary }) {
  const current = s.today.startsWith(String(s.year)) ? Number(s.today.slice(5, 7)) : null
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Chiffre d’affaires par mois
      </Title>
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Mois</Table.Th>
            <Table.Th ta="right">Jours</Table.Th>
            <Table.Th ta="right">CA HT</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {s.revenue.months.map((m) => (
            <Table.Tr key={m.month} fw={m.month === current ? 700 : undefined}>
              <Table.Td>
                <Anchor
                  component={Link}
                  to={`/finances/calendrier#mois-${m.month}`}
                  size="sm"
                  c="inherit"
                >
                  {MONTHS[m.month - 1]}
                </Anchor>
              </Table.Td>
              <Table.Td ta="right">{m.days ? decimal(m.days) : '—'}</Table.Td>
              <Table.Td ta="right">{m.revenue ? euros(m.revenue) : '—'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Card>
  )
}

// ---------------------------------------------------------------- Vue d'ensemble

type Cash = Extract<CashFlow, { available: true }>

const add = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
const plus = (v: number) => `+ ${euros(v)}`
const minus = (v: number) => (v < -0.5 ? `+ ${euros(-v)}` : `− ${euros(v)}`)
const signed = (v: number) => (v < -0.5 ? `− ${euros(-v)}` : euros(v))

/** L'année côté foyer : rentrées, dépenses, épargne ; null sans foyer ni impôt saisis. */
function householdYear(s: FinanceSummary, c: Cash | null, expenses: (Expense | null)[]) {
  const hm = householdMonthly(s)
  if (!hm) return null
  const months = MONTHS.map((_, i) => householdMonth(c, hm, expenses[i], i + 1))
  const known = expenses.every((e) => e !== null)
  const rest = known ? add(months.map((m) => m.rest!)) : null
  const companyPer = c ? add(c.months.map((m) => m.companyPer)) : s.companyPer
  const companyLifeInsurance = c ? add(c.months.map((m) => m.companyLifeInsurance)) : s.companyLifeInsurance
  const lifeInsurance = hm.lifeInsurance * 12
  const per = hm.per * 12
  const savings = savingsYear(hm)
  const income = add(months.map((m) => m.income))
  const saved = rest === null ? null : rest + lifeInsurance + per + savings + companyPer + companyLifeInsurance
  return {
    hm,
    pay: add(months.map((m) => m.pay)),
    dividends: add(months.map((m) => m.dividends)),
    income,
    expenses: known ? add(expenses.map((e) => e!.amount)) : null,
    exceptional: known ? add(expenses.map((e) => e!.exceptional)) : 0,
    fromNeed: expenses.some((e) => e?.source === 'need'),
    rest,
    lifeInsurance,
    per,
    savings,
    scheduled: scheduledYear(hm),
    companyPer,
    companyLifeInsurance,
    saved,
    // Part de l'épargne dans ce qui revient au foyer : rentrées et versements de l'EURL pour lui.
    rate: saved === null ? null : saved / (income + companyPer + companyLifeInsurance),
  }
}

type HouseholdYear = NonNullable<ReturnType<typeof householdYear>>

function KeyFigure({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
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

function KeyFigures({ s, y }: { s: FinanceSummary; y: HouseholdYear | null }) {
  const net = !s.missing.includes('CHARGES') && !s.missing.includes('SOCIAL') && !!s.household && !!s.tax
  return (
    <SimpleGrid cols={{ base: 2, md: 4 }}>
      <KeyFigure
        label="Chiffre d’affaires HT"
        value={euros(s.revenue.total)}
        hint={`${decimal(s.revenue.done.days + s.revenue.planned.days)} jours`}
      />
      <KeyFigure label="Revenu net du foyer" value={net ? euros(s.net) : '—'} hint="Après impôt, allocations comprises" />
      <KeyFigure
        label="Dépenses du foyer"
        value={y?.expenses == null ? '—' : euros(y.expenses)}
        hint={
          y?.expenses == null
            ? undefined
            : y.exceptional > 0.5
              ? `Dont ${euros(y.exceptional)} hors train de vie`
              : y.fromNeed
                ? 'D’après le revenu nécessaire pour vivre'
                : undefined
        }
      />
      <KeyFigure
        label="Épargne de l’année"
        value={y?.saved == null ? '—' : signed(y.saved)}
        hint={y?.rate == null ? undefined : `${percent(Math.max(0, y.rate), 0)} de ce qui revient au foyer`}
      />
    </SimpleGrid>
  )
}

const isRate = '15 % jusqu’à 42 500 €, 25 % au-delà'

/** IS de l'exercice : ce que la société garde, l'impôt et quand il se paie. */
function CompanyFigures({ s, c }: { s: FinanceSummary; c: Cash | null }) {
  if (s.taxRegime !== 'IS' || s.selfEmployed || s.missing.includes('CHARGES')) return null
  const tax = c?.corporateTax ?? null
  return (
    <SimpleGrid cols={{ base: 1, sm: 3 }}>
      <KeyFigure label="Bénéfice laissé dans l’EURL" value={euros(s.retained)} hint="Non versé, imposé à l’IS" />
      <KeyFigure
        label="Impôt sur les sociétés"
        value={euros(s.corporateTax)}
        hint={
          tax
            ? `${euros(tax.current - tax.due)} d’acomptes en ${s.year}, solde ${euros(tax.due)} le 15 mai ${s.year + 1}`
            : isRate
        }
      />
      <KeyFigure label="Trésorerie après IS" value={euros(s.treasury)} hint="Ce que l’exercice laisse dans la société" />
    </SimpleGrid>
  )
}

const budgetLink = (
  <Anchor component={Link} to="/finances/budget" size="xs">
    Budget
  </Anchor>
)

function HouseholdYearCard({ s, c, y }: { s: FinanceSummary; c: Cash | null; y: HouseholdYear | null }) {
  const header = (
    <Title order={4} mb="xs">
      Ton foyer sur l’année
    </Title>
  )
  if (!y)
    return (
      <Card withBorder>
        {header}
        <Text size="sm" c="dimmed">
          Foyer ou barème de l’impôt {s.year} non saisi : à compléter dans les {toParameters}.
        </Text>
      </Card>
    )
  const { hm } = y
  return (
    <Card withBorder>
      {header}
      <Table>
        <Table.Tbody>
          <Row
            label="Rémunération reçue"
            value={c ? plus(y.pay) : '—'}
            hint={
              c
                ? `Virements de l’EURL en ${s.year}${c.previousPay ? `, reste de ${s.year - 1} compris` : ''} (Trésorerie)`
                : s.selfEmployed
                  ? 'Entreprise individuelle : pas de virement mensuel suivi'
                  : 'Trésorerie non calculable'
            }
          />
          {y.dividends > 0 && (
            <Row label="Dividendes reçus" value={plus(y.dividends)} hint="Prélèvements sociaux et acompte d’impôt retenus" />
          )}
          <Row label="Revenus du conjoint" value={plus(hm.partner * 12)} />
          {hm.allowances > 0 && <Row label="Allocations familiales" value={plus(hm.allowances * 12)} />}
          <Row label="Impôt sur le revenu" value={minus(hm.tax * 12)} hint="Prélèvement à la source" />
          <Row label="Rentrées du foyer" value={euros(y.income)} strong />
          {y.scheduled > 0 && (
            <Row
              label="Épargne programmée"
              value={minus(y.scheduled)}
              hint={`Assurances vie ${euros(y.lifeInsurance)} · PER perso ${euros(y.per)}${
                y.savings > 0 ? ` · livrets ${euros(y.savings)}` : ''
              }`}
            />
          )}
          <Row
            label={y.exceptional > 0.5 ? 'Dépenses du train de vie' : 'Dépenses du foyer'}
            value={y.expenses === null ? '—' : minus(y.expenses - y.exceptional)}
            hint={
              y.expenses === null ? (
                <>Tiens le {budgetLink} ou fixe le revenu nécessaire pour vivre dans Optimisation</>
              ) : y.fromNeed ? (
                'Revenu nécessaire pour vivre × 12 (pas de budget tenu)'
              ) : (
                <>Estimé du {budgetLink} : réel des relevés, prévu ensuite</>
              )
            }
          />
          {y.exceptional > 0.5 && (
            <Row label="Dépenses hors train de vie" value={minus(y.exceptional)} hint="Payées par l’épargne" />
          )}
          <Row
            label="Reste de l’année"
            value={y.rest === null ? '—' : signed(y.rest)}
            strong
            hint={
              y.rest !== null && y.rest < -0.5
                ? 'Pris sur le compte courant sur l’année'
                : 'Ce qui reste sur le compte courant ; le reste fin décembre du Budget'
            }
          />
        </Table.Tbody>
      </Table>
    </Card>
  )
}

function SavingsCard({ s, y }: { s: FinanceSummary; y: HouseholdYear | null }) {
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Épargne de l’année
      </Title>
      {!y ? (
        <Text size="sm" c="dimmed">
          Foyer ou barème de l’impôt {s.year} non saisi.
        </Text>
      ) : (
        <Table>
          <Table.Tbody>
            <Row
              label="Reste de l’année"
              value={y.rest === null ? '—' : signed(y.rest)}
              hint="Ce qui reste sur le compte courant une fois tout payé"
            />
            {y.savings > 0 && <Row label="Livrets" value={euros(y.savings)} hint="Versements programmés du foyer" />}
            {y.lifeInsurance > 0 && <Row label="Assurances vie" value={euros(y.lifeInsurance)} hint="Épargne programmée du foyer" />}
            {y.per > 0 && <Row label="PER perso" value={euros(y.per)} hint="Épargne programmée du foyer" />}
            {y.companyPer > 0.5 && <Row label="PER pro" value={euros(y.companyPer)} hint="Payé par l’EURL, pris sur ta rémunération" />}
            {y.companyLifeInsurance > 0.5 && (
              <Row label="Assurance vie payée par l’EURL" value={euros(y.companyLifeInsurance)} hint="Prise sur ta rémunération" />
            )}
            <Row
              label="Épargne de l’année"
              value={y.saved === null ? '—' : signed(y.saved)}
              strong
              hint={
                y.rate === null
                  ? 'Dépenses inconnues : tiens le Budget ou fixe le revenu nécessaire pour vivre'
                  : `${percent(Math.max(0, y.rate), 1)} de ce qui revient au foyer (rentrées, PER pro et assurance vie de l’EURL)`
              }
            />
            {s.retained > 0.5 && (
              <Row
                label="Bénéfice laissé dans la société"
                value={euros(s.retained)}
                hint="À part : il reste dans l’EURL, il n’est pas à toi directement"
              />
            )}
          </Table.Tbody>
        </Table>
      )}
    </Card>
  )
}

function YearOverview({ s, c, expenses }: { s: FinanceSummary; c: Cash | null; expenses: (Expense | null)[] }) {
  const y = householdYear(s, c, expenses)
  return (
    <>
      <KeyFigures s={s} y={y} />
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <HouseholdYearCard s={s} c={c} y={y} />
        <SavingsCard s={s} y={y} />
      </SimpleGrid>
      <HouseholdAccounts s={s} c={c} expenses={expenses} />
    </>
  )
}

export type SummaryView = 'year' | 'caf'

const VIEW_TITLE: Record<SummaryView, string> = {
  year: 'Synthèse annuelle',
  caf: 'Plafond CAF',
}

/** Synthèse des finances de l'année choisie : l'année détaillée ou le plafond CAF. */
export function FinanceSummaryPage({ view }: { view: SummaryView }) {
  const [year] = useYear()
  const { data, isPending, isError, error } = useFinanceSummary(year)
  const cash = useCashFlow(year)
  const { expenses } = useExpenses(year)
  const c = cash.data?.available ? cash.data : null

  return (
    <Stack>
      <Title order={2}>
        {VIEW_TITLE[view]} {year}
      </Title>
      {isPending || (view === 'year' && cash.isPending) ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          {data.missing.length > 0 && (
            <Alert color="orange" icon={<IconInfoCircle />}>
              Valeurs {year} non saisies : {data.missing.map((k) => MISSING_LABEL[k]).join(', ')}.
              Rien n’est repris d’une autre année : les montants qui en dépendent restent à N/A.{' '}
              {toParameters}
            </Alert>
          )}
          {view === 'year' && (
            <>
              <YearOverview s={data} c={c} expenses={expenses} />
              <Title order={3} mt="md">
                Entreprise et impôt
              </Title>
              <CompanyFigures s={data} c={c} />
              <SimpleGrid cols={{ base: 1, md: 2 }}>
                <IncomeCard s={data} />
                <MonthsCard s={data} />
              </SimpleGrid>
              <Notes>
                <Note term="Jours prévus">
                  jours ouvrés des missions, hors congés saisis dans le{' '}
                  <Anchor component={Link} to="/finances/calendrier" size="xs">
                    calendrier
                  </Anchor>
                  .
                </Note>
                <Note term="Marge">
                  hors bénéfice laissé dans l’EURL (entreprise), toute la marge est versée en rémunération, sans
                  dividendes.
                </Note>
              </Notes>
            </>
          )}
          {view === 'caf' && <CafCard s={data} />}
        </>
      )}
    </Stack>
  )
}
