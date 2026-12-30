import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Collapse,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconChevronDown, IconChevronRight, IconPlus } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Note, Notes } from '../../components/Notes.tsx'
import { MONTHS, useFinanceMutations, type Charge, type ParameterInfo } from '../../finance.ts'
import { SHORT_MONTHS, amountsSummary, sum, total } from './amounts.ts'
import { MonthAmounts } from './MonthAmounts.tsx'

const round2 = (x: number) => Math.round(x * 100) / 100

type Row = { label: string; months: number[]; recurring: boolean; vat: boolean; share: number; actual: boolean }

/** Montants mois par mois d'une charge ; une charge mensuelle est répartie au centime près. */
function toRow(c: Charge): Row {
  const recurring = c.recurring ?? true
  const vat = c.vat ?? false
  const share = c.share ?? 100
  const actual = c.actual ?? false
  if (c.months) return { label: c.label, months: [...c.months], recurring, vat, share, actual }
  if (c.month)
    return { label: c.label, months: MONTHS.map((_, i) => (i + 1 === c.month ? c.amount : 0)), recurring, vat, share, actual }
  const each = round2(c.amount / 12)
  const months = Array(12).fill(each) as number[]
  months[11] = round2(c.amount - each * 11)
  return { label: c.label, months, recurring, vat, share, actual }
}

const toCharge = (r: Row): Charge => {
  const months = r.months.map(round2)
  return {
    label: r.label.trim(),
    amount: round2(sum(months)),
    month: null,
    months,
    recurring: r.recurring,
    vat: r.vat,
    ...(r.share < 100 ? { share: r.share } : {}),
    ...(r.actual ? { actual: true } : {}),
  }
}

/** Mois verrouillés (avant l'ouverture du compte de l'EURL) : rien n'y est payé. */
const lockBefore = (open: number) => (r: Row): Row => ({ ...r, months: r.months.map((a, i) => (i + 1 < open ? 0 : a)) })

const NEW: Row = { label: '', months: Array(12).fill(0), recurring: true, vat: true, share: 100, actual: false }

const fold = (s: string) => s.trim().toLocaleLowerCase('fr')

// ---------------------------------------------------------------- Panneau d'une charge

