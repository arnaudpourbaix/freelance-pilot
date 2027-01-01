import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { DateInput } from '@mantine/dates'
import { useMediaQuery } from '@mantine/hooks'
import { modals } from '@mantine/modals'
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  MONTHS,
  decimal,
  euros,
  percent,
  useCashFlow,
  useFinanceMutations,
  useFinanceParameters,
  type CafValue,
  type ChargesValue,
  type Household,
  type ParameterInfo,
  type ParameterKey,
  type ParameterValues,
  type SocialValue,
  type TaxValue,
} from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { SharesCard } from '../../components/SharesCard.tsx'
import { useYear } from './useYear.ts'
import { CategoriesCard } from './CategoriesCard.tsx'
import { AccountsCard } from './AccountsCard.tsx'
import { MonthAmounts } from './MonthAmounts.tsx'

/** Simulateur officiel de revenus du dirigeant d'EURL (cotisations de l'année). */
const URSSAF_EURL_SIMULATOR = 'https://mon-entreprise.urssaf.fr/simulateurs/eurl'

/** Où trouver chaque valeur, et ce qu'elle désigne. */
const HELP: Record<ParameterKey, string> = {
  TAX: 'Loi de finances (impots.gouv.fr, « barème de l’impôt »). L’année est celle des REVENUS, pas de l’avis d’impôt : les revenus 2025 sont imposés sur l’avis 2026, avec le barème « revenus 2025 » paru début 2026.',
  CAF: 'caf.fr, « Allocations familiales » : plafonds pour 2 enfants (taux plein, taux divisé par 2), majoration par enfant supplémentaire, et ce que tu touches par mois au taux plein. L’année est celle des allocations (plafonds au 1er janvier), qui comptent les revenus de deux ans avant.',
  SOCIAL:
    'Cotisations sociales du gérant divisées par sa rémunération nette : à recaler chaque année avec le simulateur URSSAF ou les comptes de l’exercice.',
  CHARGES:
    'Charges annuelles de la société, déduites du chiffre d’affaires avant la rémunération. Hors TVA récupérable : HT pour les factures avec TVA (Hiway, comptable, matériel), montant payé pour les assurances, la mutuelle et la prévoyance (sans TVA).',
}

const num = (v: string | number) => (typeof v === 'number' ? v : Number(v) || 0)
/** Pourcentage saisi (46,2) ↔ taux stocké (0,462). */
const toPercent = (rate: number) => Math.round(rate * 100_000) / 1000
const fromPercent = (v: string | number) => Math.round(num(v) * 1000) / 100_000

function Amount(props: {
  label: ReactNode
  value: number
  onChange: (v: number) => void
  description?: ReactNode
}) {
  return (
    <NumberInput
      label={props.label}
      description={props.description}
      value={props.value}
      onChange={(v) => props.onChange(num(v))}
      min={0}
      allowNegative={false}
      thousandSeparator=" "
      suffix=" €"
    />
  )
}

function Rate(props: { label: ReactNode; value: number; onChange: (v: number) => void }) {
  return (
    <NumberInput
      label={props.label}
      value={toPercent(props.value)}
      onChange={(v) => props.onChange(fromPercent(v))}
      min={0}
      max={200}
      decimalScale={3}
      decimalSeparator=","
      suffix=" %"
    />
  )
}

// ---------------------------------------------------------------- Formulaires par clé

type EditorProps<K extends ParameterKey> = {
  value: ParameterValues[K]
  onChange: (v: ParameterValues[K]) => void
}

/** Bloc du barème : titre, explication, puis les champs. */
function Section({ title, children, note }: { title: string; note: ReactNode; children: ReactNode }) {
  return (
    <Paper withBorder p="sm">
      <Text fw={600} size="sm">
        {title}
      </Text>
      <Text size="xs" c="dimmed" mb="xs" component="div">
        {note}
      </Text>
      {children}
    </Paper>
  )
}

