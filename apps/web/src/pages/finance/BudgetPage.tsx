import {
  ActionIcon,
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Center,
  CloseButton,
  Collapse,
  Group,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
  IconSearch,
} from '@tabler/icons-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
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
  type BudgetMonth,
  type CashFlow,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { CashModal, TransactionList } from './bank.tsx'
import {
  EMPTY,
  TO_CLASSIFY,
  byFamily,
  chosenIn,
  familyFilter,
  isExpense,
  topOf,
  useCategories,
  type Parents,
} from './categories.ts'

const NO_PARENTS: Parents = {}
import { householdMonthly, yearOf, type HouseholdMonthly } from './household.ts'
import { useActing, useCanWrite } from '../../sharing.ts'
import { useYear } from './useYear.ts'
import { PlannedExpenses } from './PlannedExpenses.tsx'
import { CategoryShare } from './CategoryShare.tsx'
import { openingsOf, overdraftsOf, useCheckingBalances, useSavingsWithPrevious } from './accounts.ts'
import { OffLivingBadge } from './OffLiving.tsx'
import { CategoryPicker, FamilyOption } from './CategoryPicker.tsx'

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
  /** Rentrées − dépenses estimées − épargne programmée : ce qui reste sur le compte courant. */
  rest: number | null
  cum: number | null
  /** Nécessaire pour vivre − dépenses ordinaires estimées ; null sans nécessaire saisi. */
}

/**
 * Reste de chaque mois et écart au nécessaire pour vivre, avec leurs cumuls depuis janvier.
 * Reste null dès qu'une rentrée manque.
 */