function ChargeEditor({
  rows,
  index,
  open,
  onSave,
  onClose,
  saving,
}: {
  rows: Row[]
  /** Charge modifiée ; null : nouvelle charge. */
  index: number | null
  open: number
  onSave: (rows: Row[], message: string) => void
  onClose: () => void
  saving: boolean
}) {
  const original = index === null ? null : rows[index]
  const [r, setR] = useState<Row>(() => original ?? NEW)
  const set = (patch: Partial<Row>) => setR((x) => ({ ...x, ...patch }))
  const label = r.label.trim()
  const taken = rows.some((x, i) => i !== index && fold(x.label) === fold(label))
  const renamed = original && fold(original.label) !== fold(label) && label !== ''
  const valid = label !== '' && !taken
  const year = sum(r.months)
  const submit = () =>
    onSave(
      index === null ? [...rows, r] : rows.map((x, i) => (i === index ? r : x)),
      `« ${label} » enregistrée.`,
    )
  const remove = () =>
    modals.openConfirmModal({
      title: 'Supprimer cette charge ?',
      children: <Text size="sm">{original!.label} sera retirée des charges de l’année.</Text>,
      labels: { confirm: 'Supprimer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () => onSave(rows.filter((_, i) => i !== index), `« ${original!.label} » supprimée.`),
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
          label="Charge"
          placeholder="Expert-comptable, RC Pro, logiciel…"
          value={r.label}
          onChange={(e) => set({ label: e.currentTarget.value })}
          maxLength={80}
          required
          data-autofocus={index === null || undefined}
          error={taken ? `« ${label} » existe déjà` : undefined}
          description={
            renamed
              ? `Les opérations du compte pro rattachées à « ${original!.label} » ne suivront pas : à rattacher de nouveau.`
              : undefined
          }
        />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Montant HT
          </Text>
          {open > 1 && (
            <Text size="xs" c="dimmed" mb={4}>
              Compte ouvert en {MONTHS[open - 1].toLowerCase()} : les mois d’avant sont verrouillés.
            </Text>
          )}
          <Stack gap="sm">
            <MonthAmounts
              initial={r.months}
              onChange={(months) => set({ months })}
              open={open}
              autoFocus={index !== null}
            />
          </Stack>
        </div>
        <Text size="sm">
          Sur l’année : <b>{total(year)}</b>
          {r.share < 100 && (
            <>
              , dont <b>{total((year * r.share) / 100)}</b> en charge de l’EURL
            </>
          )}
        </Text>
        <Stack gap={6}>
          <Checkbox
            label="Facturée avec TVA (20 %) : prélevée TTC sur le compte pro"
            description="Pas de TVA sur les assurances, la mutuelle, la prévoyance, les frais bancaires ni un fournisseur étranger."
            checked={r.vat}
            onChange={(e) => set({ vat: e.currentTarget.checked })}
          />
          <Checkbox
            label="Au réel : les mois couverts par le relevé pro prennent ses opérations"
            description="Pour une dépense jamais égale au prévu (électricité, frais bancaires…)."
            checked={r.actual}
            onChange={(e) => set({ actual: e.currentTarget.checked })}
          />
          <Checkbox
            label="Récurrente : reprise d’une année sur l’autre"
            checked={r.recurring}
            onChange={(e) => set({ recurring: e.currentTarget.checked })}
          />
        </Stack>
        <NumberInput
          label="Part pro"
          description="Dépense partagée (box, mobile) : saisis le montant facturé ; seule cette part compte en charge (IS, rémunération)."
          hideControls
          value={r.share}
          onChange={(v) => set({ share: Math.min(100, Math.max(1, Math.round(Number(v)) || 100)) })}
          min={1}
          max={100}
          allowNegative={false}
          allowDecimal={false}
          suffix=" %"
          w={160}
        />
        <Group justify="space-between" mt="xs">
          {original ? (
            <Button variant="subtle" color="red" onClick={remove} disabled={saving}>
              Supprimer
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!valid} loading={saving}>
              Enregistrer
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  )
}

// ---------------------------------------------------------------- Liste et tableau

type Indexed = Row & { index: number }
type Frequency = { key: string; label: string; rows: Indexed[]; months: number[]; year: number }

/** Charges regroupées par fréquence : tous les mois, certains mois, une fois, sans montant. */
function frequencies(rows: Row[], open: number): Frequency[] {
  const months = 13 - open
  const of = (r: Row) => {
    const n = r.months.filter((a, i) => i + 1 >= open && a > 0).length
    return n === 0 ? 'none' : n === 1 ? 'once' : n === months ? 'monthly' : 'some'
  }
  const LABELS: [string, string][] = [
    ['monthly', 'Tous les mois'],
    ['some', 'Certains mois'],
    ['once', 'Une fois dans l’année'],
    ['none', 'Sans montant'],
  ]
  const indexed = rows.map((r, index) => ({ ...r, index }))
  return LABELS.map(([key, label]) => {
    const rs = indexed
      .filter((r) => of(r) === key)
      .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }))
    const m = MONTHS.map((_, i) => sum(rs.map((r) => r.months[i])))
    return { key, label, rows: rs, months: m, year: sum(m) }
  }).filter((f) => f.rows.length > 0)
}

function ChargeRow({ r, open, onOpen }: { r: Row; open: number; onOpen: () => void }) {
  const year = sum(r.months)
  return (
    <UnstyledButton onClick={onOpen} w="100%" aria-label={`Modifier ${r.label}`} className="budget-line">
      <Group justify="space-between" wrap="nowrap" gap="xs" py={6} px="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" truncate>
            {r.label}
          </Text>
          <Group gap={4}>
            {r.vat && (
              <Badge size="xs" variant="outline" color="gray">
                TVA
              </Badge>
            )}
            {r.actual && (
              <Badge size="xs" variant="outline" color="blue">
                au réel
              </Badge>
            )}
            {r.share < 100 && (
              <Badge size="xs" variant="outline" color="orange">
                part pro {r.share} %
              </Badge>
            )}
            {!r.recurring && (
              <Badge size="xs" variant="outline" color="gray">
                ponctuelle
              </Badge>
            )}
          </Group>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <Text size="sm">{amountsSummary(r.months, false, open)}</Text>
          <Text size="xs" c="dimmed">
            {total(year)} sur l’année
            {r.share < 100 && `, ${total((year * r.share) / 100)} pour l’EURL`}
          </Text>
        </div>
      </Group>
    </UnstyledButton>
  )
}

