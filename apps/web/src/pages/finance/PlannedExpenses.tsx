import {
  Autocomplete,
  Badge,
  Button,
  Card,
  Checkbox,
  Chip,
  Collapse,
  Group,
  Modal,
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
  UnstyledButton,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconChevronDown, IconChevronRight, IconPlus } from '@tabler/icons-react'
import { useState } from 'react'
import { Note, Notes } from '../../components/Notes.tsx'
import {
  MONTHS,
  useBudgetMutations,
  type Budget,
  type BudgetLine,
  type BudgetLineInput,
  type BudgetRhythm,
} from '../../finance.ts'
import { useCanWrite } from '../../sharing.ts'
import { CategoryDonut } from './CategoryDonut.tsx'
import { EMPTY, OFF_LIVING, money } from './categories.ts'
import { CategoryOption, OffLivingBadge } from './OffLiving.tsx'

const SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

const round2 = (x: number) => Math.max(0, Math.round(x * 100) / 100)
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
const num = (v: string | number) => (typeof v === 'number' ? v : Number(String(v).replace(',', '.')) || 0)

/** Total arrondi à l'euro supérieur, plus lisible : 2 655,50 € → 2 656 €. */
const total = (n: number) => money(Math.sign(n) * Math.ceil(Math.round(Math.abs(n) * 100) / 100))

/** Nombre de lundis d'un mois (1 à 12) : une semaine compte dans le mois de son lundi. */
function mondays(year: number, month: number) {
  const dow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const first = 1 + ((8 - dow) % 7)
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Math.floor((days - first) / 7) + 1
}

/** Prévu de chaque mois : le montant, ou montant par semaine × lundis du mois. */
const plannedMonths = (amounts: number[], rhythm: BudgetRhythm, year: number) =>
  amounts.map((a, i) => (rhythm === 'WEEK' ? round2(a * mondays(year, i + 1)) : a))

// ---------------------------------------------------------------- Résumé d'une ligne

/** Montant d'une ligne en clair : « 1 200 €/mois », « 180 €/sem », « 450 € en oct. », « variable ». */
function summary(l: Pick<BudgetLine, 'amounts' | 'rhythm'>) {
  const per = l.rhythm === 'WEEK' ? '/sem' : '/mois'
  const set = l.amounts.map((a, i) => ({ a, i })).filter((x) => x.a > 0)
  if (set.length === 0) return 'aucun montant'
  const same = set.every((x) => x.a === set[0].a)
  if (same && set.length === 12) return `${money(set[0].a)}${per}`
  if (same && set.length === 1)
    return l.rhythm === 'WEEK' ? `${money(set[0].a)}/sem en ${SHORT[set[0].i]}` : `${money(set[0].a)} en ${SHORT[set[0].i]}`
  if (same && set.length <= 4) return `${money(set[0].a)}${per}, ${set.map((x) => SHORT[x.i]).join(', ')}`
  if (same) return `${money(set[0].a)}${per}, ${set.length} mois`
  return 'variable'
}

const lineTotal = (l: BudgetLine) => sum(l.months.map((m) => m.planned))

// ---------------------------------------------------------------- Édition d'une ligne

type Mode = 'same' | 'some' | 'each'

/** Mode de saisie qui décrit le mieux des montants : un seul, certains mois, ou mois par mois. */
function modeOf(amounts: number[]): Mode {
  const set = amounts.filter((a) => a > 0)
  if (set.length === 0 || (set.length === 12 && set.every((a) => a === set[0]))) return 'same'
  return set.every((a) => a === set[0]) ? 'some' : 'each'
}

type Draft = Omit<BudgetLineInput, 'amounts'> & {
  amounts: number[]
  hasActuals: boolean
}

const NEW: Draft = {
  label: '',
  category: '',
  rhythm: 'MONTH',
  recurring: true,
  amounts: Array<number>(12).fill(0),
  hasActuals: false,
}

