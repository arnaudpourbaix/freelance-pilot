import {
  ActionIcon,
  Alert,
  Anchor,
  Autocomplete,
  Box,
  Button,
  Card,
  Center,
  Checkbox,
  CloseButton,
  Collapse,
  Group,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
  Badge,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import {
  IconArrowsRight,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
  IconSearch,
  IconSortAscendingLetters,
  IconTrash,
} from '@tabler/icons-react'
import { memo, useCallback, useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Note, Notes } from '../../components/Notes.tsx'
import {
  MONTHS,
  useBankMonth,
  useBudget,
  useBudgetMutations,
  useCashFlow,
  useFinanceSummary,
  type BankTransaction,
  type Budget,
  type BudgetLine,
  type BudgetLineInput,
  type BudgetMonth,
  type BudgetRhythm,
  type CashFlow,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { CashModal, TransactionList } from './bank.tsx'
import { OUTSIDE, TO_CLASSIFY, useCategories } from './categories.ts'
import { CategoryDonut } from './CategoryDonut.tsx'
import { useGoals } from './goals.ts'
import { householdMonthly, type HouseholdMonthly } from './household.ts'
import { useCanWrite } from '../../sharing.ts'
import { useUnsavedChanges } from '../../unsaved.ts'
import { useYear } from './useYear.ts'

const SHORT = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']

const round2 = (x: number) => Math.max(0, Math.round(x * 100) / 100)
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
const num = (v: string | number) => (typeof v === 'number' ? v : Number(String(v).replace(',', '.')) || 0)

/** 1 234 € ou 37,50 € : les centimes seulement s'il y en a. */
const money = (n: number) => {
  const cents = Math.abs(Math.round(n * 100)) % 100 !== 0
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })} €`
}

/** Total arrondi à l'euro supérieur (en valeur absolue), plus lisible : 2 655,50 € → 2 656 €. */
const total = (n: number) => {
  const c = Math.round(Math.abs(n) * 100) / 100
  return money(Math.sign(n) * Math.ceil(c))
}

/** Nombre de lundis d'un mois (1 à 12) : une semaine compte dans le mois de son lundi. */
function mondays(year: number, month: number) {
  const dow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const first = 1 + ((8 - dow) % 7)
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Math.floor((days - first) / 7) + 1
}

const toParameters = (
  <Anchor component={Link} to="/finances/parametres" inherit>
    Paramètres des finances
  </Anchor>
)
const toOptimization = (
  <Anchor component={Link} to="/finances/optimisation" inherit>
    Optimisation
  </Anchor>
)

/** Montant signé, en rouge s'il est négatif ; « — » s'il manque. */
function Signed({ value, strong }: { value: number | null; strong?: boolean }) {
  if (value === null)
    return (
      <Text span inherit c="dimmed">
        —
      </Text>
    )
  return (
    <Text
      span
      inherit
      fw={strong ? 700 : undefined}
      c={value < -0.5 ? 'red' : undefined}
      style={{ whiteSpace: 'nowrap' }}
    >
      {value < -0.5 ? `− ${total(-value)}` : total(value)}
    </Text>
  )
}

// ---------------------------------------------------------------- Rentrées et reste

type Income = {
  /** Rémunération versée ce mois-là (Trésorerie) ; null : non calculable. */
  pay: (number | null)[]
  household: HouseholdMonthly | null
  /** Ce qui manque pour calculer les rentrées, à afficher. */
  missing: ReactNode[]
}

const PAY_MISSING: Record<Extract<CashFlow, { available: false }>['reason'], ReactNode> = {
  SELF_EMPLOYED: 'Année en entreprise individuelle : pas de rémunération versée mois par mois.',
  PAY: (
    <>Rémunération non calculable : saisis les charges et le taux de cotisations de l’année dans les {toParameters}.</>
  ),
}

/** Rentrées du foyer mois par mois : rémunération de la Trésorerie et autres revenus. */
function useIncome(year: number): Income | null {
  const cash = useCashFlow(year)
  const summary = useFinanceSummary(year)
  if (cash.isPending || summary.isPending) return null
  const missing: ReactNode[] = []
  let pay: (number | null)[] = Array<number | null>(12).fill(null)
  // Rémunération et dividendes (nets de ce que la société retient) arrivés sur ton compte.
  if (cash.data?.available) pay = cash.data.months.map((m) => Math.round(m.pay + m.dividendsReceived))
  else if (cash.data) missing.push(PAY_MISSING[cash.data.reason])
  else missing.push('Trésorerie indisponible : rémunération inconnue.')
  const household = summary.data ? householdMonthly(summary.data) : null
  if (!household) missing.push(<>Foyer ou impôt de l’année non saisi : à compléter dans les {toParameters}.</>)
  return { pay, household, missing }
}

type MonthResult = {
  month: number
  planned: number
  actual: number
  estimated: number
  /** Dépenses estimées des catégories exceptionnelles (financées par l'épargne), et le reste. */
  exceptional: number
  ordinary: number
  income: number | null
  /** Rentrées − dépenses estimées − épargne programmée : ce qui va sur les livrets. */
  rest: number | null
  cum: number | null
  /** Nécessaire pour vivre − dépenses ordinaires estimées ; null sans nécessaire saisi. */
  gap: number | null
  gapCum: number | null
}

/**
 * Reste de chaque mois et écart au nécessaire pour vivre, avec leurs cumuls depuis janvier.
 * Reste null dès qu'une rentrée manque ; écart null sans nécessaire (need ≤ 0).
 */
function results(budget: Budget, income: Income | null, need: number): MonthResult[] {
  const h = income?.household ?? null
  let cum: number | null = 0
  let gapCum = 0
  return budget.totals.map((t, i) => {
    const pay = income?.pay[i] ?? null
    const inc = pay !== null && h ? pay + h.others : null
    const rest = inc !== null && h ? inc - t.estimated - h.scheduled : null
    cum = cum !== null && rest !== null ? cum + rest : null
    // Les dépenses exceptionnelles sont payées par l'épargne : hors du nécessaire pour vivre.
    const exceptional = budget.exceptionalTotals[i]?.estimated ?? 0
    const ordinary = t.estimated - exceptional
    const gap = need > 0 ? need - ordinary : null
    gapCum += gap ?? 0
    return { ...t, exceptional, ordinary, income: inc, rest, cum, gap, gapCum: gap === null ? null : gapCum }
  })
}

/** Ce qui manque pour les rentrées, avec le lien vers les paramètres. */
function MissingIncome({ income }: { income: Income | null }) {
  if (!income?.missing.length) return null
  return (
    <Alert color="gray" p="xs">
      <Notes size="sm" c="inherit">
        {income.missing.map((m, i) => (
          <Note key={i}>{m}</Note>
        ))}
        <Note>Le budget reste utilisable : ce qui en dépend s’affiche « — ».</Note>
      </Notes>
    </Alert>
  )
}

// ---------------------------------------------------------------- Filtre des lignes

/** Catégories choisies (aucune : toutes) et texte cherché dans le libellé. */
type LineFilter = { categories: string[]; search: string }
const NO_FILTER: LineFilter = { categories: [], search: '' }
const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
const filtered = (f: LineFilter) => f.categories.length > 0 || f.search.trim() !== ''
/** Ligne gardée par le filtre : catégorie choisie, et libellé qui contient le texte cherché. */
const matches = (f: LineFilter, l: { label: string; category: string }) =>
  (f.categories.length === 0 || f.categories.includes(l.category)) && fold(l.label).includes(fold(f.search))

/** Marque des catégories hors train de vie : payées par l'épargne, hors du revenu nécessaire pour vivre. */
const OFF_LIVING = 'hors train de vie'
const EMPTY: string[] = []

function OffLivingBadge() {
  return (
    <Tooltip label="Payée par l’épargne : ne compte pas face au revenu nécessaire pour vivre">
      <Badge size="xs" variant="light" color="grape" style={{ flexShrink: 0 }}>
        {OFF_LIVING}
      </Badge>
    </Tooltip>
  )
}

/** Option d'une liste de catégories, marquée si elle est hors train de vie. */
const categoryOption = (offLiving: string[]) =>
  function CategoryOption({ option }: { option: { value: string } }) {
    return (
      <Group gap={6} wrap="nowrap" justify="space-between" w="100%">
        <span>{option.value}</span>
        {offLiving.includes(option.value) && (
          <Text span size="xs" c="grape">
            {OFF_LIVING}
          </Text>
        )}
      </Group>
    )
  }

function FilterBar({
  filter,
  onChange,
  used,
  offLiving,
}: {
  filter: LineFilter
  onChange: (f: LineFilter) => void
  used: string[]
  offLiving: string[]
}) {
  return (
    <Group gap="xs" align="flex-end" wrap="wrap">
      <MultiSelect
        aria-label="Catégories"
        placeholder={filter.categories.length ? undefined : 'Toutes les catégories'}
        data={used}
        renderOption={categoryOption(offLiving)}
        value={filter.categories}
        onChange={(categories) => onChange({ ...filter, categories })}
        clearable
        searchable
        style={{ flex: '1 1 220px' }}
      />
      <TextInput
        aria-label="Rechercher une dépense"
        placeholder="Rechercher une dépense"
        leftSection={<IconSearch size={16} />}
        value={filter.search}
        onChange={(e) => onChange({ ...filter, search: e.currentTarget.value })}
        rightSection={
          filter.search ? (
            <CloseButton
              size="sm"
              aria-label="Effacer la recherche"
              onClick={() => onChange({ ...filter, search: '' })}
            />
          ) : undefined
        }
        style={{ flex: '1 1 220px' }}
      />
    </Group>
  )
}

// ---------------------------------------------------------------- Vue du mois

/**
 * Écart au prévu ; rouge si dépassé. entered : le mois a des opérations importées ; inProgress :
 * c'est le mois de la dernière, pas encore fini : on montre ce qui reste du prévu.
 */
function Gap({
  planned,
  actual,
  estimated,
  entered,
  inProgress,
}: {
  planned: number
  actual: number
  estimated: number
  entered: boolean
  inProgress: boolean
}) {
  if (!entered)
    return (
      <Text size="sm" c="dimmed">
        Pas encore de réel
      </Text>
    )
  const gap = Math.round(((inProgress ? actual : estimated) - planned) * 100) / 100
  if (inProgress && gap <= 0)
    return (
      <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
        {gap < 0 ? `reste ${money(-gap)}` : 'Comme prévu'}
      </Text>
    )
  return (
    <Text size="sm" c={gap > 0 ? 'red' : gap < 0 ? 'teal' : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>
      {gap > 0 ? `+ ${money(gap)} dépassés` : gap < 0 ? `${money(-gap)} économisés` : 'Comme prévu'}
    </Text>
  )
}

type CategoryGroup = {
  category: string
  m: BudgetMonth
  lines: BudgetLine[]
  ops: BankTransaction[]
}

/** Carte d'une catégorie : réel des opérations / prévu des lignes, et ses opérations. */
function CategoryMonthCard({
  g,
  month,
  entered,
  inProgress,
  categories,
  exceptional,
}: {
  g: CategoryGroup
  month: number
  entered: boolean
  inProgress: boolean
  categories: string[]
  exceptional: boolean
}) {
  const [open, setOpen] = useState(false)
  const toClassify = g.category === TO_CLASSIFY
  const canClassify = useCanWrite('operations')
  return (
    <Card withBorder pb={open ? 0 : undefined}>
      <Group justify="space-between" wrap="nowrap" align="baseline">
        <Group gap={6} wrap="nowrap">
          <Title order={5} c={toClassify ? 'orange' : undefined}>
            {g.category}
          </Title>
          {exceptional && <OffLivingBadge />}
        </Group>
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          {entered || g.m.actual > 0 ? `${total(g.m.actual)} / ` : ''}
          {total(g.m.planned)}
        </Text>
      </Group>
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs" mt={4}>
        {g.ops.length > 0 ? (
          <Anchor component="button" type="button" size="sm" onClick={() => setOpen(!open)}>
            {g.ops.length} opération{g.ops.length > 1 ? 's' : ''}
          </Anchor>
        ) : (
          <Text size="sm" c="dimmed">
            Aucune opération
          </Text>
        )}
        {toClassify ? (
          canClassify && (
            <Anchor component={Link} to="/finances/operations" size="sm">
              Classer
            </Anchor>
          )
        ) : (
          <Gap
            planned={g.m.planned}
            actual={g.m.actual}
            estimated={g.m.estimated}
            entered={entered}
            inProgress={inProgress}
          />
        )}
      </Group>
      {g.lines.length > 0 && (
        <Notes mt={6}>
          {g.lines.map((l) => {
            const m = l.months[month - 1]
            return (
              <span key={l.id}>
                {l.label} : prévu {money(m.planned)}
                {l.rhythm === 'WEEK' && ` (${m.periods.length} × ${money(l.amounts[month - 1])})`}
              </span>
            )
          })}
        </Notes>
      )}
      <Collapse expanded={open}>
        <Box mt="xs">
          <TransactionList transactions={g.ops} categories={categories} />
        </Box>
      </Collapse>
    </Card>
  )
}

function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} size="lg">
        {value}
      </Text>
      {children}
    </div>
  )
}

function OneOffModal({
  opened,
  onClose,
  year,
  month,
  categories,
}: {
  opened: boolean
  onClose: () => void
  year: number
  month: number
  categories: string[]
}) {
  const { addOneOff } = useBudgetMutations(year)
  const [label, setLabel] = useState('')
  const [category, setCategory] = useState('Divers')
  const [amount, setAmount] = useState<string | number>('')
  const valid = label.trim() !== '' && category.trim() !== '' && amount !== ''
  const close = () => {
    setLabel('')
    setAmount('')
    onClose()
  }
  return (
    <Modal
      opened={opened}
      onClose={close}
      title={`Dépense ponctuelle prévue, ${MONTHS[month - 1].toLowerCase()} ${year}`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          addOneOff.mutate(
            {
              label: label.trim(),
              category: category.trim(),
              month,
              amount: round2(num(amount)),
              // Le réel vient des opérations du compte : la dépense est seulement prévue.
              paid: false,
            },
            {
              onSuccess: close,
              onError: (err) => notifications.show({ color: 'red', message: err.message }),
            },
          )
        }}
      >
        <Stack>
          <TextInput
            label="Libellé"
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
            maxLength={80}
            data-autofocus
            required
          />
          <Autocomplete
            label="Catégorie"
            data={categories}
            value={category}
            onChange={setCategory}
            maxLength={40}
            required
          />
          <NumberInput
            label="Montant"
            inputMode="decimal"
            value={amount}
            onChange={setAmount}
            min={0}
            allowNegative={false}
            decimalScale={2}
            decimalSeparator=","
            thousandSeparator=" "
            rightSection={
              <Text size="xs" c="dimmed">
                €
              </Text>
            }
            required
          />
          <Text size="xs" c="dimmed">
            Dépense prévue, non récurrente, sur ce seul mois ; son réel vient des opérations du compte.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={!valid} loading={addOneOff.isPending}>
              Ajouter
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function MonthView({
  budget,
  income,
  categories,
  filter,
}: {
  budget: Budget
  income: Income | null
  categories: string[]
  filter: LineFilter
}) {
  const year = budget.year
  const now = today()
  const [month, setMonth] = useState(Number(now.slice(0, 4)) === year ? Number(now.slice(5, 7)) : 1)
  const [adding, setAdding] = useState(false)
  const [cash, setCash] = useState(false)
  const canWrite = useCanWrite('budget')
  const canWriteOperations = useCanWrite('operations')
  const [goals] = useGoals()
  const ops = useBankMonth(year, month)
  const r = results(budget, income, goals.need)[month - 1]
  const h = income?.household ?? null
  const pay = income?.pay[month - 1] ?? null
  // Mois couverts par les relevés importés : jusqu'à celui de la dernière opération.
  const lastYear = budget.lastDay ? Number(budget.lastDay.slice(0, 4)) : 0
  const lastMonth = lastYear > year ? 12 : lastYear === year ? Number(budget.lastDay!.slice(5, 7)) : 0
  const entered = month <= lastMonth
  // Lignes du mois : les récurrentes toujours, les ponctuelles seulement là où elles comptent.
  const ofMonth = budget.lines.filter((l) => l.recurring || l.months[month - 1].planned > 0)
  const txs = (ops.data?.transactions ?? []).filter((t) => t.category !== OUTSIDE)
  const search = fold(filter.search)
  const names = [
    ...new Set([
      ...budget.byCategory.filter((c) => c.category === TO_CLASSIFY).map((c) => c.category),
      ...ofMonth.map((l) => l.category),
      ...budget.byCategory.map((c) => c.category),
      ...txs.map((t) => t.category ?? TO_CLASSIFY),
    ]),
  ]
  const all: CategoryGroup[] = names.map((category) => ({
    category,
    m: budget.byCategory.find((c) => c.category === category)?.months[month - 1] ?? {
      month,
      planned: 0,
      actual: 0,
      estimated: 0,
    },
    lines: ofMonth.filter((l) => l.category === category),
    ops: txs.filter((t) => (t.category ?? TO_CLASSIFY) === category),
  }))
  const ofThisMonth = all.filter((g) => g.m.planned > 0 || g.m.actual > 0 || g.ops.length > 0 || g.lines.length > 0)
  const groups = ofThisMonth
    .filter((g) => filter.categories.length === 0 || filter.categories.includes(g.category))
    .map((g) =>
      search
        ? {
            ...g,
            lines: g.lines.filter((l) => fold(l.label).includes(search)),
            ops: g.ops.filter((t) => fold(`${t.merchant} ${t.label} ${t.memo}`).includes(search)),
          }
        : g,
    )
    .filter((g) => !search || g.lines.length > 0 || g.ops.length > 0)

  return (
    <Stack>
      <Group justify="space-between" wrap="nowrap">
        <ActionIcon
          variant="default"
          size="lg"
          aria-label="Mois précédent"
          disabled={month === 1}
          onClick={() => setMonth(month - 1)}
        >
          <IconChevronLeft size={18} />
        </ActionIcon>
        <Title order={3} ta="center">
          {MONTHS[month - 1]} {year}
        </Title>
        <ActionIcon
          variant="default"
          size="lg"
          aria-label="Mois suivant"
          disabled={month === 12}
          onClick={() => setMonth(month + 1)}
        >
          <IconChevronRight size={18} />
        </ActionIcon>
      </Group>

      <Card withBorder>
        <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="md" verticalSpacing="sm">
          <Stat label="Rentrées" value={<Signed value={r.income} />}>
            <Notes>
              <span>Rémunération {pay === null ? '—' : money(pay)}</span>
              {h && (
                <>
                  <span>Conjoint {money(h.partner)}</span>
                  <span>Allocations {money(h.allowances)}</span>
                  <span>Impôt − {money(h.tax)}</span>
                </>
              )}
            </Notes>
          </Stat>
          <Stat label="Dépenses prévues" value={total(r.planned)} />
          <Stat label="Dépenses réelles" value={total(r.actual)}>
            <Text size="xs" c="dimmed">
              estimé {total(r.estimated)}
              {r.exceptional > 0 && (
                <>
                  <br />
                  dont hors train de vie {total(r.exceptional)}
                </>
              )}
            </Text>
          </Stat>
          <Stat label="Épargne programmée" value={h ? money(h.scheduled) : '—'}>
            {h && (
              <Notes>
                <span>Assurances vie {money(h.lifeInsurance)}</span>
                <span>PER perso {money(h.per)}</span>
              </Notes>
            )}
          </Stat>
          <Stat label="Écart au nécessaire" value={<Signed value={r.gap} />}>
            <Text size="xs" c="dimmed">
              {goals.need > 0 ? (
                <>
                  depuis janvier : <Signed value={r.gapCum} />
                  <br />
                  nécessaire {money(goals.need)}
                </>
              ) : (
                <>à saisir dans {toOptimization}</>
              )}
            </Text>
          </Stat>
          <Stat label="Reste, vers les livrets" value={<Signed value={r.rest} />}>
            <Text size="xs" c="dimmed">
              {r.exceptional > 0 && r.rest !== null && (
                <>
                  train de vie <Signed value={r.rest + r.exceptional} />, hors train de vie − {total(r.exceptional)}
                  <br />
                </>
              )}
              depuis janvier : <Signed value={r.cum} />
            </Text>
          </Stat>
        </SimpleGrid>
      </Card>
      <MissingIncome income={income} />

      {!budget.lastDay ? (
        <Alert color="gray" p="xs">
          <Text size="sm">
            Le réel vient des relevés du compte commun : importe-les dans{' '}
            <Anchor component={Link} to="/finances/operations" inherit>
              Opérations
            </Anchor>
            . D’ici là, l’estimé est le prévu.
          </Text>
        </Alert>
      ) : (
        budget.toClassify > 0 && (
          <Alert color="orange" p="xs">
            <Text size="sm">
              {budget.toClassify} opération{budget.toClassify > 1 ? 's' : ''} à classer : en attendant, elles comptent
              dans « {TO_CLASSIFY} ».{' '}
              <Anchor component={Link} to="/finances/operations" inherit>
                Les classer
              </Anchor>
            </Text>
          </Alert>
        )
      )}
      <Group justify="space-between">
        <Title order={4}>Dépenses</Title>
        <Group gap="xs">
          {canWriteOperations && (
            <Button leftSection={<IconPlus size={16} />} variant="light" onClick={() => setCash(true)}>
              Dépense en espèces
            </Button>
          )}
          {canWrite && (
            <Button leftSection={<IconPlus size={16} />} variant="default" onClick={() => setAdding(true)}>
              Dépense ponctuelle prévue
            </Button>
          )}
        </Group>
      </Group>
      {groups.length === 0 ? (
        <Text c="dimmed" size="sm">
          {ofThisMonth.length > 0
            ? 'Aucune dépense de ce mois ne correspond au filtre.'
            : 'Aucune dépense ce mois-ci. Prévois-les dans la vue Année, ou ajoute une dépense ponctuelle.'}
        </Text>
      ) : (
        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
          {groups.map((g) => (
            <CategoryMonthCard
              key={g.category}
              g={g}
              month={month}
              entered={entered}
              inProgress={month === lastMonth && lastYear === year}
              categories={categories}
              exceptional={budget.exceptional.includes(g.category)}
            />
          ))}
        </SimpleGrid>
      )}
      <Notes>
        <Note term="Réel">
          opérations du compte importées dans Opérations, par catégorie ; un remboursement réduit sa catégorie, les
          opérations hors budget ne comptent pas.
        </Note>
        <Note term="Estimé">
          réel des mois couverts par les relevés ; pour le mois de la dernière opération, le plus grand du réel et du
          prévu ; ensuite, le prévu.
        </Note>
        <Note term="À la semaine">une semaine compte dans le mois de son lundi : un mois en a 4 ou 5.</Note>
        <Note term="Rentrées">
          rémunération et dividendes versés ce mois-là (Trésorerie), salaire du conjoint et allocations, moins l’impôt prélevé à la
          source, déjà retiré ici.
        </Note>
        <Note term="Épargne programmée">
          assurances vie et PER perso, saisis avec le foyer dans les {toParameters} : inutile de les compter en
          dépenses.
        </Note>
        <Note term="Écart au nécessaire">
          revenu nécessaire pour vivre d’{toOptimization} − dépenses estimées, hors catégories « hors train de vie » ;
          positif, tu dépenses moins que prévu.
        </Note>
        <Note term="Reste">
          ce qui va sur les livrets : rentrées − dépenses estimées − épargne programmée. Les dépenses hors train de vie
          (vacances, gros achats : catégories marquées dans les {toParameters}) y sont prises.
        </Note>
      </Notes>
      <OneOffModal opened={adding} onClose={() => setAdding(false)} year={year} month={month} categories={categories} />
      <CashModal
        opened={cash}
        onClose={() => setCash(false)}
        categories={categories}
        defaultDate={
          now.slice(0, 7) === `${year}-${String(month).padStart(2, '0')}`
            ? now
            : `${year}-${String(month).padStart(2, '0')}-01`
        }
      />
    </Stack>
  )
}

// ---------------------------------------------------------------- Vue de l'année

type Row = BudgetLineInput & { key: number; hasActuals: boolean }
let nextKey = 1
const toRow = (l: BudgetLine): Row => ({
  key: nextKey++,
  id: l.id,
  label: l.label,
  category: l.category,
  rhythm: l.rhythm,
  recurring: l.recurring,
  amounts: [...l.amounts],
  hasActuals: l.hasActuals,
})

/** Prévu d'un mois pour une ligne de la grille (montant par semaine × lundis). */
const plannedOf = (r: Row, year: number, m: number) =>
  r.rhythm === 'WEEK' ? round2(r.amounts[m] * mondays(year, m + 1)) : r.amounts[m]

function Cell({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <NumberInput
      aria-label={label}
      size="xs"
      hideControls
      inputMode="decimal"
      value={value || ''}
      onChange={(v) => onChange(round2(num(v)))}
      min={0}
      allowNegative={false}
      decimalScale={2}
      decimalSeparator=","
      thousandSeparator=" "
      w="100%"
      miw={72}
      styles={{ input: { textAlign: 'right' } }}
    />
  )
}

const RHYTHMS = [
  { value: 'MONTH', label: 'Mois' },
  { value: 'WEEK', label: 'Semaine' },
]

/** Une ligne de la grille, mémoïsée : saisir dans une ligne ne redessine pas les autres. */
const GridRow = memo(function GridRow({
  r,
  year,
  categories,
  offLiving,
  setRow,
  remove,
}: {
  r: Row
  year: number
  categories: string[]
  offLiving: string[]
  setRow: (key: number, patch: Partial<Row>) => void
  remove: (r: Row) => void
}) {
  return (
    <Table.Tr style={{ verticalAlign: 'top' }}>
      <Table.Td>
        <TextInput
          aria-label="Libellé"
          size="xs"
          value={r.label}
          onChange={(e) => setRow(r.key, { label: e.currentTarget.value })}
          error={!r.label.trim()}
          maxLength={80}
          w={160}
        />
      </Table.Td>
      <Table.Td>
        <Autocomplete
          aria-label="Catégorie"
          size="xs"
          data={categories}
          renderOption={categoryOption(offLiving)}
          value={r.category}
          onChange={(v) => setRow(r.key, { category: v })}
          error={!r.category.trim()}
          maxLength={40}
          w={140}
        />
        {offLiving.includes(r.category.trim()) && (
          <Box mt={2}>
            <OffLivingBadge />
          </Box>
        )}
      </Table.Td>
      <Table.Td>
        <Tooltip label="Des montants réels sont saisis : le rythme ne change plus" disabled={!r.hasActuals}>
          <div>
            <Select
              aria-label="Rythme"
              size="xs"
              w={100}
              disabled={r.hasActuals}
              data={RHYTHMS}
              value={r.rhythm}
              onChange={(v) => v && setRow(r.key, { rhythm: v as BudgetRhythm })}
              allowDeselect={false}
            />
          </div>
        </Tooltip>
      </Table.Td>
      <Table.Td ta="center">
        <Checkbox
          aria-label="Récurrente"
          mt={6}
          checked={r.recurring}
          onChange={(e) => setRow(r.key, { recurring: e.currentTarget.checked })}
          style={{ display: 'inline-block' }}
        />
      </Table.Td>
      {r.amounts.map((a, m) => (
        <Table.Td key={m}>
          <Cell
            label={`${r.label || 'Dépense'}, ${MONTHS[m].toLowerCase()}`}
            value={a}
            onChange={(v) => setRow(r.key, { amounts: r.amounts.map((x, k) => (k === m ? v : x)) })}
          />
          {r.rhythm === 'WEEK' && a > 0 && (
            <Text size="xs" c="dimmed" ta="right" style={{ whiteSpace: 'nowrap' }}>
              × {mondays(year, m + 1)} = {money(plannedOf(r, year, m))}
            </Text>
          )}
        </Table.Td>
      ))}
      <Table.Td ta="right" fw={600} pt={8} style={{ whiteSpace: 'nowrap' }}>
        {total(sum(r.amounts.map((_, m) => plannedOf(r, year, m))))}
      </Table.Td>
      <Table.Td>
        <Group gap={2} wrap="nowrap">
          <Tooltip label="Recopier le premier montant saisi sur les mois suivants">
            <ActionIcon
              variant="subtle"
              aria-label="Recopier sur les mois suivants"
              onClick={() => {
                const first = r.amounts.findIndex((x) => x > 0)
                if (first < 0) return
                setRow(r.key, { amounts: r.amounts.map((x, k) => (k > first ? r.amounts[first] : x)) })
              }}
            >
              <IconArrowsRight size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Retirer">
            <ActionIcon variant="subtle" color="red" aria-label="Retirer" onClick={() => remove(r)}>
              <IconTrash size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Table.Td>
    </Table.Tr>
  )
})

function YearGrid({ budget, categories, filter }: { budget: Budget; categories: string[]; filter: LineFilter }) {
  const year = budget.year
  const { save, copy } = useBudgetMutations(year)
  const [rows, setRows] = useState<Row[]>(() => budget.lines.map(toRow))
  const [removed, setRemoved] = useState<number[]>([])
  const [dirty, setDirty] = useState(false)
  const [from, setFrom] = useState<string | null>(budget.copyYears[0] ? String(budget.copyYears[0]) : null)
  // Partage en lecture seule : la grille se consulte sans se modifier.
  const canWrite = useCanWrite('budget')
  const update = (next: Row[]) => {
    setRows(next)
    setDirty(true)
  }
  const reset = (b: Budget) => {
    setRows(b.lines.map(toRow))
    setRemoved([])
    setDirty(false)
  }
  // Stables (mises à jour fonctionnelles) : une ligne mémoïsée ne se redessine que si elle change.
  const setRow = useCallback((key: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
    setDirty(true)
  }, [])
  const remove = useCallback((r: Row) => {
    const go = () => {
      setRows((rs) => rs.filter((x) => x.key !== r.key))
      if (r.id) setRemoved((ids) => [...ids, r.id!])
      setDirty(true)
    }
    if (!r.hasActuals) return go()
    modals.openConfirmModal({
      title: 'Retirer cette dépense ?',
      children: (
        <Text size="sm">
          {r.label} a des montants réels saisis : ils seront supprimés avec elle à l’enregistrement.
        </Text>
      ),
      labels: { confirm: 'Retirer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: go,
    })
  }, [])
  // Le donut suit la grille sans ralentir la saisie.
  const deferredRows = useDeferredValue(rows)
  const invalid = rows.some((r) => !r.label.trim() || !r.category.trim())
  // L'erreur éventuelle est affichée par la notification commune des enregistrements.
  const saveGrid = () =>
    save
      .mutateAsync({
        lines: rows.map(({ key: _k, hasActuals: _h, ...r }) => ({
          ...r,
          label: r.label.trim(),
          category: r.category.trim(),
          amounts: r.amounts.map(round2),
        })),
        removedIds: removed,
      })
      .then(reset)
  useUnsavedChanges(canWrite && dirty, invalid ? null : saveGrid)
  const totals = Array.from({ length: 12 }, (_, m) => sum(rows.map((r) => plannedOf(r, year, m))))
  const offLiving = budget.exceptional ?? EMPTY
  const offRows = rows.filter((r) => offLiving.includes(r.category.trim()))
  const offTotals = Array.from({ length: 12 }, (_, m) => sum(offRows.map((r) => plannedOf(r, year, m))))
  // Filtre : masque des lignes sans les retirer ; une ligne pas encore enregistrée reste visible.
  const shown = rows.filter((r) => !r.id || matches(filter, r))
  // Tri par catégorie, puis libellé : l'ordre est gardé à l'enregistrement.
  const sortByCategory = () =>
    update(
      [...rows].sort(
        (a, b) =>
          a.category.localeCompare(b.category, 'fr', { sensitivity: 'base' }) ||
          a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }),
      ),
    )
  const sorted = rows.every(
    (r, i) => i === 0 || rows[i - 1].category.localeCompare(r.category, 'fr', { sensitivity: 'base' }) <= 0,
  )

  return (
    <>
      <Card withBorder>
        <Group justify="space-between" mb="xs">
          <Title order={4}>Dépenses prévues</Title>
          <Group gap="xs" display={canWrite ? undefined : 'none'}>
            {budget.copyYears.length > 0 && (
              <Group gap={4} wrap="nowrap">
                <Select
                  aria-label="Année à reprendre"
                  size="xs"
                  w={90}
                  data={budget.copyYears.map(String)}
                  value={from}
                  onChange={setFrom}
                  allowDeselect={false}
                />
                <Tooltip
                  label={
                    dirty
                      ? 'Enregistre ou annule d’abord tes modifications'
                      : 'Ajoute les dépenses récurrentes de cette année, sans doublon ni montants réels'
                  }
                >
                  <Button
                    size="compact-sm"
                    variant="default"
                    disabled={dirty || !from}
                    loading={copy.isPending}
                    onClick={() =>
                      copy.mutate(Number(from), {
                        onSuccess: (b) => {
                          reset(b)
                          notifications.show({
                            message: b.copied
                              ? `${b.copied} dépense${b.copied > 1 ? 's' : ''} reprise${b.copied > 1 ? 's' : ''} de ${from}`
                              : `Rien à reprendre : tout existe déjà`,
                          })
                        },
                        onError: (err) =>
                          notifications.show({
                            color: 'red',
                            message: err.message,
                          }),
                      })
                    }
                  >
                    Reprendre
                  </Button>
                </Tooltip>
              </Group>
            )}
            <Button
              size="compact-sm"
              variant="default"
              leftSection={<IconSortAscendingLetters size={14} />}
              disabled={rows.length < 2 || sorted}
              onClick={sortByCategory}
            >
              Trier par catégorie
            </Button>
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() =>
                update([
                  ...rows,
                  {
                    key: nextKey++,
                    label: '',
                    category: '',
                    rhythm: 'MONTH',
                    recurring: true,
                    amounts: Array<number>(12).fill(0),
                    hasActuals: false,
                  },
                ])
              }
            >
              Ajouter une dépense
            </Button>
          </Group>
        </Group>
        <Notes mb="xs">
          <Note term="Montants">
            prévus pour chaque mois ; pour une dépense à la semaine, la case contient le montant par semaine.
          </Note>
          <Note term="Récurrente">reprise d’une année sur l’autre ; une dépense ponctuelle ne l’est pas.</Note>
          <Note term="Rythme">ne change plus une fois des montants réels saisis : crée une autre ligne.</Note>
        </Notes>
        {/* Lecture seule : les champs restent lisibles mais ne se modifient pas. */}
        <fieldset disabled={!canWrite} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {rows.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucune dépense prévue pour {year}.
            </Text>
          ) : (
            <Table.ScrollContainer minWidth={1650} maxHeight="calc(100vh - 220px)">
              <Table fz="sm" verticalSpacing={4} horizontalSpacing={4} stickyHeader>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Dépense</Table.Th>
                    <Table.Th>Catégorie</Table.Th>
                    <Table.Th>Rythme</Table.Th>
                    <Table.Th ta="center">
                      <Tooltip label="Récurrente : reprise d’une année sur l’autre">
                        <span>Réc.</span>
                      </Tooltip>
                    </Table.Th>
                    {SHORT.map((m) => (
                      <Table.Th key={m} ta="right">
                        {m}
                      </Table.Th>
                    ))}
                    <Table.Th ta="right">Année</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.length < rows.length && shown.length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={18}>
                        <Text size="sm" c="dimmed">
                          Aucune dépense ne correspond au filtre.
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  )}
                  {shown.map((r) => (
                    <GridRow
                      key={r.key}
                      r={r}
                      year={year}
                      categories={categories}
                      offLiving={offLiving}
                      setRow={setRow}
                      remove={remove}
                    />
                  ))}
                </Table.Tbody>
                <Table.Tfoot>
                  <Table.Tr fw={700}>
                    <Table.Td colSpan={4}>
                      Total prévu
                      {shown.length < rows.length && (
                        <Text span size="xs" c="dimmed" fw={400}>
                          {' '}
                          (toutes les lignes, {rows.length - shown.length} masquée
                          {rows.length - shown.length > 1 ? 's' : ''})
                        </Text>
                      )}
                    </Table.Td>
                    {totals.map((t, m) => (
                      <Table.Td key={m} ta="right" style={{ whiteSpace: 'nowrap' }}>
                        {total(t)}
                      </Table.Td>
                    ))}
                    <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                      {total(sum(totals))}
                    </Table.Td>
                    <Table.Td />
                  </Table.Tr>
                  {offRows.length > 0 && (
                    <>
                      <Table.Tr c="grape">
                        <Table.Td colSpan={4}>dont {OFF_LIVING}, payé par l’épargne</Table.Td>
                        {offTotals.map((t, m) => (
                          <Table.Td key={m} ta="right" style={{ whiteSpace: 'nowrap' }}>
                            {t ? total(t) : '—'}
                          </Table.Td>
                        ))}
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {total(sum(offTotals))}
                        </Table.Td>
                        <Table.Td />
                      </Table.Tr>
                      <Table.Tr fw={600}>
                        <Table.Td colSpan={4}>Train de vie prévu</Table.Td>
                        {totals.map((t, m) => (
                          <Table.Td key={m} ta="right" style={{ whiteSpace: 'nowrap' }}>
                            {total(t - offTotals[m])}
                          </Table.Td>
                        ))}
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {total(sum(totals) - sum(offTotals))}
                        </Table.Td>
                        <Table.Td />
                      </Table.Tr>
                    </>
                  )}
                </Table.Tfoot>
              </Table>
            </Table.ScrollContainer>
          )}
        </fieldset>
        <Group justify="flex-end" mt="sm" display={canWrite ? undefined : 'none'}>
          {dirty && (
            <Button variant="default" onClick={() => reset(budget)}>
              Annuler
            </Button>
          )}
          <Button
            disabled={!dirty || invalid}
            loading={save.isPending}
            onClick={() => void saveGrid().catch(() => {})}
          >
            Enregistrer
          </Button>
        </Group>
      </Card>
      <CategoryCard rows={deferredRows} year={year} offLiving={offLiving} />
    </>
  )
}

/** Répartition des dépenses prévues par catégorie, sur l'année ou un mois (grille en cours). */
const CategoryCard = memo(function CategoryCard({
  rows,
  year,
  offLiving,
}: {
  rows: Row[]
  year: number
  offLiving: string[]
}) {
  const [period, setPeriod] = useState('year')
  const months = period === 'year' ? MONTHS.map((_, m) => m) : [Number(period)]
  const byCategory = new Map<string, number>()
  for (const r of rows) {
    const category = r.category.trim()
    const name = !category ? 'Sans catégorie' : offLiving.includes(category) ? `${category} (${OFF_LIVING})` : category
    byCategory.set(name, (byCategory.get(name) ?? 0) + sum(months.map((m) => plannedOf(r, year, m))))
  }
  const slices = [...byCategory].map(([category, amount]) => ({ category, amount }))
  return (
    <Card withBorder>
      <Group justify="space-between" mb="sm">
        <Title order={4}>Répartition par catégorie</Title>
        <Select
          aria-label="Période"
          size="xs"
          w={140}
          data={[{ value: 'year', label: `Année ${year}` }, ...MONTHS.map((m, i) => ({ value: String(i), label: m }))]}
          value={period}
          onChange={(v) => v && setPeriod(v)}
          allowDeselect={false}
        />
      </Group>
      <CategoryDonut slices={slices} total={period === 'year' ? 'Prévu sur l’année' : 'Prévu sur le mois'} />
      <Notes mt="sm">
        <Note>Dépenses prévues de la grille, modifications en cours comprises.</Note>
        {offLiving.length > 0 && (
          <Note term={OFF_LIVING}>payées par l’épargne, hors du revenu nécessaire pour vivre.</Note>
        )}
        <Note term="Autres">au-delà de 7 catégories, les plus petites y sont regroupées.</Note>
      </Notes>
    </Card>
  )
})

/** Mois par mois : prévu, réel, rentrées, reste et cumul ; puis la comparaison au train de vie. */
function YearResults({ budget, income }: { budget: Budget; income: Income | null }) {
  const [goals] = useGoals()
  const rows = results(budget, income, goals.need)
  const h = income?.household ?? null
  const withNeed = goals.need > 0
  const exceptionalPlanned = sum(budget.exceptionalTotals.map((t) => t.planned))
  const avgPlanned = (sum(rows.map((r) => r.planned)) - exceptionalPlanned) / 12
  const avgEstimated = sum(rows.map((r) => r.ordinary)) / 12
  const exceptionalYear = sum(rows.map((r) => r.exceptional))
  const withExceptional = budget.exceptional.length > 0 && (exceptionalYear > 0 || exceptionalPlanned > 0)
  const known = rows.filter((r) => r.cum !== null)
  const lowest = known.length === 12 ? known.reduce((a, b) => (b.cum! < a.cum! ? b : a)) : null
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Mois par mois
      </Title>
      {lowest && (
        <Text size="sm" mb="xs">
          {lowest.cum! < 0 ? (
            <>
              Au plus bas fin {MONTHS[lowest.month - 1].toLowerCase()} : <Signed value={lowest.cum} strong /> depuis
              janvier. L’année se termine à <Signed value={rows[11].cum} strong />.
            </>
          ) : (
            <>
              Jamais dans le rouge depuis janvier : l’année se termine à <Signed value={rows[11].cum} strong />.
            </>
          )}
        </Text>
      )}
      <Table.ScrollContainer minWidth={(withNeed ? 860 : 620) + (withExceptional ? 110 : 0)}>
        <Table striped fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Mois</Table.Th>
              <Table.Th ta="right">Prévu</Table.Th>
              <Table.Th ta="right">Réel saisi</Table.Th>
              <Table.Th ta="right">Estimé</Table.Th>
              {withExceptional && <Table.Th ta="right">dont hors train de vie</Table.Th>}
              {withNeed && (
                <>
                  <Table.Th ta="right">Écart au nécessaire</Table.Th>
                  <Table.Th ta="right">Écart cumulé</Table.Th>
                </>
              )}
              <Table.Th ta="right">Rentrées</Table.Th>
              <Table.Th ta="right">Reste</Table.Th>
              <Table.Th ta="right">Reste cumulé</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.month}>
                <Table.Td>{MONTHS[r.month - 1]}</Table.Td>
                <Table.Td ta="right">{total(r.planned)}</Table.Td>
                <Table.Td ta="right">{r.actual > 0 ? total(r.actual) : '—'}</Table.Td>
                <Table.Td ta="right">{total(r.estimated)}</Table.Td>
                {withExceptional && <Table.Td ta="right">{r.exceptional > 0 ? total(r.exceptional) : '—'}</Table.Td>}
                {withNeed && (
                  <>
                    <Table.Td ta="right">
                      <Signed value={r.gap} />
                    </Table.Td>
                    <Table.Td ta="right">
                      <Signed value={r.gapCum} strong />
                    </Table.Td>
                  </>
                )}
                <Table.Td ta="right">
                  <Signed value={r.income} />
                </Table.Td>
                <Table.Td ta="right">
                  <Signed value={r.rest} />
                </Table.Td>
                <Table.Td ta="right">
                  <Signed value={r.cum} strong />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
          <Table.Tfoot>
            <Table.Tr fw={700}>
              <Table.Td>Année</Table.Td>
              <Table.Td ta="right">{total(sum(rows.map((r) => r.planned)))}</Table.Td>
              <Table.Td ta="right">{total(sum(rows.map((r) => r.actual)))}</Table.Td>
              <Table.Td ta="right">{total(sum(rows.map((r) => r.estimated)))}</Table.Td>
              {withExceptional && <Table.Td ta="right">{total(exceptionalYear)}</Table.Td>}
              {withNeed && (
                <>
                  <Table.Td ta="right">
                    <Signed value={rows[11].gapCum} strong />
                  </Table.Td>
                  <Table.Td />
                </>
              )}
              <Table.Td ta="right">
                <Signed value={rows.every((r) => r.income !== null) ? sum(rows.map((r) => r.income!)) : null} />
              </Table.Td>
              <Table.Td ta="right">
                <Signed value={rows[11].cum} strong />
              </Table.Td>
              <Table.Td />
            </Table.Tr>
          </Table.Tfoot>
        </Table>
      </Table.ScrollContainer>
      <MissingIncome income={income} />

      <Title order={5} mt="md" mb={4}>
        Face au revenu nécessaire pour vivre
      </Title>
      {withNeed ? (
        <Stack gap={4}>
          <Text size="sm">
            Écart cumulé fin décembre : <Signed value={rows[11].gapCum} strong />{' '}
            {rows[11].gapCum! >= 0
              ? 'de dépenses en moins que le nécessaire.'
              : 'de dépenses en plus que le nécessaire.'}
          </Text>
          <Text size="sm">
            Nécessaire pour vivre : <b>{money(goals.need)}</b> par mois ; budget prévu
            {withExceptional && ' du train de vie'} : <b>{total(avgPlanned)}</b> par mois en moyenne
            {Math.abs(avgEstimated - avgPlanned) >= 1 && <>, {total(avgEstimated)} estimés avec les réels</>}.
          </Text>
          <Text size="sm" c={avgEstimated > goals.need ? 'red' : 'teal'}>
            {avgEstimated > goals.need
              ? `Il ne suffit pas : il manque ${total(avgEstimated - goals.need)} par mois. Relève-le dans Optimisation, ou réduis le budget.`
              : `Il suffit, avec ${total(goals.need - avgEstimated)} de marge par mois.`}
          </Text>
          <Notes>
            <Note>
              Le nécessaire pour vivre ne comprend pas l’épargne programmée
              {h ? ` (${money(h.scheduled)} par mois)` : ''}, comptée à part.
            </Note>
            <Note>
              Il est gardé dans ce navigateur : saisi ailleurs, il faut le reporter ici dans {toOptimization}.
            </Note>
          </Notes>
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          Pas de revenu nécessaire pour vivre dans ce navigateur : saisis-le dans {toOptimization} pour le comparer au
          budget.
        </Text>
      )}
      {withExceptional && (
        <>
          <Title order={5} mt="md" mb={4}>
            Dépenses hors train de vie
          </Title>
          <Stack gap={4}>
            <Text size="sm">
              {total(exceptionalYear)} estimés sur l’année ({total(exceptionalPlanned)} prévus) :{' '}
              {budget.exceptional.join(', ')}. Payées par l’épargne, elles ne comptent pas face au revenu nécessaire
              pour vivre.
            </Text>
            {rows[11].cum !== null && (
              <Text size="sm">
                Le train de vie laisse <Signed value={rows[11].cum + exceptionalYear} strong /> sur les livrets en{' '}
                {budget.year}, les dépenses hors train de vie en prennent {total(exceptionalYear)} :{' '}
                {rows[11].cum >= 0 ? (
                  <Text span c="teal" inherit>
                    l’épargne de l’année les couvre, il reste <Signed value={rows[11].cum} strong />.
                  </Text>
                ) : (
                  <Text span c="red" inherit>
                    l’épargne de l’année ne les couvre pas, il manque <Signed value={-rows[11].cum} strong />, pris
                    sur l’épargne déjà constituée.
                  </Text>
                )}
              </Text>
            )}
          </Stack>
        </>
      )}
      <Notes mt="sm">
        <Note term="Estimé">le réel là où il est saisi, le prévu ailleurs.</Note>
        {withNeed && (
          <Note term="Écart au nécessaire">
            nécessaire pour vivre ({money(goals.need)}) − estimé du train de vie ; positif, tu dépenses
            moins que prévu par Optimisation.
          </Note>
        )}
        <Note term="Rentrées">
          rémunération et dividendes versés ce mois-là (Trésorerie) et autres revenus du foyer, impôt déduit.
        </Note>
        <Note term="Reste">
          ce qui va sur les livrets : rentrées − estimé − épargne programmée
          {h
            ? ` (${money(h.scheduled)} par mois : assurances vie ${money(h.lifeInsurance)}, PER perso ${money(h.per)})`
            : ''}
          .
        </Note>
      </Notes>
    </Card>
  )
}

/** Budget du foyer : dépenses prévues et réelles, et ce qu'il reste chaque mois. */
export function BudgetPage() {
  const [year] = useYear()
  const [view, setView] = useState('month')
  const { data, isPending, isError, error } = useBudget(year)
  const income = useIncome(year)
  // Catégories proposées : de départ (renommées), utilisées, et créées dans les Paramètres ; pas
  // « Hors budget », qui n'est pas une dépense. Mémoïsé sur leur contenu : les lignes de la grille
  // ne se redessinent pas tant que la liste ne change pas.
  const proposed = useCategories(year).filter((c) => c !== OUTSIDE)
  const proposedKey = proposed.join('\u0000')
  const categories = useMemo(() => (proposedKey ? proposedKey.split('\u0000') : []), [proposedKey])
  const [filter, setFilter] = useState<LineFilter>(NO_FILTER)
  // Filtre : catégories des lignes de l'année et des opérations.
  const used = [
    ...new Set([...(data?.lines ?? []).map((l) => l.category), ...(data?.byCategory ?? []).map((c) => c.category)]),
  ].sort((a, b) => a.localeCompare(b, 'fr'))
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Budget {year}</Title>
        <SegmentedControl
          value={view}
          onChange={setView}
          data={[
            { value: 'month', label: 'Mois' },
            { value: 'year', label: 'Année' },
          ]}
        />
      </Group>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          {used.length > 0 && (
            <Group gap="xs" wrap="nowrap" align="flex-start">
              <div style={{ flex: 1, minWidth: 0 }}>
                <FilterBar filter={filter} onChange={setFilter} used={used} offLiving={data.exceptional ?? EMPTY} />
              </div>
              {filtered(filter) && (
                <Button variant="subtle" onClick={() => setFilter(NO_FILTER)}>
                  Tout voir
                </Button>
              )}
            </Group>
          )}
          {view === 'month' ? (
            <MonthView key={year} budget={data} income={income} categories={categories} filter={filter} />
          ) : (
            <YearGridAndResults year={year} data={data} income={income} categories={categories} filter={filter} />
          )}
        </>
      )}
    </Stack>
  )
}

function YearGridAndResults({
  year,
  data,
  income,
  categories,
  filter,
}: {
  year: number
  data: Budget
  income: Income | null
  categories: string[]
  filter: LineFilter
}) {
  return (
    <>
      <YearGrid key={year} budget={data} categories={categories} filter={filter} />
      <YearResults budget={data} income={income} />
    </>
  )
}
