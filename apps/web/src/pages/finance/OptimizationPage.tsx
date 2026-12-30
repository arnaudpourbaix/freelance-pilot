import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Badge,
  Checkbox,
  Group,
  List,
  Loader,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useQueryClient } from '@tanstack/react-query'
import { notifications } from '@mantine/notifications'
import { IconInfoCircle } from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  decimal,
  euros,
  useFinanceMutations,
  useFinanceParameters,
  optimizationQuery,
  useOptimization,
  useSimulation,
  useSimulationBase,
  type Goals,
  type Levers,
  type Need,
  type OptimizationStep,
  type Projection,
  type StrategyKey,
} from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useGoals } from './goals.ts'
import { useYear } from './useYear.ts'

const num = (v: string | number) => (typeof v === 'number' ? v : Number(v) || 0)

/** Onglet des paramètres où saisir chaque valeur manquante. */
const MISSING_TAB = { HOUSEHOLD: '', TAX: '?onglet=impot-caf', CHARGES: '?onglet=entreprise', SOCIAL: '?onglet=entreprise' }

const MISSING = {
  HOUSEHOLD: 'le foyer',
  TAX: 'le barème de l’impôt',
  CHARGES: 'les charges de la société',
  SOCIAL: 'le taux de cotisations',
}

function Amount({
  label,
  value,
  onChange,
  description,
  max,
}: {
  label: ReactNode
  value: number
  onChange: (v: number) => void
  description?: ReactNode
  max?: number
}) {
  return (
    <NumberInput
      label={label}
      description={description}
      value={value}
      onChange={(v) => onChange(Math.round(num(v)))}
      min={0}
      max={max}
      allowNegative={false}
      allowDecimal={false}
      thousandSeparator=" "
      suffix=" €"
    />
  )
}

function Count({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <NumberInput
      label={label}
      value={value}
      onChange={(v) => onChange(num(v))}
      min={0}
      max={20}
      allowDecimal={false}
    />
  )
}

/** Écart signé, en vert s'il est favorable au foyer. */
function Delta({ value, good }: { value: number; good: 'up' | 'down' | null }) {
  // Moins d'un euro d'écart : arrondis des calculs, pas une vraie différence.
  const d = Math.abs(value) < 1 ? 0 : Math.round(value)
  if (d === 0) return <Text span c="dimmed" size="sm">—</Text>
  const color = good === null ? undefined : (d > 0) === (good === 'up') ? 'teal' : 'red'
  return (
    <Text span size="sm" c={color} fw={500}>
      {d > 0 ? '+ ' : '− '}
      {euros(Math.abs(d))}
    </Text>
  )
}

type Line = {
  label: ReactNode
  hint?: ReactNode
  value: (p: Projection) => number | null
  /** Sens favorable au foyer ; null : neutre. */
  good: 'up' | 'down' | null
  strong?: boolean
  hide?: boolean
}

/** Répartition d'un total PER : pro (payé par l'EURL) et perso (toi et conjoint). */
const perSplit = (p: Projection) =>
  p.companyPer > 0
    ? `Dont ${euros(p.companyPer)} de PER pro et ${euros(p.per - p.companyPer)} de PER perso`
    : 'PER perso'

/** Explication d'une étape de la proposition. */
function stepText(s: OptimizationStep, allowanceYear: number): ReactNode {
  switch (s.key) {
    case 'PER':
      return (
        <>
          Verser <b>{euros(s.amount)}</b> de plus sur le PER, jusqu’aux plafonds :{' '}
          {[
            s.company > 0 && `${euros(s.company)} sur le PER pro (payé par l’EURL)`,
            s.personal > 0 && `${euros(s.personal)} sur ton PER perso`,
          ]
            .filter(Boolean)
            .join(', ')}
          .
        </>
      )
    case 'PER_NO_CEILING':
      return 'PER perso : plafond disponible inconnu, à saisir dans le foyer (avis d’impôt).'
    case 'PER_FULL':
      return 'PER : les versements atteignent déjà le plafond.'
    case 'CAF':
      return (
        <>
          Laisser <b>{euros(s.retained)}</b> de bénéfice dans l’EURL pour repasser sous le plafond
          CAF : allocations {allowanceYear} au taux plein.
        </>
      )
    case 'CAF_OK':
      return 'CAF : les ressources sont déjà sous le plafond.'
    case 'CAF_UNKNOWN':
      return 'CAF : plafonds ou montant à taux plein à saisir dans les paramètres.'
    case 'CAF_IMPOSSIBLE':
      return 'CAF : même sans aucune rémunération, les ressources dépassent le plafond.'
    case 'RESERVE_NO_NEED':
      return 'Réserve : fixe le revenu nécessaire pour vivre, elle se compte en mois de ce revenu.'
    case 'RESERVE_IMPOSSIBLE':
      return `Réserve : l’année ne permet pas de mettre ${euros(s.target)} de côté en gardant le revenu nécessaire.`
    case 'NOT_EURL':
      return 'Bénéfice laissé dans la société : sans objet en entreprise individuelle et en EURL à l’IR (tout le bénéfice y est imposé).'
    case 'NEED':
      return (
        <>
          Te verser juste de quoi garder <b>{euros(s.monthly)}</b> par mois pour le foyer : le reste,{' '}
          <b>{euros(s.retained)}</b>, reste dans l’EURL (trésorerie de {euros(s.treasury)} après
          IS).
        </>
      )
    case 'NEED_LIMITS':
      return (
        <>
          Le revenu nécessaire passe en premier : {euros(s.retained)} laissés dans l’EURL au lieu
          des {euros(s.wanted)} visés par les autres objectifs.
        </>
      )
    case 'NEED_SHORT':
      return (
        <>
          Même en versant toute la marge, il manque <b>{euros(s.missing)}</b> par mois pour
          atteindre {euros(s.monthly)}.
        </>
      )
  }
}