function Amount({
  label,
  value,
  onChange,
  suffix,
  autoFocus,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  suffix?: string
  autoFocus?: boolean
}) {
  return (
    <NumberInput
      label={label}
      inputMode="decimal"
      hideControls
      value={value || ''}
      onChange={(v) => onChange(round2(num(v)))}
      min={0}
      allowNegative={false}
      decimalScale={2}
      decimalSeparator=","
      thousandSeparator=" "
      data-autofocus={autoFocus || undefined}
      rightSection={
        <Text size="xs" c="dimmed" pr={6} style={{ whiteSpace: 'nowrap' }}>
          {suffix ?? '€'}
        </Text>
      }
      rightSectionWidth={suffix ? 56 : 28}
    />
  )
}

/** Panneau d'une dépense prévue : enregistrée seule, à la validation. */
function LineEditor({
  line,
  year,
  categories,
  offLiving,
  onClose,
}: {
  line: BudgetLine | null
  year: number
  categories: string[]
  offLiving: string[]
  onClose: () => void
}) {
  const { save } = useBudgetMutations(year)
  const [d, setD] = useState<Draft>(() =>
    line
      ? {
          id: line.id,
          label: line.label,
          category: line.category,
          rhythm: line.rhythm,
          recurring: line.recurring,
          amounts: [...line.amounts],
          hasActuals: line.hasActuals,
        }
      : NEW,
  )
  const [mode, setMode] = useState<Mode>(() => modeOf(d.amounts))
  // « Certains mois » : les mois cochés et leur montant, gardés même sans montant saisi.
  const [picked, setPicked] = useState<boolean[]>(() => d.amounts.map((a) => a > 0))
  const [someAmount, setSomeAmount] = useState(() => d.amounts.find((a) => a > 0) ?? 0)
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const amounts = mode === 'some' ? picked.map((p) => (p ? someAmount : 0)) : d.amounts
  const first = amounts.find((a) => a > 0) ?? 0
  const switchMode = (m: Mode) => {
    // Passer d'un mode à l'autre garde ce qui a du sens : le montant, les mois choisis.
    if (m === 'same') set({ amounts: Array<number>(12).fill(first) })
    if (m === 'each') set({ amounts })
    if (m === 'some') {
      setPicked(mode === 'same' ? Array<boolean>(12).fill(false) : amounts.map((a) => a > 0))
      setSomeAmount(first)
    }
    setMode(m)
  }
  const per = d.rhythm === 'WEEK' ? '€/sem' : undefined
  const planned = plannedMonths(amounts, d.rhythm, year)
  const valid = d.label.trim() !== '' && d.category.trim() !== ''
  const submit = () =>
    save.mutate(
      {
        lines: [
          {
            id: d.id,
            label: d.label.trim(),
            category: d.category.trim().replace(/\s+/g, ' '),
            rhythm: d.rhythm,
            recurring: d.recurring,
            amounts: amounts.map(round2),
          },
        ],
        removedIds: [],
      },
      {
        onSuccess: () => {
          notifications.show({ message: `« ${d.label.trim()} » enregistrée.` })
          onClose()
        },
      },
    )
  const remove = () =>
    modals.openConfirmModal({
      title: 'Supprimer cette dépense ?',
      children: (
        <Text size="sm">
          {d.label} sera retirée du budget {year}
          {d.hasActuals ? ', avec les montants réels saisis à la main' : ''}.
        </Text>
      ),
      labels: { confirm: 'Supprimer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        save.mutate(
          { lines: [], removedIds: [d.id!] },
          {
            onSuccess: () => {
              notifications.show({ message: `« ${d.label} » supprimée.` })
              onClose()
            },
          },
        ),
    })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) submit()
      }}
    >
      <Stack>
        <TextInput
          label="Dépense"
          placeholder="Loyer, supermarché…"
          value={d.label}
          onChange={(e) => set({ label: e.currentTarget.value })}
          maxLength={80}
          required
          data-autofocus={!line || undefined}
        />
        <Autocomplete
          label="Catégorie"
          data={categories}
          renderOption={({ option }) => <CategoryOption value={option.value} offLiving={offLiving} />}
          value={d.category}
          onChange={(v) => set({ category: v })}
          maxLength={40}
          required
          description={
            offLiving.includes(d.category.trim()) ? (
              <Text span size="xs" c="grape">
                Hors train de vie : payée par l’épargne
              </Text>
            ) : undefined
          }
        />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Montant
          </Text>
          <Tooltip label="Des montants réels sont saisis : le rythme ne change plus" disabled={!d.hasActuals}>
            <div>
              <SegmentedControl
                fullWidth
                size="xs"
                disabled={d.hasActuals}
                value={d.rhythm}
                onChange={(v) => set({ rhythm: v as BudgetRhythm })}
                data={[
                  { value: 'MONTH', label: 'Par mois' },
                  { value: 'WEEK', label: 'Par semaine' },
                ]}
              />
            </div>
          </Tooltip>
          <SegmentedControl
            fullWidth
            size="xs"
            mt={6}
            value={mode}
            onChange={(v) => switchMode(v as Mode)}
            data={[
              { value: 'same', label: 'Tous les mois' },
              { value: 'some', label: 'Certains mois' },
              { value: 'each', label: 'Mois par mois' },
            ]}
          />
        </div>
        {mode === 'same' && (
          <Amount
            label={d.rhythm === 'WEEK' ? 'Chaque semaine' : 'Chaque mois'}
            value={first}
            suffix={per}
            autoFocus={!!line}
            onChange={(v) => set({ amounts: Array<number>(12).fill(v) })}
          />
        )}
        {mode === 'some' && (
          <>
            <Chip.Group
              multiple
              value={picked.flatMap((c, i) => (c ? [String(i)] : []))}
              onChange={(v) => setPicked(picked.map((_, i) => v.includes(String(i))))}
            >
              <SimpleGrid cols={{ base: 4, sm: 6 }} spacing={6} verticalSpacing={6}>
                {SHORT.map((m, i) => (
                  <Chip key={m} value={String(i)} size="xs" styles={{ label: { width: '100%', justifyContent: 'center' } }}>
                    {m}
                  </Chip>
                ))}
              </SimpleGrid>
            </Chip.Group>
            <Amount
              label={d.rhythm === 'WEEK' ? 'Chaque semaine de ces mois' : 'Chacun de ces mois'}
              value={someAmount}
              suffix={per}
              onChange={setSomeAmount}
            />
          </>
        )}
        {mode === 'each' && (
          <SimpleGrid cols={{ base: 3, sm: 4 }} spacing="xs" verticalSpacing="xs">
            {MONTHS.map((m, i) => (
              <Amount
                key={m}
                label={m}
                value={d.amounts[i]}
                suffix={per}
                onChange={(v) => set({ amounts: d.amounts.map((x, k) => (k === i ? v : x)) })}
              />
            ))}
          </SimpleGrid>
        )}
        <Text size="sm">
          Sur l’année : <b>{total(sum(planned))}</b>
          {d.rhythm === 'WEEK' && (
            <Text span size="xs" c="dimmed">
              {' '}
              (une semaine compte dans le mois de son lundi : 4 ou 5 par mois)
            </Text>
          )}
        </Text>
        <Checkbox
          label="Récurrente : reprise d’une année sur l’autre"
          checked={d.recurring}
          onChange={(e) => set({ recurring: e.currentTarget.checked })}
        />
        <Group justify="space-between" mt="xs">
          {d.id ? (
            <Button variant="subtle" color="red" onClick={remove} disabled={save.isPending}>
              Supprimer
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!valid} loading={save.isPending}>
              Enregistrer
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  )
}

