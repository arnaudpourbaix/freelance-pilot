import { Card, Group, Select, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import { Note, Notes } from '../../components/Notes.tsx'
import { MONTHS, useBankYear, type BankTransaction, type BudgetLine } from '../../finance.ts'
import { SHORT_MONTHS, sum } from './amounts.ts'
import { CategoryDonut, type Slice } from './CategoryDonut.tsx'
import { OFF_LIVING, TO_CLASSIFY, isExpense, money, topOf, type Parents } from './categories.ts'

const NO_PARENTS: Parents = {}
const ALL = MONTHS.map((_, m) => m)

/** Écart notable : au moins 50 €, et au moins 20 % du prévu. */
const NOTABLE_EUROS = 50
const NOTABLE_SHARE = 0.2
/** Écarts affichés au plus. */
const MAX_GAPS = 5

type Tree = Map<string, Map<string, Map<string, number>>>

/** Catégorie → sous-catégorie → élément (libellé de dépense, ou commerce), montants ajoutés. */
function add(tree: Tree, parents: Parents, category: string, item: string, amount: number) {
  const top = topOf(parents, category)
  const subs = tree.get(top) ?? new Map<string, Map<string, number>>()
  tree.set(top, subs)
  const items = subs.get(category) ?? new Map<string, number>()
  subs.set(category, items)
  items.set(item, (items.get(item) ?? 0) + amount)
}

/**
 * Parts de l'anneau : par catégorie, puis par sous-catégorie s'il y en a, et enfin par élément.
 * Un élément remboursé plus que dépensé compte pour zéro.
 */
function slicesOf(tree: Tree, named: (c: string) => string): Slice[] {
  const leaf = (items: Map<string, number>) =>
    [...items].map(([label, amount]) => ({ category: label, amount: Math.max(0, amount) }))
  return [...tree].map(([top, subs]) => {
    const detailed = [...subs.keys()].some((c) => c !== top)
    const items = detailed
      ? [...subs].map(([c, its]) => {
          const l = leaf(its)
          return {
            category: c === top ? `${named(top)} (non détaillé)` : named(c),
            amount: sum(l.map((i) => i.amount)),
            items: l,
          }
        })
      : leaf(subs.get(top)!)
    return { category: named(top), amount: sum(items.map((i) => i.amount)), items }
  })
}

const lastOfMonth = (year: number, m: number) => new Date(Date.UTC(year, m + 1, 0)).getUTCDate()
const day = (year: number, m: number, d: number) =>
  `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const frenchDay = (d: string) => d.split('-').reverse().join('/')

/**
 * Répartition des dépenses par catégorie, sur l'année, un mois ou les mois complets des relevés :
 * le prévu du budget, et le réel des opérations du compte du foyer à côté, seulement sur une
 * période que les relevés couvrent entièrement (sinon la comparaison n'a pas de sens) ; puis les
 * écarts notables entre les deux.
 */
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
  const bank = useBankYear(year)
  const firstDay = bank.data?.firstDay ?? null
  const lastDay = bank.data?.lastDay ?? null
  // Mois entièrement couverts par les relevés importés.
  const complete = (m: number) =>
    firstDay !== null &&
    lastDay !== null &&
    firstDay <= day(year, m, 1) &&
    lastDay >= day(year, m, lastOfMonth(year, m))
  const covered = ALL.filter(complete)
  const partial = covered.length > 0 && covered.length < 12
  const [choice, setPeriod] = useState('year')
  // Les relevés ont pu changer : une période qui n'existe plus revient à l'année.
  const period = choice === 'complete' && !partial ? 'year' : choice
  const months = period === 'year' ? ALL : period === 'complete' ? covered : [Number(period)]
  const realShown = bank.data !== undefined && months.every(complete)

  const named = (c: string) => (offLiving.includes(c) ? `${c} (${OFF_LIVING})` : c)
  const planned: Tree = new Map()
  for (const l of lines)
    add(planned, parents, l.category, l.label, sum(months.map((m) => l.months[m].planned)))
  const real: Tree = new Map()
  if (realShown)
    for (const t of bank.data.transactions as BankTransaction[]) {
      if (!isExpense(t.category) || !months.includes(Number(t.date.slice(5, 7)) - 1)) continue
      add(real, parents, t.category ?? TO_CLASSIFY, t.merchant || t.label, -t.amount)
    }
  const plannedSlices = slicesOf(planned, named)
  const realSlices = slicesOf(real, named)

  // Écarts par catégorie de premier niveau, les plus gros d'abord.
  const amountOf = (slices: Slice[]) => new Map(slices.map((s) => [s.category, s.amount]))
  const p = amountOf(plannedSlices)
  const r = amountOf(realSlices)
  const gaps = realShown
    ? [...new Set([...p.keys(), ...r.keys()])]
        .map((category) => ({ category, planned: p.get(category) ?? 0, real: r.get(category) ?? 0 }))
        .map((g) => ({ ...g, gap: g.real - g.planned }))
        .filter((g) => Math.abs(g.gap) >= NOTABLE_EUROS && Math.abs(g.gap) >= NOTABLE_SHARE * g.planned)
        .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))
        .slice(0, MAX_GAPS)
    : []

  const label =
    period === 'year'
      ? 'l’année'
      : period === 'complete'
        ? `${SHORT_MONTHS[covered[0]]} → ${SHORT_MONTHS[covered[covered.length - 1]]}`
        : 'le mois'
  const round = (n: number) => money(Math.round(n))
  return (
    <Card withBorder>
      <Group justify="space-between" mb="sm">
        <Title order={4}>Répartition par catégorie</Title>
        <Select
          aria-label="Période"
          size="xs"
          w={190}
          data={[
            { value: 'year', label: `Année ${year}` },
            ...(partial
              ? [
                  {
                    value: 'complete',
                    label: `Mois complets (${SHORT_MONTHS[covered[0]]} → ${SHORT_MONTHS[covered[covered.length - 1]]})`,
                  },
                ]
              : []),
            ...MONTHS.map((m, i) => ({ value: String(i), label: m })),
          ]}
          value={period}
          onChange={(v) => v && setPeriod(v)}
          allowDeselect={false}
        />
      </Group>
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Prévu
          </Text>
          <CategoryDonut slices={plannedSlices} total={`Prévu sur ${label}`} />
        </Stack>
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Réel
          </Text>
          {realShown ? (
            realSlices.some((s) => s.amount > 0) ? (
              <CategoryDonut slices={realSlices} total={`Réel sur ${label}`} />
            ) : (
              <Text size="sm" c="dimmed">
                Aucune dépense dans les opérations de la période.
              </Text>
            )
          ) : (
            <Text size="sm" c="dimmed">
              {bank.isPending
                ? 'Chargement des opérations…'
                : firstDay === null || lastDay === null
                  ? `Aucun relevé importé pour ${year}.`
                  : `Les relevés vont du ${frenchDay(firstDay)} au ${frenchDay(lastDay)} : ${
                      period === 'year' ? 'l’année' : 'ce mois'
                    } n’est pas entièrement couvert, la comparaison n’aurait pas de sens.${
                      partial ? ' Choisis « Mois complets » ou un mois couvert.' : ''
                    }`}
            </Text>
          )}
        </Stack>
      </SimpleGrid>
      {realShown && (
        <Stack gap={4} mt="md">
          <Text fw={600} size="sm">
            Écarts notables
          </Text>
          {gaps.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucun : chaque catégorie reste à moins de {NOTABLE_EUROS} € ou de {NOTABLE_SHARE * 100} % de son
              prévu.
            </Text>
          ) : (
            gaps.map((g) => (
              <Text key={g.category} size="sm">
                <Text span inherit fw={500}>
                  {g.category}
                </Text>{' '}
                : {round(g.real)} dépensés pour {g.planned ? `${round(g.planned)} prévus` : 'rien de prévu'}{' '}
                <Text span inherit c={g.gap > 0 ? 'red' : 'teal'}>
                  ({g.gap > 0 ? '+' : '−'} {round(Math.abs(g.gap))}
                  {g.planned ? `, ${g.gap > 0 ? '+' : '−'}${Math.round((Math.abs(g.gap) / g.planned) * 100)} %` : ''})
                </Text>
              </Text>
            ))
          )}
        </Stack>
      )}
      <Notes mt="sm">
        <Note term="Détail">
          clique une catégorie pour voir la répartition de ses dépenses (par dépense prévue, ou par commerce pour le
          réel).
        </Note>
        <Note term="Réel">
          opérations du compte du foyer, remboursements déduits ; affiché seulement sur des mois entièrement couverts
          par les relevés.
        </Note>
        <Note term="Autres">au-delà de 7 catégories, les plus petites y sont regroupées.</Note>
        {offLiving.length > 0 && (
          <Note term={OFF_LIVING}>payées par l’épargne, hors du revenu nécessaire pour vivre.</Note>
        )}
      </Notes>
    </Card>
  )
}