function ListView({ groups, open, edit }: { groups: Frequency[]; open: number; edit: (i: number) => void }) {
  const [folded, setFolded] = useState<string[]>([])
  return (
    <Stack gap={4}>
      {groups.map((g) => {
        const shut = folded.includes(g.key)
        return (
          <div key={g.key}>
            <UnstyledButton
              w="100%"
              onClick={() => setFolded(shut ? folded.filter((k) => k !== g.key) : [...folded, g.key])}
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
                <Group gap={6} wrap="nowrap">
                  {shut ? <IconChevronRight size={16} /> : <IconChevronDown size={16} />}
                  <Text fw={600}>{g.label}</Text>
                  <Text size="xs" c="dimmed">
                    {g.rows.length}
                  </Text>
                </Group>
                <Text size="sm" fw={600} style={{ whiteSpace: 'nowrap' }}>
                  {total(g.year)}/an
                </Text>
              </Group>
            </UnstyledButton>
            <Collapse expanded={!shut}>
              <Stack gap={0} pl="md">
                {g.rows.map((r) => (
                  <ChargeRow key={r.index} r={r} open={open} onOpen={() => edit(r.index)} />
                ))}
              </Stack>
            </Collapse>
          </div>
        )
      })}
    </Stack>
  )
}

function TableView({ groups, open, edit }: { groups: Frequency[]; open: number; edit: (i: number) => void }) {
  const cell = (v: number) => (v ? total(v) : '—')
  return (
    <Table.ScrollContainer minWidth={1100}>
      <Table fz="sm" verticalSpacing={4} highlightOnHover stickyHeader>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Charge</Table.Th>
            {SHORT_MONTHS.map((m, i) => (
              <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                {m}
              </Table.Th>
            ))}
            <Table.Th ta="right">Année</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {groups.map((g) => [
            <Table.Tr key={g.key} bg="var(--mantine-color-default-hover)" fw={600}>
              <Table.Td>{g.label}</Table.Td>
              {g.months.map((v, i) => (
                <Table.Td key={i} ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {cell(v)}
                </Table.Td>
              ))}
              <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                {total(g.year)}
              </Table.Td>
            </Table.Tr>,
            ...g.rows.map((r) => (
              <Table.Tr key={r.index} onClick={() => edit(r.index)} style={{ cursor: 'pointer' }}>
                <Table.Td pl="lg">
                  <Text size="sm" truncate maw={220}>
                    {r.label}
                  </Text>
                </Table.Td>
                {r.months.map((a, i) => (
                  <Table.Td key={i} ta="right" c={a ? undefined : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>
                    {cell(a)}
                  </Table.Td>
                ))}
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {total(sum(r.months))}
                </Table.Td>
              </Table.Tr>
            )),
          ])}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

// ---------------------------------------------------------------- Carte

/**
 * Charges de la société : liste par fréquence (ou tableau des 12 mois, en lecture), et un
 * panneau pour ajouter ou modifier une charge. Chaque enregistrement est immédiat.
 */
export function CompanyCharges({ info, year, open }: { info: ParameterInfo<'CHARGES'>; year: number; open: number }) {
  const { setParameter } = useFinanceMutations()
  const phone = useMediaQuery('(max-width: 48em)')
  const [view, setView] = useState('list')
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const lock = lockBefore(open)
  const rows = (info.years.find((y) => y.year === year)?.value.items ?? []).map(toRow)
  // Montants enregistrés avant l'ouverture du compte : retirés au prochain enregistrement.
  const hadLocked = rows.some((r) => r.months.some((a, i) => i + 1 < open && a > 0))
  // Année la plus proche saisie, pour reprendre ses charges.
  const other = info.years
    .filter((y) => y.year !== year)
    .sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || b.year - a.year)[0]
  const save = (next: Row[], message: string) =>
    setParameter.mutate(
      { key: 'CHARGES', year, value: { items: next.map(lock).map(toCharge) } },
      {
        onSuccess: () => {
          notifications.show({ message })
          setEditing(null)
        },
      },
    )
  const groups = frequencies(rows, open)
  const yearTotal = sum(rows.map((r) => sum(r.months)))
  const proTotal = sum(rows.map((r) => (sum(r.months) * r.share) / 100))
  const copy = () =>
    modals.openConfirmModal({
      title: `Reprendre les charges ${other!.year} ?`,
      children: (
        <Text size="sm">
          Les charges récurrentes de {other!.year} remplacent celles de {year}
          {rows.length ? ` (${rows.length} aujourd’hui)` : ''}.
        </Text>
      ),
      labels: { confirm: 'Reprendre', cancel: 'Annuler' },
      onConfirm: () =>
        save(
          other!.value.items.filter((c) => c.recurring ?? true).map(toRow),
          `Charges récurrentes de ${other!.year} reprises.`,
        ),
    })

  return (
    <Card withBorder>
      <Group justify="space-between" mb="sm" gap="xs">
        <Title order={4}>Charges de la société</Title>
        <Group gap="xs">
          {!phone && rows.length > 0 && (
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
          <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setEditing('new')}>
            Ajouter
          </Button>
        </Group>
      </Group>
      {open > 1 && (
        <Text size="sm" c="dimmed" mb="xs">
          Compte de l’EURL ouvert en {MONTHS[open - 1].toLowerCase()} {year} : les mois d’avant sont verrouillés (à
          changer dans{' '}
          <Anchor component={Link} to="/finances/parametres?onglet=entreprise" size="sm">
            Paramètres → Entreprise
          </Anchor>
          ).
        </Text>
      )}
      {hadLocked && (
        <Alert color="orange" mb="xs">
          <Group justify="space-between" gap="xs">
            <Text size="sm">Des montants sont saisis avant l’ouverture du compte : ils ne comptent pas.</Text>
            <Button size="compact-xs" variant="light" color="orange" onClick={() => save(rows, 'Montants retirés.')}>
              Les retirer
            </Button>
          </Group>
        </Alert>
      )}

      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucune charge saisie pour {year}.
        </Text>
      ) : view === 'table' && !phone ? (
        <TableView groups={groups} open={open} edit={setEditing} />
      ) : (
        <ListView groups={groups} open={open} edit={setEditing} />
      )}

      {rows.length > 0 && (
        <Stack gap={2} mt="md" pt="sm" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
          <Group justify="space-between">
            <Text size="sm" fw={700}>
              Total des charges
            </Text>
            <Text size="sm" fw={700}>
              {total(yearTotal / (13 - open))}/mois · {total(yearTotal)}/an
            </Text>
          </Group>
          {proTotal < yearTotal - 0.5 && (
            <Group justify="space-between">
              <Text size="sm" c="dimmed">
                Charge de l’EURL (part pro des dépenses partagées)
              </Text>
              <Text size="sm" c="dimmed">
                {total(proTotal)}/an
              </Text>
            </Group>
          )}
        </Stack>
      )}

      {other && (
        <Group gap={6} mt="md">
          <Button size="compact-xs" variant="default" onClick={copy} loading={setParameter.isPending && editing === null}>
            Reprendre les charges récurrentes de {other.year}
          </Button>
        </Group>
      )}

      <Notes size="sm" mt="md">
        <Note term="Montants">HT, payés par l’EURL ; tels quels par la Trésorerie, leur total par la synthèse et l’IS.</Note>
        <Note term="TVA">prélevée TTC : le rapprochement du compte pro compare au montant HT + 20 %.</Note>
        <Note term="Au réel">
          les mois couverts par le relevé pro prennent le total des opérations rattachées ; les suivants gardent le
          montant saisi, une estimation.
        </Note>
        <Note term="Part pro">
          la Trésorerie et le rapprochement prennent le montant facturé en entier ; la synthèse, l’IS et la rémunération
          n’en comptent que la part pro.
        </Note>
      </Notes>

      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nouvelle charge' : 'Charge'}
        fullScreen={phone}
        size="lg"
      >
        {editing !== null && (
          <ChargeEditor
            key={editing}
            rows={rows}
            index={editing === 'new' ? null : editing}
            open={open}
            onSave={save}
            onClose={() => setEditing(null)}
            saving={setParameter.isPending}
          />
        )}
      </Modal>
      <style>{`.budget-line { border-radius: var(--mantine-radius-sm); } .budget-line:hover { background: var(--mantine-color-default-hover); }`}</style>
    </Card>
  )
}