// ---------------------------------------------------------------- Liste et tableau

type CategoryGroup = { category: string; lines: BudgetLine[]; months: number[]; year: number }

function groupsOf(lines: BudgetLine[]): CategoryGroup[] {
  const by = new Map<string, BudgetLine[]>()
  for (const l of lines) by.set(l.category, [...(by.get(l.category) ?? []), l])
  return [...by]
    .sort(([a], [b]) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
    .map(([category, ls]) => {
      const sorted = [...ls].sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }))
      const months = Array.from({ length: 12 }, (_, i) => sum(sorted.map((l) => l.months[i].planned)))
      return { category, lines: sorted, months, year: sum(months) }
    })
}

function LineRow({ l, onOpen }: { l: BudgetLine; onOpen: (() => void) | null }) {
  const content = (
    <Group justify="space-between" wrap="nowrap" gap="xs" py={6} px="xs">
      <div style={{ minWidth: 0 }}>
        <Text size="sm" truncate>
          {l.label}
        </Text>
        <Group gap={4}>
          {l.rhythm === 'WEEK' && (
            <Badge size="xs" variant="outline" color="gray">
              à la semaine
            </Badge>
          )}
          {!l.recurring && (
            <Badge size="xs" variant="outline" color="gray">
              ponctuelle
            </Badge>
          )}
        </Group>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <Text size="sm">{summary(l)}</Text>
        <Text size="xs" c="dimmed">
          {total(lineTotal(l))} sur l’année
        </Text>
      </div>
    </Group>
  )
  return onOpen ? (
    <UnstyledButton
      onClick={onOpen}
      w="100%"
      aria-label={`Modifier ${l.label}`}
      style={{ borderRadius: 'var(--mantine-radius-sm)' }}
      className="budget-line"
    >
      {content}
    </UnstyledButton>
  ) : (
    content
  )
}

