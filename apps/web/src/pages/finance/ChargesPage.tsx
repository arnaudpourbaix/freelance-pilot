import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { IconArrowsRight, IconPlus, IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from 'react-router'
import {
  MONTHS,
  euros,
  useFinanceMutations,
  useFinanceParameters,
  useFinanceSummary,
  type Charge,
  type Household,
  type ParameterInfo,
} from '../../finance.ts'
import { useYear } from './useYear.ts'
import { useUnsavedChanges } from '../../unsaved.ts'
import { Note, Notes } from '../../components/Notes.tsx'

const SHORT = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']

const round2 = (x: number) => Math.round(x * 100) / 100
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
const num = (v: string | number) => (typeof v === 'number' ? v : Number(v) || 0)

type Row = { label: string; months: number[]; recurring: boolean; vat: boolean; share: number; actual: boolean }

/** Montants mois par mois d'une charge ; une charge mensuelle est répartie au centime près. */
function toRow(c: Charge): Row {
  const recurring = c.recurring ?? true
  const vat = c.vat ?? false
  const share = c.share ?? 100
  const actual = c.actual ?? false
  if (c.months) return { label: c.label, months: [...c.months], recurring, vat, share, actual }
  if (c.month)
    return {
      label: c.label,
      months: MONTHS.map((_, i) => (i + 1 === c.month ? c.amount : 0)),
      recurring,
      vat,
      share,
      actual,
    }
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

/** Taux de cotisations et entreprise : onglet Entreprise des paramètres. */
const toParameters = (
  <Anchor component={Link} to="/finances/parametres?onglet=entreprise">
    Paramètres
  </Anchor>
)

/** Champ d'un montant du tableau, compact. */
function Cell({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number
  onChange: (v: number) => void
  label: string
  disabled?: boolean
}) {
  return (
    <NumberInput
      aria-label={label}
      disabled={disabled}
      size="xs"
      hideControls
      value={value || ''}
      onChange={(v) => onChange(Math.max(0, num(v)))}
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

/** Mois verrouillés (avant l'ouverture du compte de l'EURL) : rien n'y est payé. */
const lockBefore = (open: number) => (r: Row): Row => ({
  ...r,
  months: r.months.map((a, i) => (i + 1 < open ? 0 : a)),
})

/** Mention des mois verrouillés, sous le titre d'une carte. */
function LockNote({ open, year }: { open: number; year: number }) {
  if (open <= 1) return null
  return (
    <Text size="sm" c="dimmed" mb="xs">
      Compte de l’EURL ouvert en {MONTHS[open - 1].toLowerCase()} {year} : les mois d’avant sont
      verrouillés (à changer dans{' '}
      <Anchor component={Link} to="/finances/parametres?onglet=entreprise" size="sm">
        Paramètres → Entreprise
      </Anchor>
      ).
    </Text>
  )
}

function ChargesCard({ info, year, open }: { info: ParameterInfo<'CHARGES'>; year: number; open: number }) {
  const { setParameter } = useFinanceMutations()
  const own = info.years.find((y) => y.year === year)
  const lock = lockBefore(open)
  const saved = (own?.value.items ?? []).map(toRow)
  // Montants déjà enregistrés avant l'ouverture : retirés au prochain enregistrement.
  const hadLocked = saved.some((r) => r.months.some((a, i) => i + 1 < open && a > 0))
  const [rows, setRows] = useState<Row[]>(() => saved.map(lock))
  const [dirty, setDirty] = useState(hadLocked)
  const update = (next: Row[]) => {
    setRows(next)
    setDirty(true)
  }
  const setRow = (i: number, patch: Partial<Row>) => update(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  // Année la plus proche saisie, pour reprendre ses charges.
  const other = info.years
    .filter((y) => y.year !== year)
    .sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || b.year - a.year)[0]
  const invalid = rows.some((r) => !r.label.trim())
  const save = () =>
    setParameter.mutateAsync({ key: 'CHARGES', year, value: { items: rows.map(toCharge) } }).then(() => setDirty(false))
  useUnsavedChanges(dirty, invalid ? null : save)
  const totals = MONTHS.map((_, i) => sum(rows.map((r) => r.months[i])))
  // Part pro des dépenses partagées : ce qui compte en charge pour l'IS et la rémunération.
  const shared = rows.some((r) => r.share < 100)
  const proTotals = MONTHS.map((_, i) => sum(rows.map((r) => (r.months[i] * r.share) / 100)))

  return (
    <Card withBorder>
      <Group justify="space-between" mb="xs">
        <Title order={4}>Charges de la société</Title>
        <Group gap="xs">
          {other && (
            <Tooltip label={`Recopie les charges récurrentes de ${other.year}, à la place de celles-ci`}>
              <Button
                size="compact-sm"
                variant="default"
                onClick={() => update(other.value.items.filter((c) => c.recurring ?? true).map(toRow).map(lock))}
              >
                Reprendre {other.year}
              </Button>
            </Tooltip>
          )}
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<IconPlus size={14} />}
            onClick={() => update([...rows, { label: '', months: Array(12).fill(0), recurring: true, vat: true, share: 100, actual: false }])}
          >
            Ajouter une charge
          </Button>
        </Group>
      </Group>
      <Notes size="sm" mb="xs">
        <Note term="Montants">HT, payés par l’EURL, mois par mois (sa part seulement pour une charge partagée).</Note>
        <Note term="Utilisés">tels quels par la Trésorerie ; leur total sur l’année par la synthèse et l’IS.</Note>
        <Note term="Récurrentes">
          seules les charges récurrentes (abonnements, cotisations…) sont reprises d’une année sur l’autre.
        </Note>
        <Note term="Part pro">
          part de la dépense prise en charge par l’EURL (box internet, mobile partagés…). Saisis le montant facturé : la
          Trésorerie et le rapprochement le prennent en entier (le compte pro paie tout) ; la synthèse, l’IS et la
          rémunération n’en comptent que la part pro.
        </Note>
        <Note term="TVA">
          charge facturée avec TVA (20 %), donc prélevée TTC : le rapprochement du compte pro compare le prélèvement
          au montant HT + 20 %. Pas de TVA sur les assurances, la mutuelle, la prévoyance ni les frais bancaires.
        </Note>
        <Note term="Au réel">
          dépense qui ne sera jamais égale au prévu (électricité, frais bancaires…) : les mois couverts par le relevé du
          compte pro prennent le total des opérations rattachées à la charge (HT si elle est cochée TVA), à chaque
          import ou rattachement. Les mois suivants gardent le montant saisi, une estimation.
        </Note>
      </Notes>
      <LockNote open={open} year={year} />
      {hadLocked && (
        <Alert color="orange" mb="xs">
          Des montants étaient saisis avant l’ouverture du compte : ils sont retirés, enregistre pour
          confirmer.
        </Alert>
      )}
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucune charge saisie pour {year}.
        </Text>
      ) : (
        // Hauteur bornée : l'en-tête des mois reste visible en faisant défiler les charges.
        <Table.ScrollContainer minWidth={1520} maxHeight="calc(100vh - 220px)">
          <Table fz="sm" verticalSpacing={4} horizontalSpacing={4} stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Charge</Table.Th>
                <Table.Th ta="center">
                  <Tooltip label="Récurrente : reprise d’une année sur l’autre">
                    <span>Réc.</span>
                  </Tooltip>
                </Table.Th>
                <Table.Th ta="center">
                  <Tooltip label="Facturée avec TVA (20 %) : prélevée TTC sur le compte pro">
                    <span>TVA</span>
                  </Tooltip>
                </Table.Th>
                <Table.Th ta="center">
                  <Tooltip label="Au réel : les mois couverts par le relevé pro prennent ses opérations">
                    <span>Réel</span>
                  </Tooltip>
                </Table.Th>
                <Table.Th ta="center">
                  <Tooltip label="Part prise en charge par l’EURL : saisis le montant facturé, seule cette part compte en charge (IS, rémunération)">
                    <span>Part pro</span>
                  </Tooltip>
                </Table.Th>
                {SHORT.map((m, i) => (
                  <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                    {m}
                  </Table.Th>
                ))}
                <Table.Th ta="right">Année</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r, i) => (
                <Table.Tr key={i}>
                  <Table.Td>
                    <TextInput
                      aria-label="Libellé"
                      size="xs"
                      value={r.label}
                      onChange={(e) => setRow(i, { label: e.currentTarget.value })}
                      error={!r.label.trim()}
                      maxLength={80}
                      w={170}
                    />
                  </Table.Td>
                  <Table.Td ta="center">
                    <Checkbox
                      aria-label="Récurrente"
                      checked={r.recurring}
                      onChange={(e) => setRow(i, { recurring: e.currentTarget.checked })}
                      style={{ display: 'inline-block' }}
                    />
                  </Table.Td>
                  <Table.Td ta="center">
                    <Checkbox
                      aria-label="Facturée avec TVA"
                      checked={r.vat}
                      onChange={(e) => setRow(i, { vat: e.currentTarget.checked })}
                      style={{ display: 'inline-block' }}
                    />
                  </Table.Td>
                  <Table.Td ta="center">
                    <Checkbox
                      aria-label="Au réel"
                      checked={r.actual}
                      onChange={(e) => setRow(i, { actual: e.currentTarget.checked })}
                      style={{ display: 'inline-block' }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <NumberInput
                      aria-label="Part prise en charge par l’EURL"
                      size="xs"
                      hideControls
                      value={r.share}
                      onChange={(v) => setRow(i, { share: Math.min(100, Math.max(1, Math.round(num(v)) || 100)) })}
                      min={1}
                      max={100}
                      allowNegative={false}
                      allowDecimal={false}
                      suffix=" %"
                      w={64}
                      styles={{ input: { textAlign: 'right' } }}
                    />
                  </Table.Td>
                  {r.months.map((a, m) => (
                    <Table.Td key={m}>
                      <Cell
                        label={`${r.label || 'Charge'}, ${MONTHS[m].toLowerCase()}`}
                        disabled={m + 1 < open}
                        value={a}
                        onChange={(v) => setRow(i, { months: r.months.map((x, k) => (k === m ? v : x)) })}
                      />
                    </Table.Td>
                  ))}
                  <Table.Td ta="right" fw={600} style={{ whiteSpace: 'nowrap' }}>
                    {euros(sum(r.months))}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={2} wrap="nowrap">
                      <Tooltip
                        label={`Recopier le montant de ${MONTHS[open - 1].toLowerCase()} sur les mois suivants`}
                      >
                        <ActionIcon
                          variant="subtle"
                          aria-label="Même montant chaque mois"
                          onClick={() =>
                            setRow(i, { months: r.months.map((_, k) => (k + 1 < open ? 0 : r.months[open - 1])) })
                          }
                        >
                          <IconArrowsRight size={16} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label="Retirer">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label="Retirer"
                          onClick={() => update(rows.filter((_, j) => j !== i))}
                        >
                          <IconTrash size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr fw={700}>
                <Table.Td>Total</Table.Td>
                <Table.Td />
                <Table.Td />
                <Table.Td />
                <Table.Td />
                {totals.map((t, m) => (
                  <Table.Td key={m} ta="right" style={{ whiteSpace: 'nowrap' }}>
                    {euros(t)}
                  </Table.Td>
                ))}
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  {euros(sum(totals))}
                </Table.Td>
                <Table.Td />
              </Table.Tr>
              {shared && (
                <Table.Tr c="dimmed">
                  <Table.Td>
                    <Tooltip label="Part pro des dépenses partagées : ce qui compte pour l’IS et la rémunération">
                      <span>Charge de l’EURL</span>
                    </Tooltip>
                  </Table.Td>
                  <Table.Td />
                  <Table.Td />
                  <Table.Td />
                  <Table.Td />
                  {proTotals.map((t, m) => (
                    <Table.Td key={m} ta="right" style={{ whiteSpace: 'nowrap' }}>
                      {euros(t)}
                    </Table.Td>
                  ))}
                  <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                    {euros(sum(proTotals))}
                  </Table.Td>
                  <Table.Td />
                </Table.Tr>
              )}
            </Table.Tfoot>
          </Table>
        </Table.ScrollContainer>
      )}
      <Group justify="flex-end" mt="sm">
        {dirty && (
          <Button
            variant="default"
            onClick={() => {
              setRows(saved.map(lock))
              setDirty(hadLocked)
            }}
          >
            Annuler
          </Button>
        )}
        <Button
          disabled={!dirty || invalid}
          loading={setParameter.isPending}
          onClick={() => void save().catch(() => {})}
        >
          Enregistrer
        </Button>
      </Group>
    </Card>
  )
}

function UrssafCard({ info, year, open }: { info: ParameterInfo<'SOCIAL'>; year: number; open: number }) {
  const { setParameter } = useFinanceMutations()
  const own = info.years.find((y) => y.year === year)
  const [debits, setDebits] = useState<number[] | null>(own?.value.debits ?? null)
  const [dirty, setDirty] = useState(false)
  const update = (next: number[] | null) => {
    setDebits(next)
    setDirty(true)
  }
  const save = async () => {
    if (!own) return
    await setParameter.mutateAsync({ key: 'SOCIAL', year, value: { ...own.value, debits: debits?.map(round2) ?? null } })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Prélèvements URSSAF
      </Title>
      {!own ? (
        <Text size="sm" c="dimmed">
          Saisis d’abord le taux de cotisations {year} dans les {toParameters}.
        </Text>
      ) : (
        <Stack gap="xs">
          <Switch
            label="Saisir les prélèvements de l’année"
            description={
              <Notes inline>
                <Note term="Montants">
                  réellement prélevés, ou annoncés par l’échéancier : provisionnels, puis régularisation (en général
                  de juillet à septembre).
                </Note>
                <Note term="Trésorerie">ils y remplacent les cotisations lissées.</Note>
                <Note term="Écart">
                  avec les cotisations dues sur ta rémunération, il est régularisé l’année suivante.
                </Note>
              </Notes>
            }
            checked={debits !== null}
            onChange={(e) => update(e.currentTarget.checked ? Array(12).fill(0) : null)}
          />
          {debits && (
            <Table.ScrollContainer minWidth={1100}>
              <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    {SHORT.map((m, i) => (
                      <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                        {m}
                      </Table.Th>
                    ))}
                    <Table.Th ta="right">Année</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  <Table.Tr>
                    {debits.map((d, m) => (
                      <Table.Td key={m}>
                        <Cell
                          label={`Prélèvement URSSAF, ${MONTHS[m].toLowerCase()}`}
                          disabled={m + 1 < open}
                          value={d}
                          onChange={(v) => update(debits.map((x, k) => (k === m ? v : x)))}
                        />
                      </Table.Td>
                    ))}
                    <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
                      {euros(sum(debits))}
                    </Table.Td>
                  </Table.Tr>
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setDebits(own.value.debits ?? null)
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button
              disabled={!dirty}
              loading={setParameter.isPending}
              onClick={() => void save().catch(() => {})}
            >
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

function PayCard({ household, year, open }: { household?: Household; year: number; open: number }) {
  const { setHousehold } = useFinanceMutations()
  const empty = () => Array<number | null>(12).fill(null)
  const [payments, setPayments] = useState<(number | null)[]>(() => household?.payments ?? empty())
  const [perPayments, setPerPayments] = useState<(number | null)[]>(
    () => household?.companyPerPayments ?? empty(),
  )
  const [lifePayments, setLifePayments] = useState<(number | null)[]>(
    () => household?.companyLifeInsurancePayments ?? empty(),
  )
  const [dirty, setDirty] = useState(false)
  const setLife = (i: number, v: number | null) => {
    setLifePayments(lifePayments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const set = (i: number, v: number | null) => {
    setPayments(payments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const setPer = (i: number, v: number | null) => {
    setPerPayments(perPayments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const entered = payments.filter((p): p is number => p !== null)
  const perEntered = perPayments.filter((p): p is number => p !== null)
  // PER pro : ligne affichée s'il y en a un dans le plan ou déjà saisi.
  const showPer = !!household && (household.perCompany > 0 || perEntered.length > 0)
  const lifeEntered = lifePayments.filter((p): p is number => p !== null)
  // Assurance vie payée par l'EURL : pareil.
  const showLife = !!household && (household.companyLifeInsurance > 0 || lifeEntered.length > 0)
  const saved = (list: (number | null)[], n: number) =>
    n ? list.map((p, i) => (i + 1 < open || p === null ? null : round2(p))) : null
  const save = async () => {
    if (!household) return
    await setHousehold.mutateAsync({
      ...household,
      payments: saved(payments, entered.length),
      companyPerPayments: saved(perPayments, perEntered.length),
      companyLifeInsurancePayments: saved(lifePayments, lifeEntered.length),
    })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  const row = (
    label: string,
    list: (number | null)[],
    change: (i: number, v: number | null) => void,
    total: number,
  ) => (
    <Table.Tr>
      <Table.Td fw={600} style={{ whiteSpace: 'nowrap' }}>
        {label}
      </Table.Td>
      {list.map((p, m) => (
        <Table.Td key={m}>
          <NumberInput
            aria-label={`${label}, ${MONTHS[m].toLowerCase()}`}
            size="xs"
            hideControls
            disabled={m + 1 < open}
            placeholder="calculé"
            value={p ?? ''}
            onChange={(v) => change(m, v === '' ? null : Math.max(0, num(v)))}
            min={0}
            allowNegative={false}
            decimalScale={2}
            decimalSeparator=","
            thousandSeparator=" "
            w="100%"
            miw={72}
            styles={{ input: { textAlign: 'right' } }}
          />
        </Table.Td>
      ))}
      <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
        {euros(total)}
      </Table.Td>
    </Table.Tr>
  )
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Rémunération, PER pro et assurance vie versés
      </Title>
      {!household ? (
        <Text size="sm" c="dimmed">
          Saisis d’abord l’entreprise {year} dans les {toParameters}.
        </Text>
      ) : (
        <Stack gap="xs">
          <Notes size="sm">
            <Note>Virements réels de l’EURL vers ton compte personnel, ton PER pro et ton assurance vie.</Note>
            <Note term="Mois rempli">remplace le calcul de la Trésorerie (en bleu) ; mets 0 pour un mois sans versement.</Note>
            <Note term="Mois vide">reste calculé : le total de l’année, moins les mois remplis et les mois écoulés figés, réparti sur les autres (puis réserve, minimum).</Note>
            <Note term="Reste dû">si tous les mois sont remplis, ce qui manque sur la rémunération {year} est versé l’année suivante.</Note>
          </Notes>
          <Table.ScrollContainer minWidth={1100}>
            <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  {SHORT.map((m, i) => (
                    <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                      {m}
                    </Table.Th>
                  ))}
                  <Table.Th ta="right">Saisi</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {row('Rémunération', payments, set, sum(entered))}
                {showPer && row('PER pro', perPayments, setPer, sum(perEntered))}
                {showLife && row('Assurance vie', lifePayments, setLife, sum(lifeEntered))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setPayments(household.payments ?? empty())
                  setPerPayments(household.companyPerPayments ?? empty())
                  setLifePayments(household.companyLifeInsurancePayments ?? empty())
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button
              disabled={!dirty}
              loading={setHousehold.isPending}
              onClick={() => void save().catch(() => {})}
            >
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

/**
 * Dividendes bruts versés chaque mois par la société : sortis de sa trésorerie, comptés dans
 * le foyer de l'année (prélèvements, impôt, ressources CAF).
 */
function DividendsCard({ household, year, open }: { household?: Household; year: number; open: number }) {
  const { setHousehold } = useFinanceMutations()
  const { data: summary } = useFinanceSummary(year)
  const empty = () => Array<number | null>(12).fill(null)
  const [months, setMonths] = useState<(number | null)[]>(() => household?.dividends ?? empty())
  const [dirty, setDirty] = useState(false)
  const entered = months.filter((p): p is number => p !== null && p > 0)
  const save = async () => {
    if (!household) return
    await setHousehold.mutateAsync({
      ...household,
      dividends: entered.length ? months.map((p, i) => (i + 1 < open || !p ? null : round2(p))) : null,
    })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  const sasu = household?.legalForm === 'SASU'
  const d = summary?.dividends ?? null
  const toEnterprise = (
    <Anchor component={Link} to="/finances/parametres" size="sm">
      entreprise {year}
    </Anchor>
  )
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Dividendes versés
      </Title>
      {!household ? (
        <Text size="sm" c="dimmed">
          Saisis d’abord l’entreprise {year} dans les {toParameters}.
        </Text>
      ) : household.taxRegime === 'IR' ? (
        <Text size="sm" c="dimmed">
          En {year}, la société est à l’impôt sur le revenu : son bénéfice est imposé chez toi l’année où il est fait.
          Le sortir ensuite ne coûte rien de plus : pas de dividendes à suivre.
        </Text>
      ) : (
        <Stack gap="xs">
          <Notes size="sm">
            <Note>
              Montant brut décidé par l’associé unique (procès-verbal), le mois du virement : il sort du compte de la
              société, qui retient les prélèvements sociaux et l’acompte d’impôt de 12,8 % (formulaire 2777).
            </Note>
            <Note term="Avant">
              comptes de l’exercice approuvés (dans les 6 mois de la clôture), sur le bénéfice laissé les années
              précédentes ; versement au plus tard 9 mois après la clôture.
            </Note>
            <Note term="Foyer">
              comptés dans les revenus de l’année : impôt, ressources CAF (allocations de {year + 2}), revenu net.
            </Note>
            {sasu ? (
              <Note term="SASU">jamais de cotisations sociales, quel que soit le montant.</Note>
            ) : (
              <Note term="EURL">
                au-delà de 10 % du capital et du compte courant ({euros(0.1 * ((household.shareCapital ?? 0) + (household.currentAccount ?? 0)))}, voir l’{toEnterprise}), cotisations TNS au taux de l’année, sans droits, payées par la société avec les autres.
              </Note>
            )}
          </Notes>
          <Table.ScrollContainer minWidth={1100}>
            <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  {SHORT.map((m, i) => (
                    <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                      {m}
                    </Table.Th>
                  ))}
                  <Table.Th ta="right">Année</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                <Table.Tr>
                  <Table.Td fw={600} style={{ whiteSpace: 'nowrap' }}>
                    Brut
                  </Table.Td>
                  {months.map((p, m) => (
                    <Table.Td key={m}>
                      <NumberInput
                        aria-label={`Dividendes, ${MONTHS[m].toLowerCase()}`}
                        size="xs"
                        hideControls
                        disabled={m + 1 < open}
                        value={p ?? ''}
                        onChange={(v) => {
                          setMonths(months.map((x, k) => (k === m ? (v === '' ? null : Math.max(0, num(v))) : x)))
                          setDirty(true)
                        }}
                        min={0}
                        allowNegative={false}
                        decimalScale={2}
                        decimalSeparator=","
                        thousandSeparator=" "
                        w="100%"
                        miw={72}
                        styles={{ input: { textAlign: 'right' } }}
                      />
                    </Table.Td>
                  ))}
                  <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
                    {euros(sum(entered))}
                  </Table.Td>
                </Table.Tr>
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {d && !dirty && (
            <Notes size="sm">
              <Note term="Retenu au versement">
                {euros(d.socialLevies)} de prélèvements sociaux et {euros(d.withheld)} d’acompte d’impôt :{' '}
                <b>{euros(d.received)}</b> sur ton compte.
              </Note>
              {d.excess > 0.5 && (
                <Note term="Cotisations TNS">
                  {euros(d.excess)} au-delà du seuil de {euros(d.threshold ?? 0)} : environ {euros(d.contributions)}, payées
                  par l’EURL.
                </Note>
              )}
              <Note term="Impôt">
                {d.progressive
                  ? `au barème : ${euros(d.taxable)} ajoutés au revenu imposable (après abattement de 40 %), ${euros(d.deductible)} de CSG déductible ; l’acompte est déduit de l’impôt.`
                  : `prélèvement forfaitaire de 12,8 % (${euros(d.flatTax)}), déjà payé par l’acompte.`}
              </Note>
            </Notes>
          )}
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setMonths(household.dividends ?? empty())
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button disabled={!dirty} loading={setHousehold.isPending} onClick={() => void save().catch(() => {})}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

/** Charges de la société, prélèvements URSSAF et rémunération versée, mois par mois. */
export function ChargesPage() {
  const [year] = useYear()
  const { data, isPending, isError, error } = useFinanceParameters()
  const charges = data?.parameters.find((p) => p.key === 'CHARGES') as ParameterInfo<'CHARGES'> | undefined
  const social = data?.parameters.find((p) => p.key === 'SOCIAL') as ParameterInfo<'SOCIAL'> | undefined
  const household = data?.households.find((h) => h.year === year)
  const selfEmployed = (household?.selfEmployedIncome ?? null) !== null
  // Première année : mois d'ouverture du compte, les mois d'avant sont verrouillés.
  const open = household?.accountOpenMonth ?? 1
  // Remonter les cartes quand l'année ou les valeurs enregistrées changent.
  const stamp = (info?: ParameterInfo) =>
    `${year}-${open}-${info?.years.find((y) => y.year === year)?.updatedAt ?? ''}`
  return (
    <Stack>
      <Title order={2}>Charges et cotisations {year}</Title>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : selfEmployed ? (
        <Alert color="gray">
          {year} est en entreprise individuelle : pas de charges ni de cotisations de société à suivre.
        </Alert>
      ) : (
        <>
          {charges && <ChargesCard key={stamp(charges)} info={charges} year={year} open={open} />}
          {social && <UrssafCard key={stamp(social)} info={social} year={year} open={open} />}
          <PayCard
            key={`${year}-${open}-${JSON.stringify([household?.payments ?? null, household?.companyPerPayments ?? null, household?.companyLifeInsurancePayments ?? null])}-${!!household}`}
            household={household}
            year={year}
            open={open}
          />
          <DividendsCard
            key={`${year}-${open}-${JSON.stringify(household?.dividends ?? null)}-${!!household}`}
            household={household}
            year={year}
            open={open}
          />
        </>
      )}
    </Stack>
  )
}