function results(budget: Budget, income: Income | null): MonthResult[] {
  const h = income?.household ?? null
  let cum: number | null = 0
  return budget.totals.map((t, i) => {
    const pay = income?.pay[i] ?? null
    const inc = pay !== null && h ? pay + h.others : null
    const rest = inc !== null && h ? inc - t.estimated - h.scheduled[i] : null
    cum = cum !== null && rest !== null ? cum + rest : null
    // Les dépenses exceptionnelles sont payées par l'épargne : hors du nécessaire pour vivre.
    const exceptional = budget.exceptionalTotals[i]?.estimated ?? 0
    const ordinary = t.estimated - exceptional
    return { ...t, exceptional, ordinary, income: inc, rest, cum }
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
/**
 * Ligne gardée par le filtre : catégorie choisie (ou sa catégorie parente), et libellé qui
 * contient le texte cherché.
 */
const matches = (f: LineFilter, parents: Parents, l: { label: string; category: string }) =>
  (f.categories.length === 0 || chosenIn(f.categories, parents, l.category)) && fold(l.label).includes(fold(f.search))

function FilterBar({
  filter,
  onChange,
  used,
  offLiving,
  parents,
}: {
  filter: LineFilter
  onChange: (f: LineFilter) => void
  used: string[]
  offLiving: string[]
  parents: Parents
}) {
  return (
    <Group gap="xs" align="flex-end" wrap="wrap">
      <MultiSelect
        aria-label="Catégories"
        placeholder={filter.categories.length ? undefined : 'Toutes les catégories'}
        data={byFamily(used, parents)}
        filter={familyFilter(parents)}
        renderOption={({ option }) => <FamilyOption value={option.value} parents={parents} offLiving={offLiving} />}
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
  /** Catégorie de premier niveau. */
  category: string
  /** Prévu, réel et estimé de la catégorie, sous-catégories comprises. */
  m: BudgetMonth
  /** Découpage : la catégorie elle-même et ses sous-catégories, s'il y en a. */
  subs: { category: string; m: BudgetMonth }[]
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
  offLiving,
}: {
  g: CategoryGroup
  month: number
  entered: boolean
  inProgress: boolean
  categories: string[]
  offLiving: string[]
}) {
  const exceptional = offLiving.includes(g.category)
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
      {g.subs.length > 0 && (
        <Stack gap={0} mt={6} pl="xs" style={{ borderLeft: '2px solid var(--mantine-color-default-border)' }}>
          {g.subs.map((s) => (
            <Group key={s.category} justify="space-between" wrap="nowrap" gap="xs">
              <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                <Text size="sm" truncate>
                  {s.category === g.category ? `${g.category} (non détaillé)` : s.category}
                </Text>
                {s.category !== g.category && offLiving.includes(s.category) && <OffLivingBadge />}
              </Group>
              <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                {entered || s.m.actual > 0 ? `${total(s.m.actual)} / ` : ''}
                {total(s.m.planned)}
              </Text>
            </Group>
          ))}
        </Stack>
      )}
      {g.lines.length > 0 && (
        <Notes mt={6}>
          {g.lines.map((l) => {
            const m = l.months[month - 1]
            return (
              <span key={l.id}>
                {l.category !== g.category && `${l.category} · `}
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
          <CategoryPicker
            label="Catégorie"
            categories={categories}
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
  const ops = useBankMonth(year, month)
  const r = results(budget, income)[month - 1]
  const account = useCheckingBalances(year)?.[month - 1] ?? null
  const h = income?.household ?? null
  const pay = income?.pay[month - 1] ?? null
  // Mois couverts par les relevés importés : jusqu'à celui de la dernière opération.
  const lastYear = budget.lastDay ? Number(budget.lastDay.slice(0, 4)) : 0
  const lastMonth = lastYear > year ? 12 : lastYear === year ? Number(budget.lastDay!.slice(5, 7)) : 0
  const entered = month <= lastMonth
  // Lignes du mois : les récurrentes toujours, les ponctuelles seulement là où elles comptent.
  const ofMonth = budget.lines.filter((l) => l.recurring || l.months[month - 1].planned > 0)
  const txs = (ops.data?.transactions ?? []).filter((t) => isExpense(t.category))
  const search = fold(filter.search)
  const parents = budget.parents
  const top = (c: string) => topOf(parents, c)
  const zero = { month, planned: 0, actual: 0, estimated: 0 }
  const monthOf = (rows: Budget['byCategory'], category: string) =>
    rows.find((c) => c.category === category)?.months[month - 1] ?? zero
  // Catégories du mois (sous-catégories comprises), puis regroupées sous leur catégorie de
  // premier niveau.
  const leaves = [
    ...new Set([
      ...budget.byCategory.filter((c) => c.category === TO_CLASSIFY).map((c) => c.category),
      ...ofMonth.map((l) => l.category),
      ...budget.byCategory.map((c) => c.category),
      ...txs.map((t) => t.category ?? TO_CLASSIFY),
    ]),
  ]
  const all: CategoryGroup[] = [...new Set(leaves.map(top))].map((category) => {
    const subs = leaves
      .filter((c) => top(c) === category)
      .map((c) => ({ category: c, m: monthOf(budget.byCategory, c) }))
      .filter((s) => s.m.planned > 0 || s.m.actual > 0)
      .sort((a, b) => (a.category === category ? 1 : b.category === category ? -1 : b.m.estimated - a.m.estimated))
    return {
      category,
      m: monthOf(budget.byGroup ?? budget.byCategory, category),
      // Le découpage n'apparaît que s'il y a une sous-catégorie.
      subs: subs.some((s) => s.category !== category) ? subs : [],
      lines: ofMonth.filter((l) => top(l.category) === category),
      ops: txs.filter((t) => top(t.category ?? TO_CLASSIFY) === category),
    }
  })
  const ofThisMonth = all.filter((g) => g.m.planned > 0 || g.m.actual > 0 || g.ops.length > 0 || g.lines.length > 0)
  // Filtre : une catégorie choisie garde ses sous-catégories ; une sous-catégorie choisie ne
  // garde que ses lignes et opérations dans la carte de sa catégorie.
  const keep = (c: string) => filter.categories.length === 0 || chosenIn(filter.categories, parents, c)
  const groups = ofThisMonth
    .map((g) => ({
      ...g,
      lines: g.lines.filter((l) => keep(l.category) && (!search || fold(l.label).includes(search))),
      ops: g.ops.filter(
        (t) =>
          keep(t.category ?? TO_CLASSIFY) && (!search || fold(`${t.merchant} ${t.label} ${t.memo}`).includes(search)),
      ),
    }))
    .filter((g) =>
      search || filter.categories.length > 0
        ? g.lines.length > 0 || g.ops.length > 0 || (!search && filter.categories.includes(g.category))
        : true,
    )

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
          <Stat label="Épargne programmée" value={h ? money(h.scheduled[month - 1]) : '—'}>
            {h && (
              <Notes>
                <span>Assurances vie {money(h.lifeInsurance[month - 1])}</span>
                <span>PER perso {money(h.per[month - 1])}</span>
                {h.savings[month - 1] !== 0 && <span>Livrets {money(h.savings[month - 1])}</span>}
              </Notes>
            )}
          </Stat>
          <Stat label="Compte courant fin de mois" value={<Signed value={account} />}>
            <Text size="xs" c={account !== null && account < -0.5 ? 'red' : 'dimmed'}>
              {account === null
                ? 'solde au 1er janvier à saisir (Paramètres, Foyer)'
                : account < -0.5
                  ? 'à découvert'
                  : 'solde au 1er janvier + reste cumulé'}
            </Text>
          </Stat>
          <Stat label="Reste du mois" value={<Signed value={r.rest} />}>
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
              offLiving={budget.exceptional}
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
        <Note term="Reste">
          ce qui reste sur le compte courant : rentrées − dépenses estimées − épargne programmée. Les dépenses hors train de vie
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

/** Mois par mois : prévu, réel, rentrées, reste et cumul ; puis la comparaison au train de vie. */
function YearResults({ budget, income }: { budget: Budget; income: Income | null }) {
  const [explained, setExplained] = useState(false)
  const rows = results(budget, income)
  const h = income?.household ?? null
  const cash = useCashFlow(budget.year)
  const need = cash.data?.available ? cash.data.need : null
  const exceptionalPlanned = sum(budget.exceptionalTotals.map((t) => t.planned))
  const avgPlanned = (sum(rows.map((r) => r.planned)) - exceptionalPlanned) / 12
  const avgEstimated = sum(rows.map((r) => r.ordinary)) / 12
  const exceptionalYear = sum(rows.map((r) => r.exceptional))
  const withExceptional = budget.exceptional.length > 0 && (exceptionalYear > 0 || exceptionalPlanned > 0)
  const known = rows.filter((r) => r.cum !== null)
  const lowest = known.length === 12 ? known.reduce((a, b) => (b.cum! < a.cum! ? b : a)) : null
  // Compte courant en fin de mois : son solde au 1er janvier (Paramètres, Foyer) + le reste cumulé.
  const { savings, prevFlows } = useSavingsWithPrevious(budget.year)
  const opening = savings.data
    ? openingsOf(savings.data.current, savings.data.previous, prevFlows).checking
    : { amount: null, source: null }
  const account = (cum: number | null) => (opening.amount === null || cum === null ? null : opening.amount + cum)
  const withAccount = opening.amount !== null
  // Les Paramètres ne se partagent pas : le lien est pour le propriétaire.
  const own = !useActing()
  return (
    <>
      <Card withBorder>
        <SimpleGrid cols={{ base: 2, sm: withExceptional ? 3 : 2 }}>
          {withAccount ? (
            <Stat label="Compte courant fin décembre" value={<Signed value={account(rows[11].cum)} />}>
              {lowest && (
                <Text size="xs" c={account(lowest.cum)! < -0.5 ? 'red' : 'dimmed'}>
                  au plus bas fin {MONTHS[lowest.month - 1].toLowerCase()} : <Signed value={account(lowest.cum)} />
                  {account(lowest.cum)! < -0.5 ? ', à découvert' : ''}
                </Text>
              )}
              <Text size="xs" c="dimmed">
                reste de l’année : <Signed value={rows[11].cum} />
              </Text>
            </Stat>
          ) : (
          <Stat label="Reste fin décembre" value={<Signed value={rows[11].cum} />}>
            {lowest && lowest.cum! < 0 && (
              <Text size="xs" c="red">
                au plus bas fin {MONTHS[lowest.month - 1].toLowerCase()} : <Signed value={lowest.cum} />
              </Text>
            )}
            {lowest && lowest.cum! >= 0 && (
              <Text size="xs" c="dimmed">
                jamais dans le rouge depuis janvier
              </Text>
            )}
          </Stat>
          )}
          <Stat label={withExceptional ? 'Train de vie estimé' : 'Dépenses estimées'} value={`${total(avgEstimated)}/mois`}>
            <Text size="xs" c="dimmed">
              {total(avgPlanned)} prévus
              {need?.monthly != null && <>, nécessaire du foyer {total(need.monthly)} avec l’épargne programmée</>}
            </Text>
          </Stat>
          {withExceptional && (
            <Stat label="Hors train de vie" value={total(exceptionalYear)}>
              <Text size="xs" c="dimmed">
                payés par l’épargne, {total(exceptionalPlanned)} prévus
              </Text>
            </Stat>
          )}
        </SimpleGrid>
      </Card>

      <Card withBorder>
        <Title order={4} mb="xs">
          Mois par mois
        </Title>
        <Table.ScrollContainer minWidth={620 + (withExceptional ? 110 : 0) + (withAccount ? 120 : 0)}>
          <Table striped fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Mois</Table.Th>
                <Table.Th ta="right">Prévu</Table.Th>
                <Table.Th ta="right">Réel saisi</Table.Th>
                <Table.Th ta="right">Estimé</Table.Th>
                {withExceptional && <Table.Th ta="right">dont hors train de vie</Table.Th>}
                <Table.Th ta="right">Rentrées</Table.Th>
                <Table.Th ta="right">Reste</Table.Th>
                <Table.Th ta="right">Reste cumulé</Table.Th>
                {withAccount && <Table.Th ta="right">Compte courant fin de mois</Table.Th>}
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
                  <Table.Td ta="right">
                    <Signed value={r.income} />
                  </Table.Td>
                  <Table.Td ta="right">
                    <Signed value={r.rest} />
                  </Table.Td>
                  <Table.Td ta="right">
                    <Signed value={r.cum} strong />
                  </Table.Td>
                  {withAccount && (
                    <Table.Td ta="right">
                      <Signed value={account(r.cum)} strong />
                    </Table.Td>
                  )}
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
                <Table.Td ta="right">
                  <Signed value={rows.every((r) => r.income !== null) ? sum(rows.map((r) => r.income!)) : null} />
                </Table.Td>
                <Table.Td ta="right">
                  <Signed value={rows[11].cum} strong />
                </Table.Td>
                <Table.Td />
                {withAccount && <Table.Td />}
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        </Table.ScrollContainer>
        <MissingIncome income={income} />
        {!withAccount && savings.data && own && (
          <Text size="xs" c="dimmed" mt="xs">
            Pour voir le compte courant en fin de mois, saisis son solde au 1er janvier dans les{' '}
            <Anchor component={Link} to="/finances/parametres?onglet=foyer" size="xs">
              Paramètres (Foyer)
            </Anchor>
            .
          </Text>
        )}
        {withAccount && opening.source === 'previous' && (
          <Text size="xs" c="dimmed" mt="xs">
            Compte courant au 1er janvier : <Signed value={opening.amount} />, repris du 31 décembre {budget.year - 1}{' '}
            projeté.
          </Text>
        )}
        <Button
          variant="subtle"
          size="compact-sm"
          mt="sm"
          leftSection={explained ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          onClick={() => setExplained((v) => !v)}
        >
          Comprendre ces chiffres
        </Button>
        <Collapse expanded={explained}>
          <Box pt="sm">
            <Title order={5} mb={4}>
              Nécessaire du foyer
            </Title>
            <Stack gap={4}>
              <Text size="sm">
                Train de vie{withExceptional && ' (sans les dépenses hors train de vie)'} : <b>{total(avgEstimated)}</b> par
                mois en moyenne, {total(avgPlanned)} prévus
                {need && need.scheduled > 0 && (
                  <>
                    {' '}
                    ; avec l’épargne programmée vers les assurances vie et les livrets ({total(need.scheduled)}), le
                    nécessaire du foyer est de <b>{total(need.monthly ?? 0)}</b> par mois
                  </>
                )}
                .
              </Text>
              <Text size="sm">
                Il est repris par {toOptimization} (le revenu que la proposition garde au foyer) et par la Trésorerie (la
                rémunération minimale versée chaque mois
                {need?.minPay != null && <>, {total(need.minPay)} avec le PER perso et l’impôt, moins le salaire du conjoint et
                les allocations</>}
                ). Pour le baisser, réduis le budget ou l’épargne programmée.
              </Text>
            </Stack>
            {withExceptional && (
              <>
                <Title order={5} mt="md" mb={4}>
                  Dépenses hors train de vie
                </Title>
                <Stack gap={4}>
                  <Text size="sm">
                    {total(exceptionalYear)} estimés sur l’année ({total(exceptionalPlanned)} prévus) :{' '}
                    {budget.exceptional.join(', ')}. Payées par l’épargne, elles ne comptent pas dans le nécessaire du
                    foyer.
                  </Text>
                  {rows[11].cum !== null && (
                    <Text size="sm">
                      Le train de vie laisse <Signed value={rows[11].cum + exceptionalYear} strong /> de reste en{' '}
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
              <Note term="Rentrées">
                rémunération et dividendes versés ce mois-là (Trésorerie) et autres revenus du foyer, impôt déduit.
              </Note>
              <Note term="Reste">
                ce qui reste sur le compte courant : rentrées − estimé − épargne programmée
                {h
                  ? ` (sur l’année : assurances vie ${money(yearOf(h.lifeInsurance))}, PER perso ${money(yearOf(h.per))}, livrets ${money(yearOf(h.savings))})`
                  : ''}
                .
              </Note>
            </Notes>
          </Box>
        </Collapse>
      </Card>
      {budget.lines.length > 0 && (
        <CategoryShare
          lines={budget.lines}
          year={budget.year}
          offLiving={budget.exceptional ?? EMPTY}
          parents={budget.parents}
        />
      )}
    </>
  )
}

/** Budget du foyer : dépenses prévues et réelles, et ce qu'il reste chaque mois. */
/** Ouverture du budget sur les lignes d'une catégorie (Paramètres). */
export type BudgetState = { category: string }

export function BudgetPage() {
  const location = useLocation()
  const state = location.state as BudgetState | null
  // Une nouvelle demande d'ouverture repart de zéro, même déjà sur la page.
  return <Budget key={state ? location.key : 'page'} open={state} />
}

function Budget({ open }: { open: BudgetState | null }) {
  const [year] = useYear()
  const [tab, setTab] = useState<string | null>(open ? 'planned' : 'summary')
  const { data, isPending, isError, error } = useBudget(year)
  const income = useIncome(year)
  const overdrafts = overdraftsOf(year, useCheckingBalances(year))
  // Catégories proposées : de départ (renommées), utilisées, et créées dans les Paramètres ; pas
  // « Hors budget » ni l'épargne, qui ne sont pas des dépenses. Mémoïsé sur leur contenu : les lignes de la grille
  // ne se redessinent pas tant que la liste ne change pas.
  const proposed = useCategories(year).filter(isExpense)
  const proposedKey = proposed.join('\u0000')
  const categories = useMemo(() => (proposedKey ? proposedKey.split('\u0000') : []), [proposedKey])
  const [filter, setFilter] = useState<LineFilter>(open ? { ...NO_FILTER, categories: [open.category] } : NO_FILTER)
  // Filtre : catégories des lignes de l'année et des opérations.
  const parents = data?.parents ?? NO_PARENTS
  const used = [
    ...new Set([
      ...(data?.lines ?? []).map((l) => l.category),
      ...(data?.byCategory ?? []).map((c) => c.category),
      ...(data?.byGroup ?? []).map((c) => c.category),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'fr'))
  return (
    <Stack>
      <Title order={2}>Budget {year}</Title>
      {overdrafts.length > 0 && (
        <Alert color="red" title="Compte courant à découvert">
          Le compte courant finit à découvert{' '}
          {overdrafts.map((o, i) => (
            <span key={o.month}>
              {i > 0 && (i === overdrafts.length - 1 ? ' et ' : ', ')}
              fin {MONTHS[o.month - 1].toLowerCase()} (<Signed value={o.amount} />)
            </span>
          ))}
          . Ce n’est pas possible : réduis l’épargne programmée (Paramètres, Foyer) ou les dépenses prévues.
        </Alert>
      )}
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Tab value="summary">Synthèse</Tabs.Tab>
          <Tabs.Tab value="month">Mois</Tabs.Tab>
          <Tabs.Tab value="planned">Dépenses prévues</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          {tab !== 'summary' && used.length > 0 && (
            <Group gap="xs" wrap="nowrap" align="flex-start">
              <div style={{ flex: 1, minWidth: 0 }}>
                <FilterBar
                  filter={filter}
                  onChange={setFilter}
                  used={used}
                  offLiving={data.exceptional ?? EMPTY}
                  parents={parents}
                />
              </div>
              {filtered(filter) && (
                <Button variant="subtle" onClick={() => setFilter(NO_FILTER)}>
                  Tout voir
                </Button>
              )}
            </Group>
          )}
          {tab === 'summary' ? (
            <YearResults budget={data} income={income} />
          ) : tab === 'month' ? (
            <MonthView key={year} budget={data} income={income} categories={categories} filter={filter} />
          ) : (
            <PlannedExpenses
              key={year}
              budget={data}
              categories={categories}
              shown={data.lines.filter((l) => matches(filter, parents, l))}
            />
          )}
        </>
      )}
    </Stack>
  )
}