function ListView({
  groups,
  offLiving,
  open,
}: {
  groups: CategoryGroup[]
  offLiving: string[]
  open: ((l: BudgetLine) => void) | null
}) {
  const [folded, setFolded] = useState<string[]>([])
  const all = folded.length === groups.length && groups.length > 0
  return (
    <Stack gap={4}>
      {groups.length > 1 && (
        <Group justify="flex-end">
          <Button
            size="compact-xs"
            variant="subtle"
            onClick={() => setFolded(all ? [] : groups.map((g) => g.category))}
          >
            {all ? 'Tout déplier' : 'Tout replier'}
          </Button>
        </Group>
      )}
      {groups.map((g) => {
        const shut = folded.includes(g.category)
        return (
          <div key={g.category}>
            <UnstyledButton
              w="100%"
              onClick={() => setFolded(shut ? folded.filter((c) => c !== g.category) : [...folded, g.category])}
              aria-expanded={!shut}
            >
              <Group
                justify="space-between"
                wrap="nowrap"
                gap="xs"
                py={6}
                px={4}
                style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
              >
                <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                  {shut ? <IconChevronRight size={16} /> : <IconChevronDown size={16} />}
                  <Text fw={600} truncate>
                    {g.category}
                  </Text>
                  {offLiving.includes(g.category) && <OffLivingBadge />}
                  <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                    {g.lines.length}
                  </Text>
                </Group>
                <Text size="sm" fw={600} style={{ whiteSpace: 'nowrap' }}>
                  {total(g.year / 12)}/mois
                  <Text span size="xs" c="dimmed" fw={400}>
                    {' '}
                    · {total(g.year)}/an
                  </Text>
                </Text>
              </Group>
            </UnstyledButton>
            <Collapse expanded={!shut}>
              <Stack gap={0} pl="md">
                {g.lines.map((l) => (
                  <LineRow key={l.id} l={l} onOpen={open && (() => open(l))} />
                ))}
              </Stack>
            </Collapse>
          </div>
        )
      })}
    </Stack>
  )
}