const STRATEGY: Record<StrategyKey, string> = {
  ALL_PAID: 'Tout te verser (épargne sur ton assurance vie)',
  NEED: 'Te verser le nécessaire, le reste dans l’EURL',
  CAF: 'Rester sous le plafond CAF',
  BEST: 'Meilleur dosage',
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="xl" fw={700}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </div>
  )
}

const RATES = [
  { value: '0', label: '0 %' },
  { value: '0.11', label: '11 %' },
  { value: '0.3', label: '30 %' },
]

const LOCK_RATES = [
  { value: '0', label: '0 %' },
  { value: '0.1', label: '10 %' },
  { value: '0.2', label: '20 %' },
]

function RateChoice({
  label,
  value,
  onChange,
  data = RATES,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  data?: { value: string; label: string }[]
}) {
  return (
    <Group gap="xs" justify="space-between" wrap="nowrap">
      <Text size="sm">{label}</Text>
      <SegmentedControl
        size="xs"
        data={data}
        // Les segments ne montrent pas de main par défaut : on ne voit pas qu'ils se cliquent.
        styles={{ label: { cursor: 'pointer' } }}
        value={String(value)}
        onChange={(v) => onChange(Number(v))}
      />
    </Group>
  )
}

/** Objectifs cochés, puis proposition calculée à partir du foyer. */
function GoalsCard({
  year,
  eurl,
  current,
  need,
  onTry,
}: {
  year: number
  eurl: boolean
  current: Projection
  need: Need
  onTry: (levers: Levers) => void
}) {
  const [goals, set] = useGoals()
  const qc = useQueryClient()
  const [asked, setAsked] = useState<Goals | null>(null)
  const opt = useOptimization(year, asked)
  const result = opt.data?.available ? opt.data : null
  // En entreprise individuelle, seuls les objectifs PER s'appliquent : les autres restent
  // gardés dans le navigateur pour les années en EURL, mais ne sont pas envoyés.
  const reserve = eurl && goals.reserveMonths > 0
  // Nécessaire : train de vie du Budget s'il est tenu, sinon les dépenses saisies ici ; plus
  // l'épargne programmée. Le serveur le recalcule de même.
  const fromBudget = need.source === 'budget'
  const needMonthly = fromBudget ? (need.monthly ?? 0) : goals.need > 0 ? Math.round(goals.need + need.scheduled) : 0
  const needed = eurl && goals.needOn && needMonthly > 0
  const request: Goals = {
    per: goals.per,
    caf: eurl && goals.caf,
    reserveMonths: reserve ? goals.reserveMonths : 0,
    needMonthly: needed ? needMonthly : 0,
    payoutRate: goals.payoutRate,
    retirementRate: goals.retirementRate,
    lockRate: goals.lockRate,
    cafMargin: goals.cafMargin,
  }
  const comparison = result?.comparison ?? null
  const bestTotal = comparison
    ? Math.max(...comparison.strategies.filter((x) => x.enough && x.reserveOk).map((x) => x.value.total), 0)
    : 0
  // La requête porte les objectifs demandés : sa réponse est la bonne comparaison.
  const best = comparison?.strategies.find((x) => x.key === comparison.best) ?? null
  // Sans partage tenable, l'alerte dit ce qui bloque et de combien : pas de doublon.
  const notes = (comparison?.notes ?? []).filter(
    (n) => best !== null || (n.key !== 'NEED_SHORT' && n.key !== 'RESERVE_IMPOSSIBLE'),
  )
  return (
    <Card withBorder>
      <Title order={4}>Objectifs</Title>
      <Stack gap="xs" mt="sm">
        <Checkbox
          label="Réduire l’impôt avec le PER (montant dosé par l’optimisation, dans le plafond)"
          checked={goals.per}
          onChange={(e) => set({ per: e.currentTarget.checked })}
        />
        {!eurl && (
          <Text size="xs" c="dimmed">
            Année en entreprise individuelle ou en EURL à l’IR : tout le bénéfice est imposé et compté par la CAF, il
            n’y a rien à laisser dans une société. Seul le PER peut être optimisé.
          </Text>
        )}
        <Checkbox
          label={`Garder les allocations familiales au taux plein (sous le plafond CAF ${year + 2})`}
          checked={eurl && goals.caf}
          disabled={!eurl}
          onChange={(e) => set({ caf: e.currentTarget.checked })}
        />
        <Group gap="sm" align="center" ml={32} mt={-4}>
          <Text size="sm">avec une marge de sécurité de</Text>
          <NumberInput
            w={110}
            size="xs"
            value={goals.cafMargin}
            disabled={!eurl}
            onChange={(v) => set({ cafMargin: Math.max(0, Math.round(num(v))) })}
            min={0}
            max={50_000}
            step={500}
            allowNegative={false}
            allowDecimal={false}
            thousandSeparator=" "
            suffix=" €"
          />
          <Text size="sm">sous le plafond</Text>
        </Group>
        <Notes ml={32} mt={-4}>
          <Note term="Marge">contre une erreur d’estimation (jours, cotisations, charges).</Note>
          <Note term="Au-delà du plafond">chaque euro de ressources coûte environ 1 € d’allocations.</Note>
        </Notes>
        <Group gap="sm" align="center">
          <Checkbox
            label="Garder une réserve d’intercontrat de"
            checked={reserve}
            disabled={!eurl}
            onChange={(e) => set({ reserveMonths: e.currentTarget.checked ? 3 : 0 })}
          />
          <NumberInput
            w={70}
            size="xs"
            value={goals.reserveMonths || 3}
            disabled={!reserve || !eurl}
            onChange={(v) => set({ reserveMonths: Math.max(1, num(v)) })}
            min={1}
            max={24}
            allowDecimal={false}
          />
          <Text size="sm">mois</Text>
        </Group>
        <Group gap="sm" align="center">
          <Checkbox
            label={fromBudget ? `Garder le nécessaire du foyer : ${euros(needMonthly)} par mois` : 'Garder le nécessaire du foyer : dépenses de'}
            checked={eurl && goals.needOn}
            disabled={!eurl}
            onChange={(e) => set({ needOn: e.currentTarget.checked })}
          />
          {!fromBudget && (
            <>
              <NumberInput
                w={120}
                size="xs"
                value={goals.need || ''}
                disabled={!goals.needOn || !eurl}
                onChange={(v) => set({ need: Math.max(0, Math.round(num(v))) })}
                min={0}
                allowNegative={false}
                allowDecimal={false}
                thousandSeparator=" "
                suffix=" €"
              />
              <Text size="sm">par mois{need.scheduled > 0 ? `, plus ${euros(need.scheduled)} d’épargne programmée` : ''}</Text>
            </>
          )}
        </Group>
        <Text size="xs" c="dimmed" mt={-8}>
          {fromBudget ? (
            <>
              Repris du{' '}
              <Anchor component={Link} to="/finances/budget" inherit>
                Budget
              </Anchor>{' '}
              : train de vie moyen {euros(need.expenses ?? 0)} (sans les dépenses hors train de vie, payées par l’épargne)
              {need.scheduled > 0 ? ` + épargne programmée ${euros(need.scheduled)} (assurances vie, livrets)` : ''}.
            </>
          ) : (
            <>
              Budget {year} non tenu : saisis ici les dépenses du foyer par mois. Dès qu’il est tenu, son train
              de vie les remplace.
            </>
          )}
        </Text>
        <Notes mt={-4}>
          <Note term="Revenu net du foyer">
            après impôt, PER et dons, allocations perçues comprises (actuellement {euros(current.monthly)}).
          </Note>
          <Note term="Surplus">de l’épargne, personnelle ou dans l’EURL : la réserve compte les deux.</Note>
        </Notes>
        <Text size="sm" fw={600} mt="xs">
          Hypothèses pour comparer ce que chaque stratégie rapporte au final
        </Text>
        <RateChoice
          label="Ta tranche d’impôt quand tu reprendras la trésorerie (intercontrat)"
          value={goals.payoutRate}
          onChange={(payoutRate) => set({ payoutRate })}
        />
        <RateChoice
          label="Ta tranche d’impôt à la sortie du PER (retraite)"
          value={goals.retirementRate}
          onChange={(retirementRate) => set({ retirementRate })}
        />
        <RateChoice
          label="Coût du blocage du PER face à une assurance vie (argent indisponible)"
          value={goals.lockRate}
          onChange={(lockRate) => set({ lockRate })}
          data={LOCK_RATES}
        />
        <Group justify="flex-end">
          <Button
            loading={opt.isFetching}
            onClick={() => {
              setAsked(request)
              // La meilleure proposition passe directement dans le scénario.
              void qc.fetchQuery(optimizationQuery(year, request)).then((d) => {
                const c = d.available ? d.comparison : null
                const top = c?.strategies.find((x) => x.key === c.best)
                if (top) onTry(top.levers)
              })
            }}
          >
            Optimiser
          </Button>
        </Group>
      </Stack>
      {comparison && (
        <>
          {notes.length > 0 && (
            <List size="sm" mt="md" spacing={4}>
              {notes.map((st, i) => (
                <List.Item key={i}>{stepText(st, year + 2)}</List.Item>
              ))}
            </List>
          )}
          {best ? (
            <>
              <Title order={5} mt="md">
                Proposition : {STRATEGY[best.key].toLowerCase()}
              </Title>
              <SimpleGrid cols={{ base: 2, sm: 3 }} mt="xs">
                {eurl && (
                  <Stat
                    label="À te verser par mois"
                    value={euros(best.projection.remuneration / 12)}
                    hint={`Par l’EURL, net de cotisations (${euros(best.projection.contributions / 12)} par mois), avant impôt`}
                  />
                )}
                <Stat label="Revenu net mensuel" value={euros(best.income)} hint="Pour le foyer, allocations comprises" />
                <Stat
                  label="Épargne mensuelle"
                  value={euros(best.savings)}
                  hint="Personnelle : compte, assurance vie"
                />
                {eurl && (
                  <Stat
                    label="Laissé dans l’EURL"
                    value={euros(best.levers.retainedProfit)}
                    hint={`Trésorerie ${euros(best.projection.treasury)} après IS`}
                  />
                )}
                <Stat
                  label="PER par mois (pro + perso)"
                  value={euros(best.projection.per / 12)}
                  hint={
                    best.projection.per > 0 ? (
                      <>
                        {perSplit(best.projection)}. {euros(best.projection.per)} par an, {euros(best.perSaving)} d’impôt en moins (
                        {Math.round((best.perSaving / best.projection.per) * 100)} % en moyenne).
                        {best.perLastRate !== null && (
                          <>
                            {' '}
                            Les {euros(best.perLastAmount)} derniers n’économisent que{' '}
                            {Math.round(best.perLastRate * 100)} %.
                          </>
                        )}
                      </>
                    ) : best.perNextRate !== null ? (
                      (() => {
                        const r = comparison.rates
                        // Économie au-delà de laquelle un euro de PER bat une épargne disponible.
                        const breakEven = 1 - (1 - r.retirement) * (1 - r.lock)
                        return (
                          <>
                            Aucun versement : {euros(best.perNextAmount)} n’économiseraient que{' '}
                            {Math.round(best.perNextRate * 100)} % d’impôt, il en faut plus de{' '}
                            {Math.round(breakEven * 100)} % pour battre une épargne disponible (sortie
                            à {Math.round(r.retirement * 100)} %, blocage à {Math.round(r.lock * 100)} %).
                          </>
                        )
                      })()
                    ) : (
                      'Aucun versement'
                    )
                  }
                />
                {best.reserveMonths !== null && (
                  <Stat
                    label="Réserve d’intercontrat"
                    value={`${decimal(best.reserveMonths)} mois`}
                    hint={
                      `${euros(best.reserve)} sur le compte courant et les livrets au 31 décembre, pour ${euros(comparison.reserveGap)} à compléter par mois` +
                      (best.treasuryMonths ? ` ; en plus, ${decimal(best.treasuryMonths)} mois dans l’EURL (hors objectif)` : '')
                    }
                  />
                )}
                <Stat
                  label="Valeur finale"
                  value={euros(best.value.total)}
                  hint={(() => {
                    const all = comparison.strategies[0]
                    const d = best.value.total - all.value.total
                    return best.key === 'ALL_PAID' || Math.abs(d) < 1
                      ? 'Tout verser est le plus rentable'
                      : `${d > 0 ? '+' : '−'} ${euros(Math.abs(d))} par rapport à tout verser`
                  })()}
                />
              </SimpleGrid>
              <Group justify="flex-end" mt="xs">
                <Button variant="light" onClick={() => onTry(best.levers)}>
                  Reprendre dans le scénario
                </Button>
                <Text size="xs" c="dimmed">
                  Déjà reprise par « Optimiser » : le tableau Résultat montre ses chiffres.
                </Text>
              </Group>
            </>
          ) : (
            <Alert color="orange" mt="md">
              {(() => {
                const s = comparison.strategies
                const enough = s.filter((x) => x.enough)
                if (enough.length === 0) {
                  const most = Math.max(...s.map((x) => x.projection.available)) / 12
                  return (
                    <>
                      Revenu nécessaire hors d’atteinte en {year} : même en te versant toute la marge,
                      le foyer dispose au plus de <b>{euros(most)}</b> par mois sur l’année, pour{' '}
                      {euros(comparison.needMonthly)} de nécessaire du foyer. Baisse les dépenses ou l’épargne
                      programmée, ou décoche-le : le PER n’y est pour rien.
                    </>
                  )
                }
                const months = Math.max(...enough.map((x) => x.reserveMonths ?? 0))
                const b0 = need.liquidOpening === null
                return (
                  <>
                    Réserve hors d’atteinte en {year} : en gardant le nécessaire du foyer, le compte courant et les
                    livrets couvrent au plus <b>{decimal(months)} mois</b> au 31 décembre, pour {goals.reserveMonths}{' '}
                    demandés. Baisse la réserve, le train de vie ou les dépenses hors train de vie.
                    {b0 && ' Soldes au 1er janvier non saisis (Paramètres, Foyer) : seule l’année compte.'}
                  </>
                )
              })()}
            </Alert>
          )}
          {eurl && (
            <>
              <Title order={5} mt="md">
                Comparaison
              </Title>
              <Table mt={4} fz="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Stratégie</Table.Th>
                    <Table.Th ta="right">À te verser / mois</Table.Th>
                    <Table.Th ta="right">Revenu net / mois</Table.Th>
                    <Table.Th ta="right">Épargne / mois</Table.Th>
                    <Table.Th ta="right">Laissé dans l’EURL</Table.Th>
                    <Table.Th ta="right">PER / an (pro + perso)</Table.Th>
                    {comparison.reserveTarget > 0 && <Table.Th ta="right">Réserve</Table.Th>}
                    <Table.Th ta="right">Allocations {year + 2}</Table.Th>
                    <Table.Th ta="right">Valeur finale</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {comparison.strategies.map((x) => {
                    const top = x.key === comparison.best
                    const ok = x.enough && x.reserveOk
                    return (
                      <Table.Tr key={x.key} bg={top ? 'var(--mantine-color-teal-light)' : undefined}>
                        <Table.Td>
                          {STRATEGY[x.key]}
                          {top && (
                            <Badge ml={6} size="xs" color="teal">
                              le plus rentable
                            </Badge>
                          )}
                          {!ok && (
                            <Text size="xs" c="orange">
                              {!x.enough ? 'Revenu nécessaire non atteint' : 'Réserve non atteinte'}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {euros(x.projection.remuneration / 12)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {euros(x.income)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {comparison.needMonthly > 0 ? euros(x.savings) : '—'}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {euros(x.levers.retainedProfit)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {euros(x.projection.per)}
                          {x.projection.companyPer > 0 && x.projection.per - x.projection.companyPer > 0.5 && (
                            <Text size="xs" c="dimmed">
                              pro {euros(x.projection.companyPer)} · perso{' '}
                              {euros(x.projection.per - x.projection.companyPer)}
                            </Text>
                          )}
                          {x.perSaving > 0 && (
                            <Text size="xs" c="dimmed">
                              − {euros(x.perSaving)} d’impôt
                            </Text>
                          )}
                        </Table.Td>
                        {comparison.reserveTarget > 0 && (
                          <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }} c={x.reserveOk ? undefined : 'orange'}>
                            {decimal(x.reserveMonths ?? 0)} mois
                            {!!x.treasuryMonths && (
                              <Text size="xs" c="dimmed">
                                + {decimal(x.treasuryMonths)} dans l’EURL
                              </Text>
                            )}
                          </Table.Td>
                        )}
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {euros(x.value.allowances)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          <b>{euros(x.value.total)}</b>
                          {!top && comparison.best && (
                            <Text size="xs" c="red">
                              − {euros(bestTotal - x.value.total)}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td ta="right">
                          <Button size="compact-xs" variant="subtle" onClick={() => onTry(x.levers)}>
                            Reprendre
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    )
                  })}
                </Table.Tbody>
              </Table>
            </>
          )}
          <Notes mt={4}>
            <Note term="Revenu net mensuel">
              sans revenu nécessaire, c’est tout le disponible. Avec, le surplus est de l’épargne personnelle.
            </Note>
            <Note term="Réserve">
              compte courant + livrets au 31 décembre : soldes au 1er janvier, versements vers les livrets, moins les
              dépenses hors train de vie ({euros(comparison.reserveBase)} en tout), plus le surplus de l’année de chaque
              stratégie. La trésorerie de l’EURL, une fois reprise, est indiquée en plus mais ne compte pas pour
              l’objectif : elle n’est pas disponible tout de suite.
            </Note>
            <Note term="Durée de la réserve">
              calculée sur ce qui manque chaque mois pendant l’intercontrat : le train de vie (
              {euros(comparison.reserveLiving)}, sans l’épargne programmée, suspendue), moins le salaire du conjoint et
              les allocations, qui continuent, soit {euros(comparison.reserveGap)} par mois.
            </Note>
            <Note term="Valeur finale">
              ce que le foyer garde une fois tout sorti. C’est la somme du disponible de l’année, des allocations{' '}
              {year + 2}, du PER après l’impôt de sortie ({Math.round(comparison.rates.retirement * 100)} %) et le coût
              de son blocage ({Math.round(comparison.rates.lock * 100)} %), et de la trésorerie reprise en
              rémunération (cotisations, puis impôt à {Math.round(comparison.rates.payout * 100)} %).
            </Note>
            <Note>Les rendements des placements ne sont pas comptés.</Note>
          </Notes>
        </>
      )}
    </Card>
  )
}

export function OptimizationPage() {
  const [year] = useYear()
  const [goals] = useGoals()
  /** Trésorerie une fois versée en rémunération : cotisations (taux de l'année) puis impôt. */
  const reserveNet = (p: Projection) => {
    // Société à l'IR : bénéfice déjà imposé, il sort sans autre coût.
    if (p.treasuryTaxed) return p.treasury
    const rate = p.remuneration > 0 ? (p.margin - p.retained) / p.remuneration : 1
    return (p.treasury / Math.max(1, rate)) * (1 - goals.payoutRate)
  }
  const base = useSimulationBase(year)
  const params = useFinanceParameters()
  const { setHousehold } = useFinanceMutations()
  // Leviers modifiés pour une année ; sinon, ceux du foyer de l'année.
  const [edited, setEdited] = useState<{ year: number; levers: Levers } | null>(null)
  const levers = edited?.year === year ? edited.levers : null
  const [debounced] = useDebouncedValue(levers, 300)
  const sim = useSimulation(year, debounced)

  if (base.isPending)
    return (
      <Center h={200}>
        <Loader />
      </Center>
    )
  if (base.isError) return <Alert color="red">{base.error.message}</Alert>

  const b = base.data
  if (!b.available)
    return (
      <Stack>
        <Title order={2}>Optimisation {year}</Title>
        <Alert color="orange" icon={<IconInfoCircle />}>
          Saisis d’abord {b.missing.map((m) => MISSING[m]).join(', ')} de {year} dans les{' '}
          <Anchor component={Link} to={`/finances/parametres${MISSING_TAB[b.missing[0]] ?? ''}`}>
            paramètres
          </Anchor>
          .
        </Alert>
      </Stack>
    )

  const need = goals.needOn ? (b.need.monthly ?? 0) : 0
  /** Épargne libre mensuelle : le surplus au-delà du nécessaire. */
  const free = (p: Projection) => (need > 0 ? Math.max(0, p.monthly - need) : 0)
  const s = debounced && sim.data?.available ? sim.data : null
  const l = levers ?? b.currentLevers
  const set = (patch: Partial<Levers>) => setEdited({ year, levers: { ...l, ...patch } })
  const cur = (s ?? b).current
  const sc = s?.scenario ?? b.current
  const household = params.data?.households.find((h) => h.year === year)

  // Bénéfice à laisser dans l'EURL pour ramener les ressources CAF au plafond (estimation :
  // 1 € laissé retire 1 / (1 + taux) de rémunération, dont 90 % compte pour la CAF).
  // Plafond visé : le premier plafond moins la marge de sécurité des objectifs.
  const excess = b.cafTier1 === null ? 0 : sc.cafResources - (b.cafTier1 - goals.cafMargin)
  const ratio = cur.remuneration > 0 ? (cur.margin - cur.retained) / cur.remuneration : 1.46
  const toCeiling = excess > 0 ? Math.ceil(((excess / 0.9) * ratio) / 100) * 100 : 0

  const apply = () => {
    if (!household) return
    setHousehold.mutate(
      {
        ...household,
        perSelf: l.perSelf,
        perPartner: l.perPartner,
        perCompany: b.eurl && b.companyPerAllowed ? l.perCompany : 0,
        retainedProfit: b.retainedAllowed ? l.retainedProfit : 0,
        taxReductions: l.otherReductions + sc.breaks.reductions + sc.breaks.credits,
      },
      {
        onSuccess: () => {
          setEdited(null)
          notifications.show({ color: 'teal', message: `Foyer ${year} mis à jour avec le scénario` })
        },
      },
    )
  }

  const lines: Line[] = [
    {
      label: 'À te verser par l’EURL chaque mois',
      hint: 'Rémunération nette de cotisations, avant impôt sur le revenu',
      value: (p) => p.remuneration / 12,
      good: null,
      strong: true,
      hide: !b.eurl,
    },
    { label: 'Rémunération nette (par an)', value: (p) => p.remuneration, good: null },
    {
      label: 'Dividendes, nets de prélèvements sociaux',
      hint: `${euros(b.dividends)} bruts, saisis dans Charges et cotisations : les mêmes dans chaque scénario`,
      value: (p) => p.dividends,
      good: null,
      hide: b.dividends <= 0,
    },
    { label: 'Cotisations sociales', value: (p) => p.contributions, good: 'down', hide: !b.eurl },
    { label: 'Bénéfice laissé dans la société', value: (p) => p.retained, good: null, hide: !b.retainedAllowed },
    { label: 'Impôt sur les sociétés', value: (p) => p.corporateTax, good: 'down', hide: !b.eurl || b.ir },
    {
      label: 'Prélèvements sociaux sur le bénéfice laissé',
      hint: 'SASU à l’IR : le bénéfice laissé est imposé chez toi, avec les prélèvements sociaux',
      value: (p) => p.quotaLevies,
      good: 'down',
      hide: !(b.ir && b.retainedAllowed),
    },
    { label: 'Revenu net imposable', value: (p) => p.taxable, good: null },
    {
      label: 'Réductions et crédits d’impôt',
      value: (p) => p.reductions + p.credits,
      good: 'up',
    },
    { label: `Impôt sur les revenus ${year}`, value: (p) => p.incomeTax, good: 'down', strong: true },
    {
      label: 'Ressources CAF',
      hint: b.cafTier1 !== null ? `Plafond ${euros(b.cafTier1)}` : undefined,
      value: (p) => p.cafResources,
      good: 'down',
    },
    {
      label: `Allocations ${b.allowanceYear} (par an)`,
      hint: 'Perçues deux ans plus tard',
      value: (p) => p.allowances,
      good: 'up',
    },
    { label: 'Versements PER (pro + perso)', value: (p) => p.per, good: null },
    ...(b.eurl && b.companyPerAllowed
      ? [
          {
            label: 'dont PER pro (payé par l’EURL)',
            hint: 'Pris sur ta rémunération : baisse l’impôt et les ressources CAF',
            value: (p: Projection) => p.companyPer,
            good: null,
          },
          {
            label: 'dont PER perso (toi et conjoint)',
            hint: 'Depuis vos comptes : baisse l’impôt, pas les ressources CAF',
            value: (p: Projection) => p.per - p.companyPer,
            good: null,
          },
        ]
      : []),
    { label: 'Dons et services payés', value: (p) => p.spending, good: null },
    {
      label: 'Disponible cette année',
      hint: 'Revenus + allocations perçues − impôt − PER − dons et services',
      value: (p) => p.available,
      good: 'up',
      strong: true,
    },
    {
      label: 'Revenu net du foyer par mois',
      hint:
        b.received === null
          ? 'Allocations perçues non calculables (foyer de N − 2 à saisir)'
          : `Dont ${euros(b.received / 12)} d’allocations perçues`,
      value: (p) => p.monthly,
      good: 'up',
      strong: true,
    },
    {
      label: 'Épargne libre par mois',
      hint: `Au-delà des ${euros(need)} nécessaires : compte, assurance vie, disponible à tout moment`,
      value: (p) => free(p),
      good: 'up',
      strong: true,
      hide: need <= 0,
    },
    ...(b.retainedAllowed
      ? [
          {
            label: 'Réserve d’intercontrat dans la société par mois',
            hint: b.ir
              ? 'Bénéfice laissé, déjà imposé chez toi : il sortira sans autre coût. À ne prendre que pendant un intercontrat.'
              : `Ce qu’elle te donnera une fois versée en rémunération : trésorerie après IS, moins cotisations et impôt à ${Math.round(goals.payoutRate * 100)} %. À ne prendre que pendant un intercontrat ; en plus d’une année travaillée, elle fait monter les ressources CAF.`,
            value: (p: Projection) => reserveNet(p) / 12,
            good: 'up' as const,
          },
        ]
      : []),
    {
      label: 'PER par mois (pro + perso)',
      hint: 'Bloqué jusqu’à la retraite (sauf achat de la résidence principale)',
      value: (p) => p.per / 12,
      good: null,
    },
    {
      label: 'Mis de côté',
      hint:
        (b.retainedAllowed ? `PER + trésorerie de la société${b.ir ? '' : ' après IS'}` : 'PER') +
        (need > 0 ? ', en plus de l’épargne personnelle' : ''),
      value: (p) => p.per + p.treasury,
      good: 'up',
    },
    {
      label: 'Bilan',
      hint: `Disponible + mis de côté + allocations ${b.allowanceYear}`,
      value: (p) => p.wealth + (p.allowances ?? 0),
      good: 'up',
      strong: true,
    },
  ]

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Optimisation {year}</Title>
        {sim.isFetching && <Loader size="sm" />}
      </Group>
      <Notes size="sm">
        <Note>
          Simule les leviers qui réduisent l’impôt sur les revenus {year} (avis d’impôt {year + 1}) et leur effet sur
          les allocations familiales de {b.allowanceYear}.
        </Note>
        <Note term="Actuel">
          le foyer {year} tel que saisi, pour {euros(b.revenue)} de chiffre d’affaires.
        </Note>
      </Notes>
      <GoalsCard
        year={year}
        eurl={b.retainedAllowed}
        current={b.current}
        need={b.need}
        onTry={(p) =>
          // Garde les autres leviers du scénario (dons, enfants…).
          setEdited({
            year,
            levers: {
              ...l,
              perSelf: p.perSelf,
              perPartner: p.perPartner,
              perCompany: p.perCompany,
              retainedProfit: p.retainedProfit,
            },
          })
        }
      />
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Card withBorder>
          <Title order={4}>Leviers</Title>
          <Stack mt="sm" gap="lg">
            <div>
              <Text fw={600} size="sm">
                Plan d’épargne retraite (PER)
              </Text>
              <SimpleGrid cols={b.eurl && b.companyPerAllowed ? 3 : 2} mt={4}>
                {b.eurl && b.companyPerAllowed && (
                  <Amount
                    label="PER pro (payé par l’EURL)"
                    value={l.perCompany}
                    onChange={(perCompany) => set({ perCompany })}
                  />
                )}
                <Amount
                  label="PER perso toi (6NS)"
                  value={l.perSelf}
                  onChange={(perSelf) => set({ perSelf })}
                />
                <Amount
                  label="PER perso conjoint (6NT)"
                  value={l.perPartner}
                  onChange={(perPartner) => set({ perPartner })}
                />
              </SimpleGrid>
              <Notes mt={4}>
                <Note term="Déduit du revenu imposable">l’économie vaut ta tranche marginale.</Note>
                <Note term="Bloqué">jusqu’à la retraite (sauf achat de la résidence principale), imposé à la sortie.</Note>
                {b.eurl && sc.companyPerCeiling !== null ? (
                  <>
                    <Note term="PER pro">
                      payé par l’EURL, pris sur ta rémunération : il baisse aussi les ressources CAF, dans le plafond du
                      gérant (154 bis) : {euros(sc.companyPerCeiling)}.
                    </Note>
                    <Note term="PER perso">sans effet sur la CAF.</Note>
                  </>
                ) : (
                  <Note term="CAF">sans effet sur les ressources.</Note>
                )}
                <Note term="Plafond de l’avis">
                {b.perCeiling === null ? (
                  <>
                    inconnu : saisis-le dans le{' '}
                    <Anchor component={Link} to="/finances/parametres" size="xs">
                      foyer
                    </Anchor>{' '}
                    (avis d’impôt {year}).
                  </>
                ) : b.perCeilingEstimate ? (
                  <>
                    <b>estimé</b> : {euros(b.perCeilingEstimate.total)}, soit{' '}
                    {b.perCeilingEstimate.carryKnown
                      ? `${euros(b.perCeilingEstimate.carry)} de reste du plafond ${b.perCeilingEstimate.fromYear} non versé, plus `
                      : `(plafond ${b.perCeilingEstimate.fromYear} non saisi, son reste n’est pas compté) `}
                    {euros(b.perCeilingEstimate.fresh)} pour 10 % des revenus {b.perCeilingEstimate.fromYear}.
                    Remplace-le par celui de l’avis d’impôt {year} dans le{' '}
                    <Anchor component={Link} to="/finances/parametres" size="xs">
                      foyer
                    </Anchor>{' '}
                    dès qu’il arrive.
                  </>
                ) : (
                  <>disponible pour le foyer : {euros(b.perCeiling)}.</>
                )}
                </Note>
              </Notes>
              {sc.perOverCeiling > 0 && (
                <Alert color="orange" mt="xs" p="xs">
                  {euros(sc.perOverCeiling)} au-delà du plafond : non déductibles.
                </Alert>
              )}
            </div>

            {b.retainedAllowed && (
              <div>
                <Text fw={600} size="sm">
                  Bénéfice laissé dans la société
                </Text>
                <Amount
                  label="Part de la marge non versée"
                  value={l.retainedProfit}
                  max={Math.max(0, Math.floor(cur.margin))}
                  onChange={(retainedProfit) => set({ retainedProfit })}
                  description={
                    b.ir
                      ? `Marge ${euros(cur.margin)}. Imposé chez toi, prélèvements sociaux ${euros(sc.quotaLevies)}, trésorerie ${euros(sc.treasury)}.`
                      : `Marge ${euros(cur.margin)}. IS ${euros(sc.corporateTax)}, trésorerie ${euros(sc.treasury)}.`
                  }
                />
                {toCeiling > 0 && !b.ir && (
                  <Button
                    variant="light"
                    size="xs"
                    mt="xs"
                    onClick={() => set({ retainedProfit: Math.min(Math.floor(cur.margin), l.retainedProfit + toCeiling) })}
                  >
                    Repasser sous le plafond CAF{goals.cafMargin > 0 ? `, marge de ${euros(goals.cafMargin)} comprise` : ''} (≈{' '}
                    {euros(toCeiling)} de plus)
                  </Button>
                )}
                {b.ir ? (
                  <Notes mt={4}>
                    <Note term="SASU à l’IR">
                      pas de cotisations, mais l’impôt sur le revenu au barème (sans abattement) et 18,6 % de
                      prélèvements sociaux, payés par le foyer. Les ressources CAF ne baissent pas : le bénéfice y
                      compte en entier.
                    </Note>
                    <Note term="Plus tard">déjà imposé, il sort de la société sans autre coût.</Note>
                  </Notes>
                ) : (
                <Notes mt={4}>
                  <Note term="Coût">
                    ni cotisations ni impôt sur le revenu, mais 15 % d’IS (25 % au-delà de 42 500 €), et des ressources
                    CAF en baisse.
                  </Note>
                  <Note term="Plus tard">
                    l’argent reste dans la société, à reprendre en rémunération. En dividendes, la part au-delà de 10 %
                    du capital et du compte courant paie des cotisations TNS, sans droits, en plus de l’impôt : avec un
                    petit capital, c’est moins bon que la rémunération.
                  </Note>
                  <Note term="Retraite">moins de rémunération, c’est aussi moins de droits.</Note>
                </Notes>
                )}
              </div>
            )}

            <div>
              <Text fw={600} size="sm">
                Dons
              </Text>
              <SimpleGrid cols={2} mt={4}>
                <Amount
                  label="Associations (66 %)"
                  value={l.donations}
                  onChange={(donations) => set({ donations })}
                />
                <Amount
                  label="Aide aux personnes (75 %)"
                  value={l.donationsAid}
                  onChange={(donationsAid) => set({ donationsAid })}
                />
              </SimpleGrid>
              <Notes mt={4}>
                <Note term="Aide aux personnes en difficulté">
                  (repas, logement, soins) réduction d’impôt de 75 % jusqu’à 1 000 €, puis 66 %.
                </Note>
                <Note term="Plafond">66 % dans la limite de 20 % du revenu imposable.</Note>
                <Note term="Réduction">{euros(sc.breaks.donations)}.</Note>
              </Notes>
            </div>

            <div>
              <Text fw={600} size="sm">
                Enfants scolarisés
              </Text>
              <SimpleGrid cols={3} mt={4}>
                <Count label="Collège (61 €)" value={l.college} onChange={(college) => set({ college })} />
                <Count
                  label="Lycée (153 €)"
                  value={l.highSchool}
                  onChange={(highSchool) => set({ highSchool })}
                />
                <Count
                  label="Supérieur (183 €)"
                  value={l.higherEducation}
                  onChange={(higherEducation) => set({ higherEducation })}
                />
              </SimpleGrid>
              <Text size="xs" c="dimmed" mt={4}>
                Réduction forfaitaire par enfant à charge scolarisé au 31 décembre :{' '}
                {euros(sc.breaks.schooling)}.
              </Text>
            </div>

            <div>
              <Text fw={600} size="sm">
                Services à la personne
              </Text>
              <Amount
                label="Emploi à domicile (dépenses de l’année)"
                value={l.homeHelp}
                onChange={(homeHelp) => set({ homeHelp })}
                description="Ménage, soutien scolaire, jardinage… : crédit de 50 % de 12 000 € + 1 500 € par enfant (15 000 € au plus), remboursé s’il dépasse l’impôt."
              />
              <SimpleGrid cols={2} mt="xs">
                <Amount
                  label="Garde d’enfants de moins de 6 ans"
                  value={l.childcare}
                  onChange={(childcare) => set({ childcare })}
                />
                <Count
                  label="Enfants gardés"
                  value={l.childcareKids}
                  onChange={(childcareKids) => set({ childcareKids })}
                />
              </SimpleGrid>
              <Text size="xs" c="dimmed" mt={4}>
                Crèche, assistante maternelle : crédit de 50 % de 3 500 € par enfant, après déduction
                des aides. Crédits : {euros(sc.breaks.credits)}.
              </Text>
            </div>

            <Amount
              label="Autres réductions déjà saisies dans le foyer"
              value={l.otherReductions}
              onChange={(otherReductions) => set({ otherReductions })}
              description="Montant « Réductions et crédits d’impôt » du foyer. S’il comprend déjà des dons ou la scolarité, ne les compte pas deux fois."
            />

            <Group justify="flex-end">
              <Button variant="default" onClick={() => setEdited(null)}>
                Revenir au foyer
              </Button>
              <Button onClick={apply} loading={setHousehold.isPending} disabled={!household}>
                Appliquer au foyer {year}
              </Button>
            </Group>
            <Text size="xs" c="dimmed" mt={-8} ta="right">
              Enregistre le PER, le bénéfice laissé dans l’EURL et le total des réductions et crédits.
            </Text>
          </Stack>
        </Card>

        <Stack>
          <Card withBorder>
            <Title order={4}>Résultat</Title>
            <Table mt="xs" fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  <Table.Th ta="right">Actuel</Table.Th>
                  <Table.Th ta="right">Scénario</Table.Th>
                  <Table.Th ta="right">Écart</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {lines
                  .filter((x) => !x.hide)
                  .map((x, i) => {
                    const a = x.value(cur)
                    const v = x.value(sc)
                    const fw = x.strong ? 700 : undefined
                    return (
                      <Table.Tr key={i}>
                        <Table.Td>
                          <Text size="sm" fw={fw}>
                            {x.label}
                          </Text>
                          {x.hint && (
                            <Text size="xs" c="dimmed">
                              {x.hint}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td ta="right" fw={fw} style={{ whiteSpace: 'nowrap' }}>
                          {a === null ? 'N/A' : euros(a)}
                        </Table.Td>
                        <Table.Td ta="right" fw={fw} style={{ whiteSpace: 'nowrap' }}>
                          {v === null ? 'N/A' : euros(v)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {a === null || v === null ? '' : <Delta value={v - a} good={x.good} />}
                        </Table.Td>
                      </Table.Tr>
                    )
                  })}
              </Table.Tbody>
            </Table>
            {sc.allowances === null && (
              <Text size="xs" c="dimmed" mt="xs">
                Allocations : saisis le montant à taux plein des allocations familiales dans les
                paramètres.
              </Text>
            )}
          </Card>

          <Card withBorder>
            <Title order={4}>À savoir</Title>
            <List size="sm" mt="xs" spacing={6}>
              <List.Item>
                <b>Assurance vie : pas déductible.</b> Rien à l’entrée ; l’avantage est à la sortie,
                après 8 ans (abattement de 9 200 € par an sur les gains pour un couple). Un bon
                placement, pas une baisse d’impôt.
              </List.Item>
              <List.Item>
                <b>PER ou trésorerie ?</b>{' '}
                {b.eurl
                  ? 'Le PER pro, payé par l’EURL, baisse l’impôt et les ressources CAF ; le PER perso, l’impôt seulement. Dans les deux cas, l’argent est bloqué jusqu’à la retraite. Laisser du bénéfice dans l’EURL baisse aussi l’impôt et les ressources CAF, et l’argent reste disponible dans la société.'
                  : 'Le PER baisse l’impôt sur le revenu, pas les ressources CAF. Laisser du bénéfice dans l’EURL baisse les deux, mais l’argent reste dans la société.'}
              </List.Item>
              <List.Item>
                <b>« IS à 0 »</b> (tout verser en rémunération) donne le plus de revenu disponible
                tout de suite et le plus de droits à la retraite. Laisser du bénéfice n’a d’intérêt
                que pour garder une trésorerie (intercontrat, investissement) ou rester sous le
                plafond CAF.
              </List.Item>
              <List.Item>
                Les crédits (emploi à domicile, garde) sont remboursés même sans impôt ; les
                réductions (dons, scolarité) ne vont pas au-delà de l’impôt.
              </List.Item>
            </List>
          </Card>
        </Stack>
      </SimpleGrid>
    </Stack>
  )
}