function TaxEditor({ value, onChange }: EditorProps<'TAX'>) {
  const set = (patch: Partial<TaxValue>) => onChange({ ...value, ...patch })
  const setBracket = (i: number, patch: Partial<TaxValue['brackets'][number]>) =>
    set({ brackets: value.brackets.map((b, j) => (j === i ? { ...b, ...patch } : b)) })
  const { allowance: a, decote: d } = value
  // Revenu à partir duquel l'abattement atteint son maximum, seuils de la décote.
  const allowanceCapFrom = a.rate ? a.max / a.rate : 0
  const decoteUntil = (amount: number) => (d.rate ? amount / d.rate : 0)
  return (
    <Stack>
      <Text size="sm">
        L’impôt se calcule en quatre étapes, dans cet ordre. Toutes les valeurs sont publiées
        chaque année avec le barème (service-public.fr ou impots.gouv.fr, « Barème de l’impôt
        sur le revenu »).
      </Text>

      <Section
        title="1. Abattement pour frais professionnels"
        note={
          <>
            Déduit de <b>chaque</b> salaire ou rémunération de gérant, personne par personne,
            avant le barème : {percent(a.rate)} du revenu, mais au moins {euros(a.min)} (petits
            revenus) et au plus {euros(a.max)} (atteint à partir de {euros(allowanceCapFrom)} de
            revenu). Exemple : {euros(60_000)} de rémunération donnent{' '}
            {euros(Math.min(a.max, Math.max(a.min, 60_000 * a.rate)))} d’abattement. Il sert aussi
            à calculer les ressources CAF.
          </>
        }
      >
        <SimpleGrid cols={3}>
          <Rate
            label="Taux"
            value={a.rate}
            onChange={(rate) => set({ allowance: { ...a, rate } })}
          />
          <Amount
            label="Minimum"
            value={a.min}
            onChange={(min) => set({ allowance: { ...a, min } })}
          />
          <Amount
            label="Maximum"
            value={a.max}
            onChange={(max) => set({ allowance: { ...a, max } })}
          />
        </SimpleGrid>
      </Section>

      <Section
        title="2. Tranches du barème"
        note={
          <>
            Le revenu imposable (après abattement et versements PER) est divisé par le nombre de
            parts ; chaque taux ne s’applique qu’à la partie du revenu par part comprise dans sa
            tranche, puis le résultat est multiplié par le nombre de parts. Exemple : avec une
            tranche à 11 % à partir de 11 497 € et la suivante à 29 315 €, 14 064 € par part
            paient (14 064 − 11 497) × 11 % = 282 € par part.
          </>
        }
      >
        <Table>
          <Table.Tbody>
            {value.brackets.map((b, i) => (
              <Table.Tr key={i}>
                <Table.Td>
                  <NumberInput
                    aria-label="À partir de"
                    value={b.from}
                    disabled={i === 0}
                    onChange={(v) => setBracket(i, { from: num(v) })}
                    min={0}
                    thousandSeparator=" "
                    prefix="à partir de "
                    suffix=" €"
                  />
                </Table.Td>
                <Table.Td w={120}>
                  <NumberInput
                    aria-label="Taux"
                    value={toPercent(b.rate)}
                    onChange={(v) => setBracket(i, { rate: fromPercent(v) })}
                    min={0}
                    max={100}
                    decimalSeparator=","
                    suffix=" %"
                  />
                </Table.Td>
                <Table.Td w={40}>
                  {i > 0 && (
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      aria-label="Retirer la tranche"
                      onClick={() => set({ brackets: value.brackets.filter((_, j) => j !== i) })}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <Button
          size="compact-sm"
          variant="subtle"
          leftSection={<IconPlus size={14} />}
          onClick={() => {
            const last = value.brackets.at(-1)!
            set({ brackets: [...value.brackets, { from: last.from + 1, rate: last.rate }] })
          }}
        >
          Ajouter une tranche
        </Button>
      </Section>

      <Section
        title="3. Plafond du quotient familial"
        note={
          <>
            Les parts des enfants baissent l’impôt, mais de {euros(value.halfPartCap)} au plus par
            demi-part au-delà des 2 parts du couple (1 part pour une personne seule). Exemple :
            avec 5 parts, 6 demi-parts en plus, la baisse est limitée à{' '}
            {euros(6 * value.halfPartCap)}. L’application compare l’impôt avec et sans ces parts
            et garde le plus élevé des deux calculs ; le plafond ne joue qu’avec des revenus
            élevés.
          </>
        }
      >
        <Amount
          label="Plafond par demi-part"
          value={value.halfPartCap}
          onChange={(halfPartCap) => set({ halfPartCap })}
        />
      </Section>

      <Section
        title="4. Décote"
        note={
          <>
            Réduction des petits impôts, calculée sur l’impôt après le quotient familial :
            montant − {percent(d.rate, 2)} de l’impôt. Couple : {euros(d.couple)} −{' '}
            {percent(d.rate, 2)} × impôt, si l’impôt est inférieur à{' '}
            {euros(decoteUntil(d.couple))} ; personne seule : {euros(d.single)} −{' '}
            {percent(d.rate, 2)} × impôt, sous {euros(decoteUntil(d.single))}. Exemple (couple) :
            un impôt de 1 412 € baisse de{' '}
            {euros(Math.max(0, d.couple - d.rate * 1_412))}.
          </>
        }
      >
        <SimpleGrid cols={3}>
          <Amount
            label="Personne seule"
            value={d.single}
            onChange={(single) => set({ decote: { ...d, single } })}
          />
          <Amount
            label="Couple"
            value={d.couple}
            onChange={(couple) => set({ decote: { ...d, couple } })}
          />
          <Rate label="Taux" value={d.rate} onChange={(rate) => set({ decote: { ...d, rate } })} />
        </SimpleGrid>
      </Section>
    </Stack>
  )
}

function CafEditor({ value, onChange }: EditorProps<'CAF'>) {
  const set = (patch: Partial<CafValue>) => onChange({ ...value, ...patch })
  return (
    <Stack>
      <SimpleGrid cols={{ base: 1, xs: 3 }}>
        <Amount
          label="Taux plein jusqu’à"
          description="Plafond pour 2 enfants"
          value={value.tier1}
          onChange={(tier1) => set({ tier1 })}
        />
        <Amount
          label="Taux divisé par 2 jusqu’à"
          description="Plafond pour 2 enfants"
          value={value.tier2}
          onChange={(tier2) => set({ tier2 })}
        />
        <Amount
          label="Par enfant supplémentaire"
          description="Ajouté aux deux plafonds"
          value={value.perExtraChild}
          onChange={(perExtraChild) => set({ perExtraChild })}
        />
      </SimpleGrid>
      <Table withTableBorder>
        <Table.Thead>
          <Table.Tr>
            <Table.Th fz="xs">Enfants</Table.Th>
            <Table.Th fz="xs" ta="right">
              Taux plein jusqu’à
            </Table.Th>
            <Table.Th fz="xs" ta="right">
              Taux divisé par 2 jusqu’à
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {[2, 3, 4, 5].map((n) => (
            <Table.Tr key={n}>
              <Table.Td fz="sm">{n}</Table.Td>
              <Table.Td fz="sm" ta="right">
                {euros(value.tier1 + (n - 2) * value.perExtraChild)}
              </Table.Td>
              <Table.Td fz="sm" ta="right">
                {euros(value.tier2 + (n - 2) * value.perExtraChild)}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed">
        Au-delà du second plafond : taux divisé par 4.
      </Text>
      <NumberInput
        label="Allocations familiales par mois, au taux plein"
        description="Le montant pour ta famille, sous le premier plafond (facultatif). L’application le divise par 2 ou 4 selon les ressources projetées."
        value={value.monthly ?? ''}
        onChange={(v) => set({ monthly: v === '' ? null : num(v) })}
        min={0}
        decimalScale={2}
        decimalSeparator=","
        thousandSeparator=" "
        suffix=" €"
      />
    </Stack>
  )
}

function SocialEditor({ value, onChange }: EditorProps<'SOCIAL'>) {
  const [contributions, setContributions] = useState<string | number>('')
  const [net, setNet] = useState<string | number>('')
  const computed = num(net) > 0 && num(contributions) > 0 ? num(contributions) / num(net) : null
  return (
    <Stack>
      <Rate
        label="Cotisations / rémunération nette"
        value={value.rate}
        onChange={(rate) => onChange({ ...value, rate })}
      />
      <Notes size="sm">
        <Note
          term={
            <Anchor component={Link} to="/finances/charges" size="sm">
              Charges et cotisations
            </Anchor>
          }
        >
          l’application y estime ce taux avec le modèle de l’URSSAF, et l’applique en un clic.
        </Note>
        <Note>Pour le calculer toi-même, deux montants suffisent : cotisations sociales et rémunération nette du gérant.</Note>
        <Note
          term={
            <Anchor href={URSSAF_EURL_SIMULATOR} target="_blank" rel="noopener noreferrer" size="sm">
              Simulateur URSSAF pour dirigeant d’EURL
            </Anchor>
          }
        >
          gratuit, sans compte. Choisir « Impôt sur les sociétés », saisir une rémunération nette proche de celle
          prévue (le taux varie un peu avec le revenu), puis reporter les cotisations et la rémunération nette
          ci-dessous.
        </Note>
        <Note term="Ou les comptes de l’exercice clôturé">
          (expert-comptable) : rémunération du gérant (compte 644) et ses cotisations sociales personnelles (compte
          646).
        </Note>
      </Notes>
      <Group align="flex-end" gap="xs">
        <NumberInput
          label="Cotisations"
          value={contributions}
          onChange={setContributions}
          thousandSeparator=" "
          suffix=" €"
          w={150}
        />
        <NumberInput
          label="Rémunération nette"
          value={net}
          onChange={setNet}
          thousandSeparator=" "
          suffix=" €"
          w={170}
        />
        <Button
          variant="light"
          disabled={computed === null}
          onClick={() =>
            computed !== null && onChange({ ...value, rate: Math.round(computed * 10_000) / 10_000 })
          }
        >
          {computed === null ? 'Calculer' : `Prendre ${percent(computed, 2)}`}
        </Button>
      </Group>
      <Group align="flex-start">
        <DateInput
          label="Création de la société"
          description="Pour l’estimation : la première année compte au prorata"
          valueFormat="DD/MM/YYYY"
          locale="fr"
          clearable
          value={value.created ?? null}
          onChange={(created) => onChange({ ...value, created, ...(created ? {} : { acre: false }) })}
        />
        <Switch
          label="ACRE"
          description="Aide à la création : cotisations réduites 12 mois"
          disabled={!value.created}
          checked={value.acre ?? false}
          onChange={(e) => onChange({ ...value, acre: e.currentTarget.checked })}
          mt="lg"
        />
      </Group>
      <Text size="sm" c="dimmed">
        Les prélèvements URSSAF réels, mois par mois, se saisissent dans{' '}
        <Anchor component={Link} to="/finances/charges" size="sm">
          Charges et cotisations
        </Anchor>
        .
      </Text>
    </Stack>
  )
}

/** Paiement d'une charge : chaque mois (0), ou une fois dans le mois choisi. */
const SCHEDULES = [
  { value: '0', label: 'Chaque mois' },
  ...MONTHS.map((m, i) => ({ value: String(i + 1), label: `En ${m.toLowerCase()}` })),
]

function ChargesEditor({ value, onChange }: EditorProps<'CHARGES'>) {
  const setItem = (i: number, patch: Partial<ChargesValue['items'][number]>) =>
    onChange({ items: value.items.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const monthly = value.items.filter((c) => !c.month).reduce((s, c) => s + c.amount / 12, 0)
  return (
    <Stack gap="xs">
      <Table.ScrollContainer minWidth={640}>
        <Table verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Libellé</Table.Th>
              <Table.Th w={170}>Paiement</Table.Th>
              <Table.Th w={170}>Montant</Table.Th>
              <Table.Th w={110} ta="right">
                Sur l’année
              </Table.Th>
              <Table.Th w={40} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {value.items.map((c, i) => (
              <Table.Tr key={i}>
                <Table.Td>
                  <TextInput
                    aria-label="Libellé"
                    placeholder="Mutuelle, CFE, internet (50 %)…"
                    value={c.label}
                    maxLength={80}
                    onChange={(e) => setItem(i, { label: e.currentTarget.value })}
                  />
                </Table.Td>
                <Table.Td>
                  <Select
                    aria-label="Paiement"
                    data={SCHEDULES}
                    value={String(c.month ?? 0)}
                    onChange={(v) => {
                      const month = Number(v) || null
                      // Le montant saisi reste celui affiché : par mois devient annuel, et inversement.
                      const shown = c.month ? c.amount : c.amount / 12
                      setItem(i, { month, amount: month ? shown : shown * 12 })
                    }}
                    allowDeselect={false}
                  />
                </Table.Td>
                <Table.Td>
                  <NumberInput
                    aria-label={c.month ? 'Montant annuel' : 'Montant par mois'}
                    value={c.month ? c.amount : Math.round((c.amount / 12) * 100) / 100}
                    onChange={(v) => setItem(i, { amount: c.month ? num(v) : num(v) * 12 })}
                    min={0}
                    decimalScale={2}
                    thousandSeparator=" "
                    suffix={c.month ? ' €' : ' € / mois'}
                  />
                </Table.Td>
                <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                  <Text size="sm">{euros(c.amount)}</Text>
                </Table.Td>
                <Table.Td>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label="Retirer"
                    onClick={() => onChange({ items: value.items.filter((_, j) => j !== i) })}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Group justify="space-between">
        <Button
          size="compact-sm"
          variant="subtle"
          leftSection={<IconPlus size={14} />}
          onClick={() => onChange({ items: [...value.items, { label: '', amount: 0, month: null }] })}
        >
          Ajouter une charge
        </Button>
        <Text size="sm" fw={600}>
          Chaque mois : {euros(monthly)} · Total sur l’année :{' '}
          {euros(value.items.reduce((s, c) => s + c.amount, 0))}
        </Text>
      </Group>
    </Stack>
  )
}

const EMPTY: ParameterValues = {
  TAX: {
    brackets: [{ from: 0, rate: 0 }],
    halfPartCap: 0,
    decote: { single: 0, couple: 0, rate: 0.4525 },
    allowance: { rate: 0.1, min: 0, max: 0 },
  },
  CAF: { tier1: 0, tier2: 0, perExtraChild: 0, monthly: null },
  SOCIAL: { rate: 0 },
  CHARGES: { items: [] },
}

function Editor<K extends ParameterKey>({
  k,
  value,
  onChange,
}: {
  k: K
  value: ParameterValues[K]
  onChange: (v: ParameterValues[K]) => void
}) {
  // Le type de value suit la clé : les conversions ne servent qu'au compilateur.
  const p: unknown = { value, onChange }
  switch (k) {
    case 'TAX':
      return <TaxEditor {...(p as EditorProps<'TAX'>)} />
    case 'CAF':
      return <CafEditor {...(p as EditorProps<'CAF'>)} />
    case 'SOCIAL':
      return <SocialEditor {...(p as EditorProps<'SOCIAL'>)} />
    default:
      return <ChargesEditor {...(p as EditorProps<'CHARGES'>)} />
  }
}

/** Liste libellé → valeur, sur deux colonnes. */
function Facts({ rows, dimmed }: { rows: [ReactNode, ReactNode][]; dimmed?: boolean }) {
  return (
    <Table mt="xs" verticalSpacing={4} withRowBorders={false} c={dimmed ? 'dimmed' : undefined}>
      <Table.Tbody>
        {rows.map(([label, value], i) => (
          <Table.Tr key={i}>
            <Table.Td fz="sm" c="dimmed" w="45%" style={{ verticalAlign: 'top' }}>
              {label}
            </Table.Td>
            <Table.Td fz="sm">{value}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  )
}

/** Tranches lisibles : « de 11 600 € à 29 579 € : 11 % ». */
function brackets(v: TaxValue) {
  const sorted = [...v.brackets].sort((a, b) => a.from - b.from)
  return sorted.map((b, i) => {
    const next = sorted[i + 1]
    const range =
      i === 0 && next
        ? `jusqu’à ${euros(next.from)}`
        : next
          ? `de ${euros(b.from)} à ${euros(next.from)}`
          : `au-delà de ${euros(b.from)}`
    return (
      <div key={b.from}>
        {range} : <b>{percent(b.rate, 2)}</b>
      </div>
    )
  })
}

/** Contenu d'une valeur annuelle, présenté pour être relu d'un coup d'œil. */
function ParameterView<K extends ParameterKey>({
  k,
  value,
  kids,
  dimmed,
}: {
  k: K
  value: ParameterValues[K]
  /** Enfants à charge du foyer de l'année (CAF), s'il est saisi. */
  kids: number | null
  dimmed: boolean
}) {
  switch (k) {
    case 'TAX': {
      const v = value as TaxValue
      return (
        <Facts
          dimmed={dimmed}
          rows={[
            [
              'Abattement pour frais professionnels',
              `${percent(v.allowance.rate)} par salaire, entre ${euros(v.allowance.min)} et ${euros(v.allowance.max)}`,
            ],
            ['Tranches (par part)', brackets(v)],
            ['Plafond du quotient familial', `${euros(v.halfPartCap)} par demi-part au-delà du couple`],
            [
              'Décote',
              `${euros(v.decote.single)} (seul) ou ${euros(v.decote.couple)} (couple), moins ${percent(v.decote.rate, 2)} de l’impôt`,
            ],
          ]}
        />
      )
    }
    case 'CAF': {
      const v = value as CafValue
      const extra = kids !== null && kids >= 2 ? (kids - 2) * v.perExtraChild : null
      const rows: [ReactNode, ReactNode][] = [
        [
          'Plafonds pour 2 enfants',
          <>
            taux plein jusqu’à <b>{euros(v.tier1)}</b>, moitié jusqu’à <b>{euros(v.tier2)}</b>, quart
            au-delà
          </>,
        ],
        ['Par enfant supplémentaire', `+ ${euros(v.perExtraChild)} sur chaque plafond`],
      ]
      if (extra !== null)
        rows.push([
          `Pour tes ${kids} enfants`,
          <>
            <b>{euros(v.tier1 + extra)}</b> et <b>{euros(v.tier2 + extra)}</b>
          </>,
        ])
      rows.push([
        'Allocations au taux plein',
        v.monthly === null ? 'non saisies' : `${euros(v.monthly)} par mois pour le foyer`,
      ])
      return <Facts dimmed={dimmed} rows={rows} />
    }
    case 'SOCIAL': {
      const v = value as SocialValue
      const debits = v.debits?.map((d, i) => [i, d] as const).filter(([, d]) => d > 0)
      return (
        <Facts
          dimmed={dimmed}
          rows={[
            ['Taux', `${percent(v.rate, 2)} de la rémunération nette`],
            ...(v.created
              ? [
                  [
                    'Création de la société',
                    `${v.created.split('-').reverse().join('/')}, ${v.acre ? 'avec' : 'sans'} ACRE`,
                  ] as [ReactNode, ReactNode],
                ]
              : []),
            [
              'Prélèvements URSSAF',
              !v.debits ? (
                'non saisis (cotisations lissées)'
              ) : (
                <>
                  {debits!.length
                    ? debits!.map(([i, d]) => `${MONTHS[i].toLowerCase()} ${euros(d)}`).join(' · ')
                    : 'aucun'}{' '}
                  (<b>{euros(v.debits.reduce((t, d) => t + d, 0))}</b> sur l’année)
                </>
              ),
            ],
          ]}
        />
      )
    }
    default: {
      const v = value as ChargesValue
      const monthly = v.items.filter((c) => !c.month).reduce((s, c) => s + c.amount / 12, 0)
      return (
        <Facts
          dimmed={dimmed}
          rows={[
            ...v.items.map(
              (c) =>
                [
                  c.label,
                  c.month
                    ? `${euros(c.amount)} en ${MONTHS[c.month - 1].toLowerCase()}`
                    : `${euros(c.amount / 12)} par mois (${euros(c.amount)} sur l’année)`,
                ] as [ReactNode, ReactNode],
            ),
            [
              <b key="total">Total</b>,
              <b key="total">
                {euros(monthly)} par mois
                {v.items.some((c) => c.month) && ' plus les charges ponctuelles'},{' '}
                {euros(v.items.reduce((s, c) => s + c.amount, 0))} sur l’année
              </b>,
            ],
          ]}
        />
      )
    }
  }
}

/**
 * Valeur retenue pour une année (même règle que la synthèse) : la sienne, sinon
 * rien. Un barème officiel pas encore publié (année après celle attendue) reprend
 * le plus récent avant lui.
 */
function pick<T extends { year: number }>(rows: T[], year: number, publishedUntil?: number) {
  const own = rows.find((r) => r.year === year)
  if (own) return { row: own, own: true }
  if (publishedUntil === undefined || year <= publishedUntil) return null
  const before = rows.filter((r) => r.year < year).sort((a, b) => b.year - a.year)[0]
  return before ? { row: before, own: false } : null
}

/** Point de départ d'une saisie : la valeur de l'année la plus proche. */
const nearest = <T extends { year: number }>(rows: T[], year: number) =>
  [...rows].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year) || b.year - a.year)[0]

/** Années saisies, pour passer de l'une à l'autre. */
function OtherYears({ years, year }: { years: number[]; year: number }) {
  const [, setYear] = useYear()
  const others = years.filter((y) => y !== year).sort((a, b) => a - b)
  if (!others.length) return null
  return (
    <Text size="xs" c="dimmed" mt="xs">
      Autres années saisies :{' '}
      {others.map((y, i) => (
        <span key={y}>
          {i > 0 && ', '}
          <Anchor component="button" size="xs" onClick={() => setYear(y)}>
            {y}
          </Anchor>
        </span>
      ))}
    </Text>
  )
}

/** En-tête commun : titre, aide, et état de la valeur de l'année. */
function YearCardHeader({
  title,
  help,
  year,
  income = false,
  state,
  actions,
}: {
  title: string
  /** Année de revenus (sinon année d'application). */
  income?: boolean
  help: string
  year: number
  state: { own: boolean; from: number } | null
  actions: ReactNode
}) {
  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <div>
        <Group gap="xs">
          <Title order={4}>
            {title} {income ? `(revenus ${year}, avis d’impôt ${year + 1})` : year}
          </Title>
          {state && !state.own && (
            <Tooltip label={`Barème ${year} pas encore publié : celui de ${state.from} est repris`}>
              <Badge color="orange" variant="light">
                Reprise de {state.from}
              </Badge>
            </Tooltip>
          )}
          {!state && (
            <Badge color="red" variant="light">
              Non saisi
            </Badge>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          {help}
        </Text>
      </div>
      {/* Le texte d'aide à côté ne doit pas comprimer les boutons. */}
      <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
        {actions}
      </Group>
    </Group>
  )
}

function DeleteButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  return (
    <Tooltip label="Supprimer">
      <ActionIcon
        variant="subtle"
        color="red"
        aria-label="Supprimer"
        onClick={() =>
          modals.openConfirmModal({
            title: `Supprimer ${label} ?`,
            labels: { confirm: 'Supprimer', cancel: 'Annuler' },
            confirmProps: { color: 'red' },
            onConfirm,
          })
        }
      >
        <IconTrash size={16} />
      </ActionIcon>
    </Tooltip>
  )
}

/** Modifier la valeur de l'année, ou la saisir à partir de celle reprise. */
function EditButton({ own, year, onClick }: { own: boolean; year: number; onClick: () => void }) {
  return own ? (
    <Button size="compact-sm" variant="light" leftSection={<IconPencil size={14} />} onClick={onClick}>
      Modifier
    </Button>
  ) : (
    <Button size="compact-sm" leftSection={<IconPlus size={14} />} onClick={onClick}>
      Saisir {year}
    </Button>
  )
}

function ParameterModal({
  info,
  year,
  value: initialValue,
  onClose,
}: {
  info: ParameterInfo
  year: number
  value: ParameterValues[ParameterKey]
  onClose: () => void
}) {
  const mobile = useMediaQuery('(max-width: 48em)')
  const { setParameter } = useFinanceMutations()
  const [value, setValue] = useState(initialValue)
  const yearLabel = info.yearOf === 'income' ? `revenus ${year}` : String(year)
  return (
    <Modal
      opened
      onClose={onClose}
      title={`${info.label} (${yearLabel})`}
      // Les charges se saisissent en tableau : la fenêtre prend presque toute la largeur.
      size={info.key === 'CHARGES' ? 'min(64rem, 95vw)' : 'lg'}
      fullScreen={mobile}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {HELP[info.key]}
        </Text>
        <Editor k={info.key} value={value} onChange={setValue} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={setParameter.isPending}
            onClick={() =>
              setParameter.mutate({ key: info.key, year, value }, { onSuccess: onClose })
            }
          >
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function ParameterCard({
  info,
  year,
  households,
}: {
  info: ParameterInfo
  year: number
  households: Household[]
}) {
  const { removeParameter } = useFinanceMutations()
  const [editing, setEditing] = useState(false)
  const official = info.key === 'TAX' || info.key === 'CAF'
  const current = pick(info.years, year, official ? info.expectedYear : undefined)
  const own = current?.own ?? false
  // Année en entreprise individuelle : le bénéfice déclaré remplace la rémunération
  // calculée, charges et cotisations de la société ne servent pas.
  const selfEmployed =
    (info.key === 'CHARGES' || info.key === 'SOCIAL') &&
    (households.find((h) => h.year === year)?.selfEmployedIncome ?? null) !== null
  if (selfEmployed) {
    return (
      <Card withBorder>
        <Group justify="space-between" wrap="nowrap">
          <Group gap="xs">
            <Title order={4} c="dimmed">
              {info.label} (revenus {year})
            </Title>
            <Badge color="gray" variant="light">
              Sans objet
            </Badge>
          </Group>
          {own && (
            <DeleteButton
              label={`${info.label.toLowerCase()} ${year}`}
              onConfirm={() => removeParameter.mutate({ key: info.key, year })}
            />
          )}
        </Group>
        <Notes>
          <Note>
            En {year}, tu étais en entreprise individuelle (statut du foyer) : ton bénéfice déclaré remplace la
            rémunération calculée, cette valeur ne sert pas.
          </Note>
          {own && <Note>Celle saisie peut être supprimée.</Note>}
        </Notes>
      </Card>
    )
  }
  return (
    <Card withBorder>
      <YearCardHeader
        title={info.label}
        help={HELP[info.key]}
        year={year}
        income={info.yearOf === 'income'}
        state={current && { own, from: current.row.year }}
        actions={
          <>
            <EditButton own={own} year={year} onClick={() => setEditing(true)} />
            {own && (
              <DeleteButton
                label={`${info.label.toLowerCase()} ${year}`}
                onConfirm={() => removeParameter.mutate({ key: info.key, year })}
              />
            )}
          </>
        }
      />
      {current ? (
        <ParameterView
          k={info.key}
          value={current.row.value}
          kids={households.find((h) => h.year === year)?.cafChildren ?? null}
          dimmed={!own}
        />
      ) : (
        <Text size="sm" mt="xs" c="dimmed">
          Aucune valeur saisie.
        </Text>
      )}
      <OtherYears years={info.years.map((y) => y.year)} year={year} />
      {editing && (
        <ParameterModal
          info={info}
          year={year}
          // Valeur de l'année la plus proche (ou vide) comme point de départ.
          value={structuredClone(
            (current?.row ?? nearest(info.years, year))?.value ?? EMPTY[info.key],
          )}
          onClose={() => setEditing(false)}
        />
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- Foyer

function HouseholdModal({ household, onClose }: { household: Household; onClose: () => void }) {
  const { setHousehold } = useFinanceMutations()
  const [h, setH] = useState(household)
  const set = (patch: Partial<Household>) => setH({ ...h, ...patch })
  return (
    <Modal opened onClose={onClose} title={`Foyer (revenus ${h.year}, avis d’impôt ${h.year + 1})`}>
      <Stack>
        <Switch
          label="Marié ou pacsé (imposition commune)"
          checked={h.couple}
          onChange={(e) => set({ couple: e.currentTarget.checked })}
        />
        <SimpleGrid cols={2}>
          <NumberInput
            label="Parts fiscales"
            value={h.taxParts}
            onChange={(v) => set({ taxParts: num(v) })}
            min={1}
            max={20}
            step={0.5}
            decimalScale={1}
            decimalSeparator=","
          />
          <NumberInput
            label="Enfants à charge (CAF)"
            value={h.cafChildren}
            onChange={(v) => set({ cafChildren: num(v) })}
            min={0}
            max={20}
            allowDecimal={false}
          />
        </SimpleGrid>
        <Amount
          label="Salaire net imposable annuel du conjoint"
          description={
            <Notes inline>
              <Note>Cumul « net imposable » de la fiche de paie de décembre (ou salaires préremplis de la déclaration de revenus).</Note>
              <Note term="Ni le brut, ni le net à payer">l’abattement pour frais professionnels est appliqué par l’application.</Note>
            </Notes>
          }
          value={h.partnerIncome}
          onChange={(partnerIncome) => set({ partnerIncome })}
        />
        <NumberInput
          label="Net à payer avant impôt annuel du conjoint"
          description={
            <Notes inline>
              <Note>Cumul « net à payer avant impôt sur le revenu » des fiches de paie : ce qui arrive sur le compte.</Note>
              <Note term="Rentrées du foyer">il est un peu plus bas que le net imposable (CSG non déductible et CRDS).</Note>
            </Notes>
          }
          withAsterisk
          error={h.partnerNet === null ? 'Obligatoire' : undefined}
          value={h.partnerNet ?? ''}
          onChange={(v) => set({ partnerNet: v === '' ? null : num(v) })}
          min={0}
          allowNegative={false}
          allowDecimal={false}
          thousandSeparator=" "
          suffix=" €"
        />
        <div>
          <SimpleGrid cols={2}>
            <Amount
              label="PER perso toi (6NS)"
              value={h.perSelf}
              onChange={(perSelf) => set({ perSelf })}
            />
            <Amount
              label="PER perso conjoint (6NT)"
              value={h.perPartner}
              onChange={(perPartner) => set({ perPartner })}
            />
          </SimpleGrid>
          <Notes mt={4}>
            <Note>Versements PER déductibles du revenu imposable.</Note>
            <Note term={`Avis d’impôt ${h.year + 1} (revenus ${h.year})`}>
              prends le <b>montant retenu</b>, pas le montant déclaré : la déduction est plafonnée pour chaque
              déclarant, et seul le montant retenu est retiré du revenu imposable.
            </Note>
            <Note term="Année en cours">
              mets les versements prévus, dans la limite du « plafond épargne retraite » indiqué sur l’avis.
            </Note>
            <Note term="CAF">sans effet sur les ressources.</Note>
            <Note term="PER pro">payé par l’EURL, il se saisit avec l’entreprise.</Note>
          </Notes>
        </div>
        <div>
          <SimpleGrid cols={2}>
            <NumberInput
              label="Plafond PER toi"
              value={h.perCeiling ?? ''}
              onChange={(v) => set({ perCeiling: v === '' ? null : num(v) })}
              min={0}
              allowNegative={false}
              thousandSeparator=" "
              suffix=" €"
            />
            <NumberInput
              label="Plafond PER conjoint"
              value={h.perCeilingPartner ?? ''}
              onChange={(v) => set({ perCeilingPartner: v === '' ? null : num(v) })}
              min={0}
              allowNegative={false}
              thousandSeparator=" "
              suffix=" €"
            />
          </SimpleGrid>
          <Notes mt={4}>
            <Note term={`Avis d’impôt ${h.year} (revenus ${h.year - 1})`}>
              cadre « plafond épargne retraite », dernière ligne, « Plafond pour les cotisations versées en {h.year} »,
              colonnes Déclar. 1 et Déclar. 2.
            </Note>
            <Note term="« Après mutualisation »">ces lignes portent sur l’année précédente.</Note>
            <Note term="Mutualisation (case 6QR)">le foyer peut déduire jusqu’à la somme des deux.</Note>
            <Note term="Vides">inconnus, la page Optimisation ne contrôle pas le plafond.</Note>
          </Notes>
        </div>
        <Amount
          label="Réductions et crédits d’impôt"
          description={
            <Notes inline>
              <Note>Dons, frais de scolarité, emploi à domicile… : « Total des réductions d’impôt » de l’avis {h.year + 1}, ou estimation.</Note>
              <Note term="Calcul">retirés de l’impôt après décote, sans le rendre négatif.</Note>
            </Notes>
          }
          value={h.taxReductions}
          onChange={(taxReductions) => set({ taxReductions })}
        />
        <div>
          <Text size="sm" fw={500}>
            Épargne programmée
          </Text>
          <Notes inline>
            <Note>Versements depuis le compte courant, retirés du reste du mois ; PER perso déjà saisi au-dessus.</Note>
            <Note term="Réel">les opérations classées en « Épargne » remplacent ces montants pour les mois couverts par les relevés.</Note>
            <Note term="Le reste">s’accumule sur le compte courant : voir le Budget, la Trésorerie et les comptes du foyer de la Synthèse annuelle.</Note>
          </Notes>
        </div>
        <Amount
          label="Assurances vie, par mois"
          description="Versements automatiques chaque mois sur tes assurances vie (tous contrats)."
          value={h.scheduledSavings}
          onChange={(scheduledSavings) => set({ scheduledSavings })}
        />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Livrets
          </Text>
          <MonthAmounts
            initial={h.savingsTransfers ?? Array<number>(12).fill(0)}
            onChange={(savingsTransfers) => set({ savingsTransfers })}
          />
        </div>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={setHousehold.isPending}
            disabled={h.partnerNet === null}
            onClick={() => setHousehold.mutate(h, { onSuccess: onClose })}
          >
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

const EMPTY_HOUSEHOLD: Omit<Household, 'year'> = {
  couple: true,
  taxParts: 2,
  cafChildren: 0,
  partnerIncome: 0,
  partnerNet: null,
  perSelf: 0,
  perPartner: 0,
  selfEmployedIncome: null,
  taxReductions: 0,
  perCeiling: null,
  perCeilingPartner: null,
  perCompany: 0,
  companyLifeInsurance: 0,
  scheduledSavings: 0,
  savingsTransfers: null,
  retainedProfit: 0,
  openingCash: null,
  cashFloor: 0,
  minPay: null,
  accountOpenMonth: null,
  payments: null,
  legalForm: 'EURL',
  taxRegime: 'IS',
  shareCapital: 0,
  currentAccount: 0,
  dividends: null,
  dividendsProgressive: false,
}

function HouseholdCard({ households, year }: { households: Household[]; year: number }) {
  const { removeHousehold } = useFinanceMutations()
  const [editing, setEditing] = useState(false)
  const current = pick(households, year)
  const own = current?.own ?? false
  const h = current?.row
  const start = h ?? nearest(households, year)
  return (
    <Card withBorder>
      <YearCardHeader
        title="Foyer"
        income
        help="Revenus du conjoint, parts fiscales et enfants à charge de l’année de revenus. Sur un avis d’impôt, ce sont les revenus de l’année précédente : l’avis 2026 porte sur les revenus 2025."
        year={year}
        state={current && { own, from: current.row.year }}
        actions={
          <>
            <EditButton own={own} year={year} onClick={() => setEditing(true)} />
            {own && (
              <DeleteButton label={`le foyer ${year}`} onConfirm={() => removeHousehold.mutate(year)} />
            )}
          </>
        }
      />
      {h ? (
        <Facts
          rows={[
            [
              'Situation',
              `${h.couple ? 'Couple (imposition commune)' : 'Seul'}, ${decimal(h.taxParts)} parts`,
            ],
            ['Enfants à charge (CAF)', h.cafChildren],
            ['Salaire net imposable du conjoint', euros(h.partnerIncome)],
            [
              'Net à payer avant impôt du conjoint',
              h.partnerNet === null ? 'non saisi (le net imposable le remplace)' : euros(h.partnerNet),
            ],
            [
              'PER retenu',
              `toi ${euros(h.perSelf)} · conjoint ${euros(h.perPartner)} (versements personnels)`,
            ],
            [
              'Plafond PER disponible',
              h.perCeiling == null && h.perCeilingPartner == null
                ? 'non saisi'
                : `toi ${h.perCeiling == null ? 'non saisi' : euros(h.perCeiling)} · conjoint ${h.perCeilingPartner == null ? 'non saisi' : euros(h.perCeilingPartner)} · foyer ${euros((h.perCeiling ?? 0) + (h.perCeilingPartner ?? 0))}`,
            ],
            ['Réductions et crédits d’impôt', euros(h.taxReductions ?? 0)],
            [
              'Épargne programmée',
              `assurances vie ${euros(h.scheduledSavings ?? 0)} par mois · livrets ${
                h.savingsTransfers?.some((x) => x > 0)
                  ? `${euros(h.savingsTransfers.reduce((t, x) => t + x, 0))} sur l’année`
                  : 'aucun versement'
              }`,
            ],
          ]}
        />
      ) : (
        <Text size="sm" mt="xs" c="dimmed">
          Aucun foyer saisi.
        </Text>
      )}
      <OtherYears years={households.map((x) => x.year)} year={year} />
      {editing && (
        <HouseholdModal
          // Valeurs par défaut d'abord : un foyer chargé avant l'ajout d'un champ n'en a pas.
          household={{ ...EMPTY_HOUSEHOLD, ...start, year }}
          onClose={() => setEditing(false)}
        />
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- Entreprise

/** Montant en euros, vide autorisé (null : inconnu), éventuellement négatif. */
function Euros(props: {
  label: string
  description?: ReactNode
  value: number | null
  onChange: (v: number | null) => void
  negative?: boolean
  placeholder?: string
}) {
  return (
    <NumberInput
      label={props.label}
      description={props.description}
      placeholder={props.placeholder}
      value={props.value ?? ''}
      onChange={(v) => props.onChange(v === '' ? null : num(v))}
      min={props.negative ? undefined : 0}
      allowNegative={!!props.negative}
      allowDecimal={false}
      thousandSeparator=" "
      suffix=" €"
    />
  )
}

/** Rémunération minimale calculée de l'année (nécessaire du foyer) ; null : incalculable. */
function useComputedMinPay(year: number) {
  const cash = useCashFlow(year)
  return cash.data?.available ? cash.data.need.minPay : null
}

function EnterpriseModal({ household, onClose }: { household: Household; onClose: () => void }) {
  const { setHousehold } = useFinanceMutations()
  const [h, setH] = useState(household)
  const set = (patch: Partial<Household>) => setH({ ...h, ...patch })
  const eurl = h.selfEmployedIncome === null
  const sasu = eurl && h.legalForm === 'SASU'
  const ir = eurl && h.taxRegime === 'IR'
  const company = sasu ? 'la SASU' : 'l’EURL'
  const computedPay = useComputedMinPay(h.year)
  return (
    <Modal opened onClose={onClose} title={`Entreprise (exercice ${h.year})`}>
      <Stack>
        <div>
          <Text size="sm" fw={500} mb={4}>
            Ton statut en {h.year}
          </Text>
          <SegmentedControl
            fullWidth
            value={h.selfEmployedIncome !== null ? 'ei' : sasu ? 'sasu' : 'eurl'}
            onChange={(v) =>
              set(
                v === 'ei'
                  ? { selfEmployedIncome: h.selfEmployedIncome ?? 0 }
                  : { selfEmployedIncome: null, legalForm: v === 'sasu' ? 'SASU' : 'EURL' },
              )
            }
            data={[
              { value: 'eurl', label: 'EURL' },
              { value: 'sasu', label: 'SASU' },
              { value: 'ei', label: 'Entreprise individuelle' },
            ]}
          />
          {eurl && (
            <SegmentedControl
              fullWidth
              mt="xs"
              value={ir ? 'IR' : 'IS'}
              onChange={(v) => set({ taxRegime: v === 'IR' ? 'IR' : 'IS' })}
              data={[
                { value: 'IS', label: 'Impôt sur les sociétés (IS)' },
                { value: 'IR', label: 'Impôt sur le revenu (IR)' },
              ]}
            />
          )}
          {sasu && (
            <Notes mt={4}>
              <Note term="Président assimilé salarié">
                cotisations bien plus lourdes sur la rémunération (environ 75 à 80 % du net) : saisis le taux de
                cotisations {h.year} en conséquence.
              </Note>
              {!ir && <Note term="Dividendes">jamais de cotisations, seulement les prélèvements sociaux et l’impôt.</Note>}
              <Note term="PER pro">pas de déduction du 154 bis, réservée au gérant non salarié.</Note>
            </Notes>
          )}
          {ir && (
            <Notes mt={4}>
              {sasu ? (
                <>
                  <Note term="SASU à l’IR">
                    option de 5 exercices au plus. Ta rémunération reste un salaire (abattement de 10 %) ; le reste du
                    bénéfice est imposé chez toi au barème, même laissé dans la société, avec 18,6 % de prélèvements
                    sociaux (position de l’administration, contestée) et sans cotisations.
                  </Note>
                  <Note term="Ensuite">ce bénéfice, déjà imposé, sort de la société sans autre coût.</Note>
                </>
              ) : (
                <Note term="EURL à l’IR">
                  tout le bénéfice est imposé chez toi en BIC ou BNC, sans abattement de 10 %, prélevé ou non, et les
                  cotisations TNS portent dessus. Ni IS, ni bénéfice laissé, ni dividendes : ce que tu prélèves ne
                  coûte rien de plus.
                </Note>
              )}
            </Notes>
          )}
        </div>
        {h.selfEmployedIncome !== null && (
          <Amount
            label="Ton bénéfice imposable"
            description={
              <Notes inline>
                <Note>Montant retenu sur l’avis d’impôt {h.year + 1} (revenus {h.year}), ou bénéfice déclaré, sans abattement de 10 %.</Note>
                <Note term="Effet">il remplace la rémunération calculée d’après le calendrier, pour l’impôt et la CAF.</Note>
              </Notes>
            }
            value={h.selfEmployedIncome}
            onChange={(selfEmployedIncome) => set({ selfEmployedIncome })}
          />
        )}
        {eurl && (
          <>
            {!sasu && (
              <Amount
                label="PER pro payé par l’EURL"
                description={
                  <Notes inline>
                    <Note>Contrat au nom de la société, cotisations comptabilisées par l’expert-comptable.</Note>
                    <Note term="Effet">prises sur ta rémunération de gérant et déduites de tes revenus professionnels (article 154 bis), donc aussi des ressources CAF.</Note>
                    <Note term="Plafond">propre, calculé sur ta rémunération ; ton PER perso reste dans le foyer.</Note>
                  </Notes>
                }
                value={h.perCompany}
                onChange={(perCompany) => set({ perCompany })}
              />
            )}
            <Amount
              label={`Assurance vie payée par ${company}`}
              description={
                <Notes inline>
                  <Note>Versements de l’année sur une assurance vie à ton nom, payés par la société. À retirer des charges de la société : ce n’en est pas une.</Note>
                  <Note term="Effet">c’est de la rémunération : soumise aux cotisations, imposable et comptée dans les ressources CAF, mais versée à l’assureur plutôt que sur ton compte.</Note>
                </Notes>
              }
              value={h.companyLifeInsurance}
              onChange={(companyLifeInsurance) => set({ companyLifeInsurance })}
            />
            {!(ir && !sasu) && (
              <Amount
                label={`Bénéfice laissé dans ${company}`}
                description={
                  ir ? (
                    <Notes inline>
                      <Note>Part de la marge non versée en rémunération.</Note>
                      <Note term="Coût">pas de cotisations, mais l’impôt sur le revenu (barème) et 18,6 % de prélèvements sociaux, payés par le foyer ; l’argent reste dans la société.</Note>
                    </Notes>
                  ) : (
                    <Notes inline>
                      <Note>Part de la marge non versée en rémunération (bénéfice avant IS).</Note>
                      <Note term="Coût">ni cotisations ni impôt sur le revenu, mais l’impôt sur les sociétés (15 % jusqu’à 42 500 €).</Note>
                      <Note term="0">toute la marge est versée, IS nul.</Note>
                    </Notes>
                  )
                }
                value={h.retainedProfit}
                onChange={(retainedProfit) => set({ retainedProfit })}
              />
            )}
            {!sasu && !ir && (
              <div>
                <SimpleGrid cols={2}>
                  <Amount
                    label="Capital social et primes d’émission"
                    value={h.shareCapital ?? 0}
                    onChange={(shareCapital) => set({ shareCapital })}
                  />
                  <Amount
                    label="Compte courant d’associé, moyen sur l’année"
                    value={h.currentAccount ?? 0}
                    onChange={(currentAccount) => set({ currentAccount })}
                  />
                </SimpleGrid>
                <Notes mt={4}>
                  <Note term="Dividendes">
                    jusqu’à 10 % de leur somme ({euros(0.1 * ((h.shareCapital ?? 0) + (h.currentAccount ?? 0)))}), ils ne
                    paient que les prélèvements sociaux ; au-delà, des cotisations TNS, sans droits.
                  </Note>
                  <Note term="Compte courant">l’argent que tu as laissé ou apporté à la société, remboursable à tout moment.</Note>
                </Notes>
              </div>
            )}
            {!ir && (
              <Switch
                label="Dividendes imposés au barème"
                description="Abattement de 40 % et une part de la CSG déductible, au lieu de 12,8 %. L’option vaut pour tous les revenus du capital du foyer de l’année (intérêts, plus-values…). Les dividendes se saisissent mois par mois dans Charges et cotisations."
                checked={h.dividendsProgressive ?? false}
                onChange={(e) => set({ dividendsProgressive: e.currentTarget.checked })}
              />
            )}
            <Select
              label={`Compte de ${company} ouvert`}
              description="Première année : mois où le compte pro est devenu actif. Rien n’entre ni ne sort avant ; ce qui était payé plus tôt est encaissé ce mois-là."
              data={[
                { value: '', label: 'Toute l’année' },
                ...MONTHS.map((m, i) => ({ value: String(i + 1), label: `En ${m.toLowerCase()}` })),
              ]}
              value={h.accountOpenMonth ? String(h.accountOpenMonth) : ''}
              onChange={(v) => set({ accountOpenMonth: v ? Number(v) : null })}
              allowDeselect={false}
            />
            <Euros
              label={h.accountOpenMonth ? 'Solde du compte à son ouverture' : `Solde du compte de ${company} au 1er janvier`}
              description={
                <Notes inline>
                  <Note>Point de départ de la page Trésorerie (capital déposé, la première année).</Note>
                  <Note term="Vide">repris du 31 décembre de l’année précédente, si elle est simulée ; à saisir en cas d’écart avec le relevé.</Note>
                </Notes>
              }
              value={h.openingCash}
              onChange={(openingCash) => set({ openingCash })}
              negative
            />
            <SimpleGrid cols={2}>
              <Amount
                label="Réserve de sécurité"
                description="Gardée sur le compte : un mois où il passerait dessous, ta rémunération est reportée."
                value={h.cashFloor}
                onChange={(cashFloor) => set({ cashFloor })}
              />
              <Euros
                label="Rémunération minimale par mois"
                description={`Versée quitte à puiser dans la réserve, jamais sous zéro. Vide : calculée d’après le nécessaire du foyer${computedPay === null ? '' : `, ${euros(computedPay)}`}. 0 : la réserve n’est pas entamée.`}
                placeholder={computedPay === null ? 'Calculée' : `Calculée : ${euros(computedPay)}`}
                value={h.minPay}
                onChange={(minPay) => set({ minPay })}
              />
            </SimpleGrid>
          </>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={setHousehold.isPending}
            onClick={() => setHousehold.mutate(h, { onSuccess: onClose })}
          >
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function EnterpriseCard({ households, year }: { households: Household[]; year: number }) {
  const [editing, setEditing] = useState(false)
  const current = pick(households, year)
  const own = current?.own ?? false
  const h = current?.row
  const start = h ?? nearest(households, year)
  const computedPay = useComputedMinPay(year)
  return (
    <Card withBorder>
      <YearCardHeader
        title="Entreprise"
        help="Statut de l’année (EURL, SASU ou entreprise individuelle), bénéfice laissé dans la société, capital et dividendes, compte de la société (trésorerie). Enregistré avec le foyer de la même année : supprimer le foyer efface aussi ces valeurs."
        year={year}
        state={current && { own, from: current.row.year }}
        actions={<EditButton own={own} year={year} onClick={() => setEditing(true)} />}
      />
      {h ? (
        <Facts
          rows={[
            [
              'Statut',
              h.selfEmployedIncome === null ? (
                `${h.legalForm === 'SASU' ? 'SASU' : 'EURL'} à l’${h.taxRegime === 'IR' ? 'IR' : 'IS'} ` +
                (h.taxRegime === 'IR' && h.legalForm !== 'SASU'
                  ? '(bénéfice calculé d’après le calendrier)'
                  : '(rémunération calculée d’après le calendrier)')
              ) : (
                <>
                  Entreprise individuelle, bénéfice <b>{euros(h.selfEmployedIncome)}</b>
                </>
              ),
            ],
            ...(h.selfEmployedIncome === null
              ? ([
                  ...(h.legalForm === 'SASU' || h.taxRegime === 'IR'
                    ? []
                    : ([
                        ['PER pro payé par l’EURL', euros(h.perCompany ?? 0)],
                        [
                          'Capital et compte courant',
                          `${euros(h.shareCapital ?? 0)} + ${euros(h.currentAccount ?? 0)} : dividendes sans cotisations jusqu’à ${euros(0.1 * ((h.shareCapital ?? 0) + (h.currentAccount ?? 0)))}`,
                        ],
                      ] as [string, ReactNode][])),
                  ['Assurance vie payée par la société', euros(h.companyLifeInsurance ?? 0)],
                  ...(h.taxRegime === 'IR'
                    ? ([
                        ...(h.legalForm === 'SASU'
                          ? ([['Bénéfice laissé dans la société', `${euros(h.retainedProfit ?? 0)}, imposé chez toi`]] as [string, ReactNode][])
                          : []),
                      ] as [string, ReactNode][])
                    : ([
                        ['Bénéfice laissé dans la société', euros(h.retainedProfit ?? 0)],
                        ['Dividendes', h.dividendsProgressive ? 'imposés au barème' : 'prélèvement forfaitaire (12,8 %)'],
                      ] as [string, ReactNode][])),
                  ...(h.accountOpenMonth
                    ? ([['Compte ouvert', `en ${MONTHS[h.accountOpenMonth - 1].toLowerCase()}`]] as [string, ReactNode][])
                    : []),
                  [
                    h.accountOpenMonth ? 'Solde à l’ouverture' : 'Solde du compte au 1er janvier',
                    h.openingCash == null ? 'repris du 31 décembre précédent' : euros(h.openingCash),
                  ],
                  ['Réserve de sécurité', euros(h.cashFloor ?? 0)],
                  [
                    'Rémunération minimale',
                    h.minPay === null
                      ? computedPay === null
                        ? 'calculée d’après le nécessaire du foyer'
                        : `${euros(computedPay)} par mois, d’après le nécessaire du foyer`
                      : h.minPay
                        ? `${euros(h.minPay)} par mois (forcée), quitte à puiser dans la réserve`
                        : 'aucune (forcée)',
                  ],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
      ) : (
        <Text size="sm" mt="xs" c="dimmed">
          Rien de saisi.
        </Text>
      )}
      {editing && (
        <EnterpriseModal
          household={{ ...EMPTY_HOUSEHOLD, ...start, year }}
          onClose={() => setEditing(false)}
        />
      )}
    </Card>
  )
}

/** Charges de la société : saisies mois par mois sur leur propre page. */
function ChargesLinkCard({ info, year }: { info: ParameterInfo<'CHARGES'>; year: number }) {
  const own = info.years.find((y) => y.year === year)
  const total = (own?.value.items ?? []).reduce((t, c) => t + c.amount, 0)
  return (
    <Card withBorder>
      <Group justify="space-between">
        <Title order={4}>{info.label}</Title>
        <Button component={Link} to="/finances/charges" size="compact-sm" variant="light">
          Gérer mois par mois
        </Button>
      </Group>
      <Text size="sm" mt="xs" c={own ? undefined : 'dimmed'}>
        {own
          ? `${own.value.items.length} charge${own.value.items.length > 1 ? 's' : ''}, ${euros(total)} sur l’année ${year}.`
          : `Aucune charge saisie pour ${year}.`}{' '}
        Elles se saisissent dans la page Charges et cotisations.
      </Text>
    </Card>
  )
}

/** Paramètres propres à la société, dans l'onglet Entreprise ; les autres dans Impôt et CAF. */
const COMPANY: string[] = ['CHARGES', 'SOCIAL']

/** Onglets de la page, gardés dans l'adresse (?onglet=…) : un lien peut ouvrir le bon. */
const TABS = [
  { value: 'foyer', label: 'Foyer' },
  { value: 'entreprise', label: 'Entreprise' },
  { value: 'impot-caf', label: 'Impôt et CAF' },
  { value: 'categories', label: 'Catégories' },
  { value: 'partage', label: 'Partage' },
] as const
type Tab = (typeof TABS)[number]['value']

export function FinanceSettingsPage() {
  const { data, isPending, isError, error } = useFinanceParameters()
  const [year] = useYear()
  const [params, setParams] = useSearchParams()
  const tab: Tab = TABS.find((t) => t.value === params.get('onglet'))?.value ?? 'foyer'
  const parameters = (company: boolean) =>
    (data?.parameters ?? [])
      .filter((p) => COMPANY.includes(p.key) === company)
      // Charges avant les cotisations, comme dans la trésorerie.
      .sort((a, b) => COMPANY.indexOf(a.key) - COMPANY.indexOf(b.key))
      .map((p) =>
        p.key === 'CHARGES' ? (
          <ChargesLinkCard key={p.key} info={p as ParameterInfo<'CHARGES'>} year={year} />
        ) : (
          <ParameterCard key={p.key} info={p} year={year} households={data!.households} />
        ),
      )
  /** Contenu d'un onglet qui dépend des paramètres chargés. */
  const loaded = (content: () => ReactNode) =>
    isPending ? (
      <Center p="xl">
        <Loader />
      </Center>
    ) : isError ? (
      <Alert color="red">{error.message}</Alert>
    ) : (
      <Stack>{content()}</Stack>
    )
  return (
    <Stack>
      <Title order={2}>Paramètres {year}</Title>
      <Notes size="sm">
        <Note>Valeurs de l’année choisie dans le menu (catégories et partage : toutes années).</Note>
        <Note term="Valeur non saisie">
          pas reprise d’une autre année, sauf un barème officiel (impôt, CAF) pas encore publié : le dernier connu
          sert alors de provisoire (« Reprise de … »).
        </Note>
        <Note term="Rappel">une notification rappelle chaque valeur à saisir.</Note>
      </Notes>
      <Tabs
        value={tab}
        onChange={(v) =>
          setParams(
            (p) => {
              if (!v || v === 'foyer') p.delete('onglet')
              else p.set('onglet', v)
              return p
            },
            { replace: true },
          )
        }
        keepMounted={false}
      >
        <Tabs.List mb="md">
          {TABS.map((t) => (
            <Tabs.Tab key={t.value} value={t.value}>
              {t.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="foyer">
          {loaded(() => (
            <Stack>
              <HouseholdCard households={data!.households} year={year} />
              <AccountsCard year={year} />
            </Stack>
          ))}
        </Tabs.Panel>
        <Tabs.Panel value="entreprise">
          {loaded(() => (
            <>
              <EnterpriseCard households={data!.households} year={year} />
              {parameters(true)}
            </>
          ))}
        </Tabs.Panel>
        <Tabs.Panel value="impot-caf">{loaded(() => parameters(false))}</Tabs.Panel>
        <Tabs.Panel value="categories">
          <CategoriesCard />
        </Tabs.Panel>
        <Tabs.Panel value="partage">
          <SharesCard />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  )
}