function TableView({
  groups,
  offLiving,
  open,
}: {
  groups: CategoryGroup[]
  offLiving: string[]
  open: ((l: BudgetLine) => void) | null
}) {
  const cell = (v: number) => (v ? total(v) : '—')
  return (
    <Table.ScrollContainer minWidth={1100}>
      <Table fz="sm" verticalSpacing={4} highlightOnHover={!!open} stickyHeader>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Dépense</Table.Th>
            {SHORT.map((m) => (
              <Table.Th key={m} ta="right">
                {m}
              </Table.Th>
            ))}
            <Table.Th ta="right">Année</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {groups.map((g) => [
            <Table.Tr key={g.category} bg="var(--mantine-color-default-hover)" fw={600}>
              <Table.Td>
                <Group gap={6} wrap="nowrap">
                  {g.category}
                  {offLiving.includes(g.category) && <OffLivingBadge />}
                </Group>
              </Table.Td>
              {g.months.map((v, i) => (
                <Table.Td key={i} ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {cell(v)}
                </Table.Td>
              ))}
              <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                {total(g.year)}
              </Table.Td>
            </Table.Tr>,
            ...g.lines.map((l) => (
              <Table.Tr
                key={l.id}
                onClick={open ? () => open(l) : undefined}
                style={open ? { cursor: 'pointer' } : undefined}
              >
                <Table.Td pl="lg">
                  <Text size="sm" truncate maw={220}>
                    {l.label}
                  </Text>
                </Table.Td>
                {l.months.map((m, i) => (
                  <Table.Td key={i} ta="right" c={m.planned ? undefined : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>
                    {cell(m.planned)}
                  </Table.Td>
                ))}
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {total(lineTotal(l))}
                </Table.Td>
              </Table.Tr>
            )),
          ])}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

// ---------------------------------------------------------------- Section

/** Répartition des dépenses prévues par catégorie, sur l'année ou un mois. */
function CategoryShare({ lines, year, offLiving }: { lines: BudgetLine[]; year: number; offLiving: string[] }) {
  const [period, setPeriod] = useState('year')
  const months = period === 'year' ? MONTHS.map((_, m) => m) : [Number(period)]
  const by = new Map<string, number>()
  for (const l of lines) {
    const name = offLiving.includes(l.category) ? `${l.category} (${OFF_LIVING})` : l.category
    by.set(name, (by.get(name) ?? 0) + sum(months.map((m) => l.months[m].planned)))
  }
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
      <CategoryDonut
        slices={[...by].map(([category, amount]) => ({ category, amount }))}
        total={period === 'year' ? 'Prévu sur l’année' : 'Prévu sur le mois'}
      />
      <Notes mt="sm">
        <Note term="Autres">au-delà de 7 catégories, les plus petites y sont regroupées.</Note>
        {offLiving.length > 0 && (
          <Note term={OFF_LIVING}>payées par l’épargne, hors du revenu nécessaire pour vivre.</Note>
        )}
      </Notes>
    </Card>
  )
}

/**
 * Dépenses prévues de l'année : une liste par catégorie (ou un tableau des 12 mois, en
 * lecture), et un panneau pour ajouter ou modifier une dépense, enregistrée seule.
 */
export function PlannedExpenses({
  budget,
  categories,
  shown,
}: {
  budget: Budget
  categories: string[]
  /** Lignes gardées par le filtre et la recherche ; les totaux portent sur toutes. */
  shown: BudgetLine[]
}) {
  const year = budget.year
  const { copy } = useBudgetMutations(year)
  const canWrite = useCanWrite('budget')
  const phone = useMediaQuery('(max-width: 48em)')
  const [view, setView] = useState('list')
  const [editing, setEditing] = useState<BudgetLine | 'new' | null>(null)
  const [from, setFrom] = useState<string | null>(budget.copyYears[0] ? String(budget.copyYears[0]) : null)
  const offLiving = budget.exceptional ?? EMPTY
  const groups = groupsOf(shown)
  const yearTotal = sum(budget.lines.map(lineTotal))
  const offTotal = sum(budget.lines.filter((l) => offLiving.includes(l.category)).map(lineTotal))
  const open = canWrite ? (l: BudgetLine) => setEditing(l) : null

  return (
    <>
      <Card withBorder>
        <Group justify="space-between" mb="sm" gap="xs">
          <Title order={4}>Dépenses prévues</Title>
          <Group gap="xs">
            {!phone && (
              <SegmentedControl
                size="xs"
                value={view}
                onChange={setView}
                data={[
                  { value: 'list', label: 'Liste' },
                  { value: 'table', label: 'Tableau' },
                ]}
              />
            )}
            {canWrite && (
              <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setEditing('new')}>
                Ajouter
              </Button>
            )}
          </Group>
        </Group>

        {budget.lines.length === 0 ? (
          <Text size="sm" c="dimmed">
            Aucune dépense prévue pour {year}.
          </Text>
        ) : groups.length === 0 ? (
          <Text size="sm" c="dimmed">
            Aucune dépense ne correspond au filtre.
          </Text>
        ) : view === 'table' && !phone ? (
          <TableView groups={groups} offLiving={offLiving} open={open} />
        ) : (
          <ListView groups={groups} offLiving={offLiving} open={open} />
        )}

        {budget.lines.length > 0 && (
          <Stack gap={2} mt="md" pt="sm" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
            <Group justify="space-between">
              <Text size="sm" fw={700}>
                Total prévu
                {shown.length < budget.lines.length && (
                  <Text span size="xs" c="dimmed" fw={400}>
                    {' '}
                    (toutes les dépenses, filtre ignoré)
                  </Text>
                )}
              </Text>
              <Text size="sm" fw={700}>
                {total(yearTotal / 12)}/mois · {total(yearTotal)}/an
              </Text>
            </Group>
            {offTotal > 0 && (
              <>
                <Group justify="space-between">
                  <Text size="sm" c="grape">
                    dont {OFF_LIVING}, payé par l’épargne
                  </Text>
                  <Text size="sm" c="grape">
                    {total(offTotal)}/an
                  </Text>
                </Group>
                <Group justify="space-between">
                  <Text size="sm" fw={600}>
                    Train de vie prévu
                  </Text>
                  <Text size="sm" fw={600}>
                    {total((yearTotal - offTotal) / 12)}/mois · {total(yearTotal - offTotal)}/an
                  </Text>
                </Group>
              </>
            )}
          </Stack>
        )}

        {canWrite && budget.copyYears.length > 0 && (
          <Group gap={6} mt="md" wrap="wrap">
            <Text size="xs" c="dimmed">
              Reprendre les dépenses récurrentes de
            </Text>
            <Select
              aria-label="Année à reprendre"
              size="xs"
              w={84}
              data={budget.copyYears.map(String)}
              value={from}
              onChange={setFrom}
              allowDeselect={false}
            />
            <Button
              size="compact-xs"
              variant="default"
              disabled={!from}
              loading={copy.isPending}
              onClick={() =>
                copy.mutate(Number(from), {
                  onSuccess: (b) =>
                    notifications.show({
                      message: b.copied
                        ? `${b.copied} dépense${b.copied > 1 ? 's' : ''} reprise${b.copied > 1 ? 's' : ''} de ${from}`
                        : 'Rien à reprendre : tout existe déjà',
                    }),
                  onError: (err) => notifications.show({ color: 'red', message: err.message }),
                })
              }
            >
              Reprendre
            </Button>
            <Text size="xs" c="dimmed">
              sans doublon ni montants réels
            </Text>
          </Group>
        )}
      </Card>
      {budget.lines.length > 0 && <CategoryShare lines={budget.lines} year={year} offLiving={offLiving} />}
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nouvelle dépense prévue' : 'Dépense prévue'}
        fullScreen={phone}
        size="lg"
      >
        {editing !== null && (
          <LineEditor
            key={editing === 'new' ? 'new' : editing.id}
            line={editing === 'new' ? null : editing}
            year={year}
            categories={categories}
            offLiving={offLiving}
            onClose={() => setEditing(null)}
          />
        )}
      </Modal>
      {/* Survol des lignes de la liste. */}
      <style>{`.budget-line:hover { background: var(--mantine-color-default-hover); }`}</style>
    </>
  )
}
