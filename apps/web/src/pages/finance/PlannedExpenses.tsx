import {
  Badge,
  Button,
  Card,
  Checkbox,
  Collapse,
  Group,
  Modal,
  SegmentedControl,
  Select,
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
import { EMPTY, OFF_LIVING, topOf, type Parents } from './categories.ts'

const NO_PARENTS: Parents = {}
import { SHORT_MONTHS, amountsSummary, round2, sum, total } from './amounts.ts'
import { MonthAmounts } from './MonthAmounts.tsx'
import { OffLivingBadge } from './OffLiving.tsx'
import { CategoryPicker } from './CategoryPicker.tsx'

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

/** Montant d'une ligne en clair : « 1 200 €/mois », « 180 €/sem », « 450 € en oct. », « variable ». */
const summary = (l: Pick<BudgetLine, 'amounts' | 'rhythm'>) => amountsSummary(l.amounts, l.rhythm === 'WEEK')

const lineTotal = (l: BudgetLine) => sum(l.months.map((m) => m.planned))

// ---------------------------------------------------------------- Édition d'une ligne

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
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const amounts = d.amounts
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
        <CategoryPicker
          label="Catégorie"
          categories={categories}
          offLiving={offLiving}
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
        </div>
        <MonthAmounts
          initial={d.amounts}
          onChange={(amounts) => set({ amounts })}
          suffix={per}
          unit={d.rhythm === 'WEEK' ? 'semaine' : 'mois'}
          autoFocus={!!line}
        />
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

type LineSet = { category: string; lines: BudgetLine[]; months: number[]; year: number }
/** Catégorie de premier niveau et ses lignes ; subs : le découpage s'il y a une sous-catégorie. */
type CategoryGroup = LineSet & { subs: LineSet[] }

const byName = (a: string, b: string) => a.localeCompare(b, 'fr', { sensitivity: 'base' })

function setOf(category: string, ls: BudgetLine[]): LineSet {
  const sorted = [...ls].sort((a, b) => byName(a.label, b.label))
  const months = Array.from({ length: 12 }, (_, i) => sum(sorted.map((l) => l.months[i].planned)))
  return { category, lines: sorted, months, year: sum(months) }
}

function groupsOf(lines: BudgetLine[], parents: Parents): CategoryGroup[] {
  const by = new Map<string, BudgetLine[]>()
  for (const l of lines) {
    const top = topOf(parents, l.category)
    by.set(top, [...(by.get(top) ?? []), l])
  }
  return [...by]
    .sort(([a], [b]) => byName(a, b))
    .map(([category, ls]) => {
      const names = [...new Set(ls.map((l) => l.category))].sort((a, b) =>
        // Les lignes de la catégorie elle-même (non détaillées) en dernier.
        a === category ? 1 : b === category ? -1 : byName(a, b),
      )
      const subs = names.map((c) => setOf(c, ls.filter((l) => l.category === c)))
      const all = setOf(category, ls)
      return { ...all, lines: subs.flatMap((s) => s.lines), subs: names.some((c) => c !== category) ? subs : [] }
    })
}

/** Nom d'une part du découpage : la catégorie elle-même est « non détaillée ». */
const subName = (s: LineSet, g: CategoryGroup) => (s.category === g.category ? `${g.category} (non détaillé)` : s.category)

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
                {g.subs.length === 0
                  ? g.lines.map((l) => <LineRow key={l.id} l={l} onOpen={open && (() => open(l))} />)
                  : g.subs.map((s) => (
                      <div key={s.category}>
                        <Group justify="space-between" wrap="nowrap" gap="xs" pt={6} px="xs">
                          <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                            <Text size="sm" fw={500} c="dimmed" truncate>
                              {subName(s, g)}
                            </Text>
                            {s.category !== g.category && offLiving.includes(s.category) && <OffLivingBadge />}
                          </Group>
                          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                            {total(s.year / 12)}/mois · {total(s.year)}/an
                          </Text>
                        </Group>
                        <Stack gap={0} pl="sm">
                          {s.lines.map((l) => (
                            <LineRow key={l.id} l={l} onOpen={open && (() => open(l))} />
                          ))}
                        </Stack>
                      </div>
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
            {SHORT_MONTHS.map((m) => (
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
            ...(g.subs.length ? g.subs : [null]).flatMap((s) => [
              ...(s
                ? [
                    <Table.Tr key={`sub-${s.category}`} c="dimmed">
                      <Table.Td pl="md">
                        <Group gap={6} wrap="nowrap">
                          <Text size="sm" fw={500} truncate maw={220}>
                            {subName(s, g)}
                          </Text>
                          {s.category !== g.category && offLiving.includes(s.category) && <OffLivingBadge />}
                        </Group>
                      </Table.Td>
                      {s.months.map((v, i) => (
                        <Table.Td key={i} ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {cell(v)}
                        </Table.Td>
                      ))}
                      <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                        {total(s.year)}
                      </Table.Td>
                    </Table.Tr>,
                  ]
                : []),
              ...(s ? s.lines : g.lines).map((l) => (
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
            ]),
          ])}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

// ---------------------------------------------------------------- Section

/** Répartition des dépenses prévues par catégorie, sur l'année ou un mois. */
export function CategoryShare({
  lines,
  year,
  offLiving,
  parents = NO_PARENTS,
}: {
  lines: BudgetLine[]
  year: number
  offLiving: string[]
  parents?: Parents
}) {
  const [period, setPeriod] = useState('year')
  const months = period === 'year' ? MONTHS.map((_, m) => m) : [Number(period)]
  // Par catégorie, puis par sous-catégorie s'il y en a, et enfin par dépense (même libellé :
  // additionnées).
  const named = (c: string) => (offLiving.includes(c) ? `${c} (${OFF_LIVING})` : c)
  const by = new Map<string, Map<string, Map<string, number>>>()
  for (const l of lines) {
    const top = topOf(parents, l.category)
    const subs = by.get(top) ?? new Map<string, Map<string, number>>()
    by.set(top, subs)
    const items = subs.get(l.category) ?? new Map<string, number>()
    subs.set(l.category, items)
    items.set(l.label, (items.get(l.label) ?? 0) + sum(months.map((m) => l.months[m].planned)))
  }
  const leaf = (items: Map<string, number>) => [...items].map(([label, amount]) => ({ category: label, amount }))
  const slices = [...by].map(([top, subs]) => {
    const detailed = [...subs.keys()].some((c) => c !== top)
    const items = detailed
      ? [...subs].map(([c, its]) => ({
          category: c === top ? `${named(top)} (non détaillé)` : named(c),
          amount: sum([...its.values()]),
          items: leaf(its),
        }))
      : leaf(subs.get(top)!)
    return { category: named(top), amount: sum(items.map((i) => i.amount)), items }
  })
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
        slices={slices}
        total={period === 'year' ? 'Prévu sur l’année' : 'Prévu sur le mois'}
      />
      <Notes mt="sm">
        <Note term="Détail">clique une catégorie pour voir la répartition de ses dépenses.</Note>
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
  const groups = groupsOf(shown, budget.parents ?? NO_PARENTS)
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
