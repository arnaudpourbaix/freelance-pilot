import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  CloseButton,
  Collapse,
  FileButton,
  Group,
  Loader,
  MultiSelect,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Badge,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconChevronLeft, IconChevronRight, IconPlus, IconSearch, IconTrash, IconUpload } from '@tabler/icons-react'
import { Fragment, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Note, Notes } from '../../components/Notes.tsx'
import {
  MONTHS,
  useBankMonth,
  useBankMutations,
  useBankYear,
  useCategoryRules,
  useCategoryTransactions,
  useDefaultRules,
  useToClassify,
  type Account,
  type BankTransaction,
  type MerchantGroup,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { CashModal, ClassifyModal, RuleCount, TransactionList } from './bank.tsx'
import {
  NO_MATCH,
  isRejected,
  PRO_TARGETS,
  VAT_RATE,
  chargeSource,
  monthCheck,
  rowState,
  sortTargets,
  unclassified,
  usePlanned,
  useProCharges,
  useProTargets,
  type ChargeSource,
  type RowState,
} from './pro.ts'
import { ConditionRules } from './ConditionRules.tsx'
import { HiwaySync } from './HiwaySync.tsx'
import { RecurringPayments } from './RecurringPayments.tsx'
import { AddChargeModal, RetainActualModal, type ActualSource } from './proCharge.tsx'
import {
  OUTSIDE,
  SAVINGS,
  UNKNOWN,
  byFamily,
  chosenIn,
  familyFilter,
  isExpense,
  money,
  readStatement,
  searchUrl,
  topOf,
  useCategories,
  useParents,
  type Parents,
} from './categories.ts'
import { FamilyOption } from './CategoryPicker.tsx'

const NO_PARENTS: Parents = {}
import { filterGroups } from './toClassifyFilter.ts'
import { useCanWrite } from '../../sharing.ts'
import { useYear } from './useYear.ts'

/** Un relevé d'un an tient en moins de 1 Mo ; l'API accepte jusqu'à 3 Mo. */
const MAX_SIZE = 2_500_000

const frenchDay = (d: string) => d.split('-').reverse().join('/')
const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

function ImportButton({ account, onImported }: { account: Account; onImported: (toClassify: number) => void }) {
  const { importStatement } = useBankMutations(account)
  const [reading, setReading] = useState(false)
  const onFile = async (file: File | null) => {
    if (!file) return
    if (file.size > MAX_SIZE) {
      notifications.show({ color: 'red', message: 'Relevé trop volumineux : exporte une période plus courte.' })
      return
    }
    setReading(true)
    try {
      const r = await importStatement.mutateAsync(await readStatement(file))
      notifications.show({
        title: `${r.added} opération${r.added > 1 ? 's' : ''} ajoutée${r.added > 1 ? 's' : ''}`,
        message: [
          r.from && r.to ? `Relevé du ${frenchDay(r.from)} au ${frenchDay(r.to)}.` : '',
          r.known ? `${r.known} déjà importée${r.known > 1 ? 's' : ''}, ignorée${r.known > 1 ? 's' : ''}.` : '',
          r.toClassify
            ? `${r.toClassify} ${account === 'PRO' ? 'sans correspondance' : 'à classer'}.`
            : account === 'PRO'
              ? 'Tout correspond à un poste prévu.'
              : 'Tout est classé.',
        ]
          .filter(Boolean)
          .join(' '),
      })
      onImported(r.toClassify)
    } catch (err) {
      notifications.show({ color: 'red', message: (err as Error).message })
    } finally {
      setReading(false)
    }
  }
  return (
    <FileButton
      onChange={(f) => void onFile(f)}
      accept={account === 'PRO' ? '.csv,.CSV,text/csv' : '.ofx,.OFX,application/x-ofx'}
    >
      {(props) => (
        <Button {...props} leftSection={<IconUpload size={16} />} loading={reading}>
          {account === 'PRO' ? 'Importer un export Swan' : 'Importer un relevé'}
        </Button>
      )}
    </FileButton>
  )
}

// ---------------------------------------------------------------- Mois

/** Mois affiché au départ : le mois en cours pour l'année en cours, sinon décembre. */
const startMonth = (year: number) => {
  const now = today()
  return Number(now.slice(0, 4)) === year ? Number(now.slice(5, 7)) : 12
}

function MonthNav({ year, month, setMonth }: { year: number; month: number; setMonth: (m: number) => void }) {
  return (
    <Group justify="space-between" wrap="nowrap">
      <ActionIcon variant="default" size="lg" aria-label="Mois précédent" disabled={month === 1} onClick={() => setMonth(month - 1)}>
        <IconChevronLeft size={18} />
      </ActionIcon>
      <Title order={3} ta="center">
        {MONTHS[month - 1]} {year}
      </Title>
      <ActionIcon variant="default" size="lg" aria-label="Mois suivant" disabled={month === 12} onClick={() => setMonth(month + 1)}>
        <IconChevronRight size={18} />
      </ActionIcon>
    </Group>
  )
}

function MonthOperations({ year, categories, account }: { year: number; categories: string[]; account: Account }) {
  const now = today()
  const [month, setMonth] = useState(startMonth(year))
  const [chosen, setChosen] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [cash, setCash] = useState(false)
  const canWrite = useCanWrite('operations')
  const pro = account === 'PRO'
  const { data, isPending, isError, error } = useBankMonth(year, month, account)
  const txs = data?.transactions ?? []
  const nameOf = (t: BankTransaction) => t.category ?? unclassified(account)
  // Compte du foyer : une catégorie parente choisie garde ses sous-catégories.
  const familyParents = useParents()
  const parents = pro ? NO_PARENTS : familyParents
  const used = byFamily(
    [...new Set(txs.flatMap((t) => [nameOf(t), topOf(parents, nameOf(t))]))].sort((a, b) => a.localeCompare(b, 'fr')),
    parents,
  )
  const shown = txs.filter(
    (t) =>
      (chosen.length === 0 || chosenIn(chosen, parents, nameOf(t))) &&
      fold(`${t.merchant} ${t.label} ${t.memo}`).includes(fold(search)),
  )
  const spent = -txs.filter((t) => isExpense(t.category)).reduce((s, t) => s + t.amount, 0)
  const outsideIn = txs.filter((t) => t.category === OUTSIDE && t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const outsideOut = -txs.filter((t) => t.category === OUTSIDE && t.amount < 0).reduce((s, t) => s + t.amount, 0)
  const saved = -txs.filter((t) => t.category && SAVINGS.includes(t.category)).reduce((s, t) => s + t.amount, 0)
  // Compte pro : une opération refusée n'a pas bougé le compte.
  const moved = txs.filter((t) => !isRejected(t))
  const credits = moved.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const debits = -moved.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0)
  const rejected = txs.length - moved.length
  return (
    <Stack>
      <MonthNav year={year} month={month} setMonth={setMonth} />
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          <Card withBorder>
            {pro ? (
              <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md" verticalSpacing="sm">
                <div>
                  <Text size="xs" c="dimmed">
                    Entrées
                  </Text>
                  <Text fw={700} size="lg" c="teal">
                    + {money(Math.round(credits * 100) / 100)}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Sorties
                  </Text>
                  <Text fw={700} size="lg">
                    − {money(Math.round(debits * 100) / 100)}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Opérations
                  </Text>
                  <Text fw={700} size="lg">
                    {txs.length}
                  </Text>
                  <Text size="xs" c="dimmed">
                    dont {txs.filter((t) => t.category === null).length} sans correspondance
                    {rejected > 0 && `, ${rejected} refusée${rejected > 1 ? 's' : ''}`}
                  </Text>
                </div>
              </SimpleGrid>
            ) : (
              <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md" verticalSpacing="sm">
                <div>
                  <Text size="xs" c="dimmed">
                    Dépenses du budget
                  </Text>
                  <Text fw={700} size="lg">
                    {money(Math.round(spent * 100) / 100)}
                  </Text>
                  <Text size="xs" c="dimmed">
                    remboursements déduits
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Hors budget
                  </Text>
                  <Text fw={700} size="lg">
                    + {money(Math.round(outsideIn * 100) / 100)}
                  </Text>
                  <Text size="xs" c="dimmed">
                    sorties − {money(Math.round(outsideOut * 100) / 100)}
                    {saved !== 0 && ` ; épargne ${money(Math.round(saved * 100) / 100)}`}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Opérations
                  </Text>
                  <Text fw={700} size="lg">
                    {txs.length}
                  </Text>
                  <Text size="xs" c="dimmed">
                    dont {txs.filter((t) => t.category === null).length} à classer
                  </Text>
                </div>
              </SimpleGrid>
            )}
          </Card>
          <Group gap="xs" align="flex-end" wrap="wrap">
            <MultiSelect
              aria-label={pro ? 'Postes' : 'Catégories'}
              placeholder={chosen.length ? undefined : pro ? 'Tous les postes' : 'Toutes les catégories'}
              data={used}
              filter={familyFilter(parents)}
              renderOption={({ option }) => <FamilyOption value={option.value} parents={parents} />}
              value={chosen}
              onChange={setChosen}
              clearable
              searchable
              style={{ flex: '1 1 220px' }}
            />
            <TextInput
              aria-label="Rechercher une opération"
              placeholder="Rechercher une opération"
              leftSection={<IconSearch size={16} />}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              rightSection={
                search ? (
                  <CloseButton size="sm" aria-label="Effacer la recherche" onClick={() => setSearch('')} />
                ) : undefined
              }
              style={{ flex: '1 1 220px' }}
            />
            {canWrite && !pro && (
              <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setCash(true)}>
                Dépense en espèces
              </Button>
            )}
          </Group>
          {shown.length === 0 ? (
            <Text c="dimmed" size="sm">
              {txs.length ? 'Aucune opération ne correspond au filtre.' : 'Aucune opération ce mois-ci.'}
            </Text>
          ) : (
            <Card withBorder py={0}>
              <TransactionList transactions={shown} categories={categories} firstDivider={false} account={account} />
            </Card>
          )}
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
        </>
      )}
    </Stack>
  )
}

// ---------------------------------------------------------------- À classer

function MerchantCard({
  group,
  of,
  onClassify,
  onAddCharge,
  categories,
  account,
}: {
  group: MerchantGroup
  /** Opérations du commerce avant le filtre : plus que celles du groupe s'il en cache. */
  of: number
  onClassify: () => void
  onAddCharge: () => void
  categories: string[]
  account: Account
}) {
  const [toggled, setOpen] = useState(false)
  // Filtre qui cache une partie du commerce : ses opérations se classent une à une, car classer
  // le commerce toucherait aussi celles qu'on ne voit pas.
  const partial = group.count < of
  const open = toggled || partial
  const canWrite = useCanWrite('operations') && !partial
  const pro = account === 'PRO'
  const { classifyMerchant } = useBankMutations(account)
  const search = searchUrl(group.merchant)
  // Je ne sais pas : ses opérations affichées (de l'année) passent en Inconnu, sans règle.
  const unknown = () =>
    classifyMerchant.mutate(
      {
        merchant: group.merchant,
        category: UNKNOWN,
        remember: false,
        year: Number(group.transactions[0]?.date.slice(0, 4)) || undefined,
      },
      { onError: (err) => notifications.show({ color: 'red', message: err.message }) },
    )
  return (
    <Card withBorder pb={open ? 0 : undefined}>
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text fw={500} style={{ overflowWrap: 'anywhere' }}>
            {group.merchant}
          </Text>
          {partial ? (
            <Text size="sm" c="dimmed">
              {group.count} opération{group.count > 1 ? 's' : ''} sur {of} · {group.total < 0 ? '−' : '+'}{' '}
              {money(Math.abs(group.total))}, à {pro ? 'rattacher' : 'classer'} une à une
            </Text>
          ) : (
            <Anchor component="button" type="button" size="sm" onClick={() => setOpen(!open)}>
              {group.count} opération{group.count > 1 ? 's' : ''} · {group.total < 0 ? '−' : '+'}{' '}
              {money(Math.abs(group.total))}
            </Anchor>
          )}
        </div>
        {canWrite && (
          <Button size="xs" onClick={onClassify} style={{ flexShrink: 0 }}>
            {pro ? 'Rattacher' : 'Classer'}
          </Button>
        )}
      </Group>
      {(search || canWrite) && (
        <Group gap="xs" mt={4}>
          {search && (
            <Button
              component="a"
              href={search}
              target="_blank"
              rel="noreferrer"
              size="compact-xs"
              variant="subtle"
              leftSection={<IconSearch size={14} />}
            >
              Rechercher
            </Button>
          )}
          {canWrite && pro && (
            <Button size="compact-xs" variant="subtle" leftSection={<IconPlus size={14} />} onClick={onAddCharge}>
              Ajouter aux charges
            </Button>
          )}
          {canWrite && !pro && (
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              onClick={unknown}
              loading={classifyMerchant.isPending}
            >
              Je ne sais pas
            </Button>
          )}
        </Group>
      )}
      <Collapse expanded={open}>
        <TransactionList transactions={group.transactions} categories={categories} account={account} />
      </Collapse>
    </Card>
  )
}

function ToClassify({ year, categories, account }: { year: number; categories: string[]; account: Account }) {
  const { data, isPending, isError, error } = useToClassify(year, account)
  const [, setYear] = useYear()
  const [group, setGroup] = useState<MerchantGroup | null>(null)
  const [charge, setCharge] = useState<ChargeSource | null>(null)
  const [search, setSearch] = useState('')
  const pro = account === 'PRO'
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  const { groups } = data
  const shown = filterGroups(groups, search)
  const found = shown.reduce((n, s) => n + s.group.count, 0)
  // Reste à classer d'autres années : un lien pour y passer. Compte du foyer : les années passées
  // ne sont plus signalées, leur budget est terminé.
  const thisYear = Number(today().slice(0, 4))
  const otherYears = data.otherYears.filter((o) => pro || o.year >= thisYear)
  const others = otherYears.length > 0 && (
    <Alert color="orange" p="xs">
      <Text size="sm">
        Aussi {pro ? 'sans correspondance' : 'à classer'} :{' '}
        {otherYears.map((o, i) => (
          <span key={o.year}>
            {i > 0 && ', '}
            <Anchor component="button" type="button" inherit onClick={() => setYear(o.year)}>
              {o.count} opération{o.count > 1 ? 's' : ''} en {o.year}
            </Anchor>
          </span>
        ))}
        .
      </Text>
    </Alert>
  )
  if (!groups.length)
    return (
      <Stack gap="xs">
        <Text c="dimmed" size="sm">
          {pro ? `Toutes les opérations de ${year} correspondent à un poste prévu.` : `Tout est classé en ${year}.`}
        </Text>
        {others}
      </Stack>
    )
  return (
    <Stack gap="xs">
      {others}
      <Text size="sm" c="dimmed">
        {pro
          ? `${groups.length} fournisseur${groups.length > 1 ? 's' : ''} sans correspondance en ${year}, les plus fréquents d’abord. Rattache chacun à un poste prévu, ou ajoute-le aux charges s’il n’était pas prévu.`
          : `${groups.length} commerce${groups.length > 1 ? 's' : ''} inconnu${groups.length > 1 ? 's' : ''} en ${year}, les plus fréquents d’abord. Classe un commerce d’un coup, ou ouvre ses opérations pour les classer une à une.`}
      </Text>
      <TextInput
        aria-label="Filtrer les opérations à classer"
        placeholder="Libellé ou montant (250 ou 12,50)"
        leftSection={<IconSearch size={16} />}
        rightSection={search && <CloseButton size="sm" aria-label="Effacer le filtre" onClick={() => setSearch('')} />}
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
        maw={420}
      />
      {search.trim() && (
        <Text size="sm" c="dimmed" role="status">
          {found ? `${found} opération${found > 1 ? 's' : ''} trouvée${found > 1 ? 's' : ''}.` : 'Aucune opération ne correspond.'}
        </Text>
      )}
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xs">
        {shown.map(({ group: g, of }) => (
          <MerchantCard
            key={g.merchant}
            group={g}
            of={of}
            onClassify={() => setGroup(g)}
            onAddCharge={() => setCharge(chargeSource({ group: g }))}
            categories={categories}
            account={account}
          />
        ))}
      </SimpleGrid>
      <ClassifyModal
        target={group ? { group } : null}
        onClose={() => setGroup(null)}
        categories={categories}
        account={account}
      />
      <AddChargeModal source={charge} onClose={() => setCharge(null)} />
    </Stack>
  )
}

// ---------------------------------------------------------------- Règles

function Rules({ categories, account, initial }: { categories: string[]; account: Account; initial?: string | null }) {
  // Ouverte depuis une catégorie (Paramètres) : seulement ses règles, jusqu'à effacer le filtre.
  const [only, setOnly] = useState(account === 'PERSO' ? (initial ?? null) : null)
  return (
    <Stack gap="lg">
      {only && (
        <Group gap="xs">
          <Text size="sm">
            Règles de la catégorie{' '}
            <Text span inherit fw={600}>
              {only}
            </Text>
          </Text>
          <CloseButton size="sm" aria-label="Voir toutes les règles" onClick={() => setOnly(null)} />
        </Group>
      )}
      {account === 'PERSO' && <ConditionRules categories={categories} only={only} />}
      <SavedRules categories={categories} account={account} only={only} />
      {account === 'PERSO' && <DefaultRules only={only} />}
    </Stack>
  )
}

/**
 * Toutes les opérations du compte du foyer d'une catégorie, toutes années : ce qu'annonce le
 * compteur des Paramètres, à reclasser au besoin.
 */
function CategoryOperations({ categories, initial }: { categories: string[]; initial?: string | null }) {
  const parents = useParents()
  const [category, setCategory] = useState<string | null>(initial ?? null)
  const { data, isPending, isError, error } = useCategoryTransactions(category)
  // Une catégorie sans usage cette année n'est pas dans la liste de l'année : elle reste choisie.
  const choices = byFamily([...new Set([...categories, ...(category ? [category] : [])])], parents)
  const txs = data?.transactions ?? []
  const total = Math.round(txs.reduce((s, t) => s + t.amount, 0) * 100) / 100
  const years = [...new Set(txs.map((t) => t.date.slice(0, 4)))]
  return (
    <Stack>
      <Select
        aria-label="Catégorie"
        placeholder="Choisis une catégorie"
        data={choices}
        filter={familyFilter(parents)}
        renderOption={({ option }) => <FamilyOption value={option.value} parents={parents} />}
        value={category}
        onChange={setCategory}
        searchable
        maw={360}
      />
      {category === null ? (
        <Text c="dimmed" size="sm">
          Toutes ses opérations, toutes années, les plus récentes d’abord.
        </Text>
      ) : isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : txs.length === 0 ? (
        <Text c="dimmed" size="sm">
          Aucune opération classée dans « {category} ».
        </Text>
      ) : (
        <>
          <Text size="sm" c="dimmed">
            {txs.length} opération{txs.length > 1 ? 's' : ''}
            {years.length > 1 ? ` de ${years[years.length - 1]} à ${years[0]}` : ` en ${years[0]}`} · total{' '}
            {total < 0 ? `− ${money(-total)}` : `+ ${money(total)}`}
            {parents[category] === undefined &&
              Object.values(parents).includes(category) &&
              ' · sans ses sous-catégories'}
          </Text>
          <Card withBorder py={0}>
            <TransactionList transactions={txs} categories={choices} firstDivider={false} />
          </Card>
        </>
      )}
    </Stack>
  )
}

/**
 * Classement automatique du compte du foyer : les mots-clés appliqués aux opérations dont le
 * commerce n'a pas de règle mémorisée, dans l'ordre (le premier qui correspond gagne).
 */
function DefaultRules({ only }: { only?: string | null }) {
  const { data: all } = useDefaultRules()
  if (!all) return null
  const data = only ? all.filter((r) => r.category === only) : all
  if (only && !data.length) return null
  return (
    <Stack gap="xs">
      <div>
        <Title order={5}>Classement automatique</Title>
        <Text size="sm" c="dimmed">
          Sans règle mémorisée pour son commerce, une opération prend la catégorie du premier mot-clé
          trouvé dans son libellé : elle est marquée « auto ». Une règle mémorisée passe toujours devant.
        </Text>
      </div>
      <Card withBorder py={0}>
        {data.map((r, i) => (
          <Group
            key={i}
            justify="space-between"
            wrap="nowrap"
            align="flex-start"
            gap="md"
            py={8}
            style={{ borderTop: i ? '1px solid var(--mantine-color-default-border)' : undefined }}
          >
            <Text size="sm" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {r.match}
            </Text>
            <Badge color="gray" variant="light" style={{ flexShrink: 0, textTransform: 'none' }}>
              {r.category}
            </Badge>
          </Group>
        ))}
      </Card>
    </Stack>
  )
}

function SavedRules({
  categories,
  account,
  only,
}: {
  categories: string[]
  account: Account
  /** Seulement celles de cette catégorie. */
  only?: string | null
}) {
  const pro = account === 'PRO'
  const { data, isPending, isError, error } = useCategoryRules(true, account)
  const { updateRule, removeRule } = useBankMutations(account)
  const canWrite = useCanWrite('operations')
  const [search, setSearch] = useState('')
  const familyParents = useParents()
  const parents = pro ? NO_PARENTS : familyParents
  const onError = (err: Error) => notifications.show({ color: 'red', message: err.message })
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  if (!data.length)
    return (
      <Text c="dimmed" size="sm">
        Aucune règle : elles se créent en {pro ? 'rattachant' : 'classant'} une opération avec « Mémoriser pour les
        prochaines ».
      </Text>
    )
  const shown = data.filter(
    (r) => (!only || r.category === only) && fold(`${r.merchant} ${r.category}`).includes(fold(search)),
  )
  return (
    <Stack gap="xs">
      <TextInput
        aria-label="Rechercher une règle"
        placeholder={pro ? 'Rechercher un fournisseur ou un poste' : 'Rechercher un commerce ou une catégorie'}
        leftSection={<IconSearch size={16} />}
        value={search}
        onChange={(e) => setSearch(e.currentTarget.value)}
        maw={420}
      />
      <Card withBorder py={0}>
        {shown.map((r) => (
          <Group
            key={r.id}
            justify="space-between"
            wrap="wrap"
            gap="xs"
            py={8}
            style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
          >
            <div style={{ minWidth: 0, flex: '1 1 200px' }}>
              <Text size="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
                {r.merchant}
              </Text>
              <RuleCount
                rule={{ kind: 'rules', id: r.id }}
                count={r.count}
                title={`Règle de ${r.merchant}`}
                categories={categories}
                account={account}
              />
            </div>
            <Group gap="xs" wrap="nowrap">
              <Select
                aria-label={`${pro ? 'Poste' : 'Catégorie'} de ${r.merchant}`}
                data={pro ? sortTargets([...categories, r.category]) : byFamily([...categories, r.category], parents)}
                filter={pro ? undefined : familyFilter(parents)}
                renderOption={pro ? undefined : ({ option }) => <FamilyOption value={option.value} parents={parents} />}
                value={r.category}
                onChange={(c) => c && c !== r.category && updateRule.mutate({ id: r.id, category: c }, { onError })}
                searchable
                allowDeselect={false}
                disabled={!canWrite}
                w={190}
              />
              {canWrite && (
                <ActionIcon
                  variant="subtle"
                  color="red"
                  size="lg"
                  aria-label={`Supprimer la règle de ${r.merchant}`}
                  onClick={() =>
                    modals.openConfirmModal({
                      title: `Supprimer la règle de ${r.merchant} ?`,
                      children: (
                        <Text size="sm">
                          {pro
                            ? 'Ses opérations reprennent le rattachement automatique, ou redeviennent sans correspondance. Celles rattachées à la main ne changent pas.'
                            : 'Ses opérations reprennent le classement automatique, ou redeviennent à classer. Celles classées à la main ne changent pas.'}
                        </Text>
                      ),
                      labels: { confirm: 'Supprimer', cancel: 'Annuler' },
                      confirmProps: { color: 'red' },
                      onConfirm: () => removeRule.mutate(r.id, { onError }),
                    })
                  }
                >
                  <IconTrash size={18} />
                </ActionIcon>
              )}
            </Group>
          </Group>
        ))}
      </Card>
    </Stack>
  )
}

// ---------------------------------------------------------------- Rapprochement (compte pro)

const STATUS: Record<RowState, { label: string; color: string }> = {
  OK: { label: 'Conforme', color: 'teal' },
  GAP: { label: 'Écart', color: 'orange' },
  MISSING: { label: 'Pas d’opération', color: 'red' },
  UNPLANNED: { label: 'Non prévu', color: 'orange' },
  INFO: { label: 'Sans prévu', color: 'gray' },
  REJECTED: { label: 'Ignoré', color: 'gray' },
  LATER: { label: 'À venir', color: 'gray' },
  ACTUAL: { label: 'Au réel', color: 'blue' },
}

/**
 * Chaque poste prévu du mois (trésorerie et charges) face aux opérations du compte pro qui lui
 * sont rattachées, et les opérations qui ne correspondent à rien.
 */
function Reconciliation({
  year,
  categories,
  initialMonth,
}: {
  year: number
  categories: string[]
  /** Mois à ouvrir (alerte de la barre du haut) ; absent : le mois en cours. */
  initialMonth?: number
}) {
  const [month, setMonth] = useState(initialMonth ?? startMonth(year))
  /** Poste dont les opérations sont dépliées. */
  const [open, setOpen] = useState<string | null>(null)
  const [retain, setRetain] = useState<ActualSource | null>(null)
  const canWrite = useCanWrite('operations')
  const charges = useProCharges(year)
  const plan = usePlanned(year)
  const ops = useBankYear(year, 'PRO')
  if (plan.isPending || ops.isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (ops.isError) return <Alert color="red">{ops.error.message}</Alert>
  const { transactions, lastDay } = ops.data
  const { rows, unmatched } = monthCheck(plan.planned ?? new Map(), transactions, month)
  // Mois que le dernier relevé ne couvre pas encore : rien n'y manque.
  const later = !lastDay || `${year}-${String(month).padStart(2, '0')}` > lastDay.slice(0, 7)
  const sign = (n: number) => money(Math.round(n * 100) / 100)
  return (
    <Stack>
      <MonthNav
        year={year}
        month={month}
        setMonth={(m) => {
          setMonth(m)
          setOpen(null)
        }}
      />
      {!plan.planned && (
        <Alert color="orange" p="xs">
          <Text size="sm">
            {plan.reason === 'SELF_EMPLOYED'
              ? `${year} est une année en entreprise individuelle : pas de trésorerie de l’EURL à comparer.`
              : 'Trésorerie pas calculable (charges ou taux de cotisations manquants) : seuls les réels s’affichent. '}
            {plan.reason !== 'SELF_EMPLOYED' && (
              <Anchor component={Link} to="/finances/parametres?onglet=entreprise" inherit>
                Paramètres
              </Anchor>
            )}
          </Text>
        </Alert>
      )}
      {later && (
        <Text size="sm" c="dimmed">
          {lastDay
            ? `Le dernier relevé importé s’arrête au ${frenchDay(lastDay)} : ce mois n’est pas encore vérifiable.`
            : 'Aucun relevé importé : importe un export CSV Swan pour vérifier les mois écoulés.'}
        </Text>
      )}
      {rows.length === 0 ? (
        <Text c="dimmed" size="sm">
          Rien de prévu ni d’opération ce mois-ci.
        </Text>
      ) : (
        <Card withBorder p={0}>
          <Table.ScrollContainer minWidth={520}>
            <Table verticalSpacing={6}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Poste</Table.Th>
                  <Table.Th ta="right">Prévu</Table.Th>
                  <Table.Th ta="right">Réel</Table.Th>
                  <Table.Th ta="right">Écart</Table.Th>
                  <Table.Th>État</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((r) => {
                  const ofTarget = charges.filter((c) => c.label === r.target)
                  const status = rowState(r, year, month, lastDay, charges)
                  const gap = r.planned === null ? null : r.actual - r.planned
                  const expanded = open === r.target && r.count > 0
                  // Écart sur une charge : le prélèvement réel peut remplacer le prévu du mois.
                  const retainable =
                    canWrite &&
                    (status === 'GAP' || status === 'UNPLANNED') &&
                    ofTarget.length === 1
                  return (
                    <Fragment key={r.target}>
                      <Table.Tr>
                        <Table.Td>
                          <Text size="sm">{r.target}</Text>
                          {r.count > 0 && (
                            <Anchor
                              component="button"
                              type="button"
                              size="xs"
                              onClick={() => setOpen(expanded ? null : r.target)}
                              aria-expanded={expanded}
                            >
                              {expanded ? 'Masquer' : 'Voir'} {r.count > 1 ? `les ${r.count} opérations` : 'l’opération'}
                            </Anchor>
                          )}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {r.planned === null ? '—' : sign(r.planned)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {sign(r.actual)}
                        </Table.Td>
                        <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                          {gap === null || Math.abs(gap) < 0.005 ? '—' : `${gap > 0 ? '+' : '−'} ${sign(Math.abs(gap))}`}
                        </Table.Td>
                        <Table.Td>
                          <Badge color={STATUS[status].color} variant="light" style={{ textTransform: 'none' }}>
                            {STATUS[status].label}
                          </Badge>
                          {retainable && (
                            <Anchor
                              component="button"
                              type="button"
                              size="xs"
                              display="block"
                              onClick={() =>
                                setRetain({ label: r.target, year, month, paid: r.actual, planned: r.planned ?? 0 })
                              }
                            >
                              Retenir le réel
                            </Anchor>
                          )}
                        </Table.Td>
                      </Table.Tr>
                      {expanded && (
                        <Table.Tr>
                          <Table.Td colSpan={5} py={0} bg="var(--mantine-color-default-hover)">
                            <TransactionList
                              transactions={r.transactions}
                              categories={categories}
                              firstDivider={false}
                              account="PRO"
                            />
                          </Table.Td>
                        </Table.Tr>
                      )}
                    </Fragment>
                  )
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Card>
      )}
      <Title order={4}>
        {NO_MATCH} ({unmatched.length})
      </Title>
      {unmatched.length === 0 ? (
        <Text c="dimmed" size="sm">
          Toutes les opérations du mois correspondent à un poste prévu.
        </Text>
      ) : (
        <Card withBorder py={0}>
          <TransactionList transactions={unmatched} categories={categories} firstDivider={false} account="PRO" />
        </Card>
      )}
      <RetainActualModal source={retain} onClose={() => setRetain(null)} />
    </Stack>
  )
}

// ---------------------------------------------------------------- Page

const ACCOUNT_KEY = 'operations-account'

/** Compte affiché, gardé dans le navigateur. */
function useAccount(initial?: Account): [Account, (a: Account) => void] {
  const [account, setAccount] = useState<Account>(() => {
    if (initial) localStorage.setItem(ACCOUNT_KEY, initial)
    return initial ?? (localStorage.getItem(ACCOUNT_KEY) === 'PRO' ? 'PRO' : 'PERSO')
  })
  return [
    account,
    (a) => {
      localStorage.setItem(ACCOUNT_KEY, a)
      setAccount(a)
    },
  ]
}

/**
 * Ouverture de la page sur le rapprochement d'un mois (alerte de la barre du haut), ou sur les
 * opérations ou les règles d'une catégorie du foyer (Paramètres).
 */
export type OperationsState =
  | { account: 'PRO'; month: number }
  | { account: 'PERSO'; view: 'category' | 'rules'; category: string }

export function OperationsPage() {
  const location = useLocation()
  const state = location.state as OperationsState | null
  // Une nouvelle demande d'ouverture repart de zéro, même déjà sur la page.
  return <Operations key={state ? location.key : 'page'} open={state} />
}

function Operations({ open }: { open: OperationsState | null }) {
  const [year] = useYear()
  const [account, setAccount] = useAccount(open?.account)
  const pro = account === 'PRO'
  const opened = open?.account === 'PERSO' ? open : null
  const [view, setView] = useState(opened ? opened.view : pro ? 'check' : 'month')
  const personal = useCategories(year)
  const targets = useProTargets(year)
  const categories = pro ? targets : personal
  const toClassify = useToClassify(year, account)
  const canWrite = useCanWrite('operations')
  const count = toClassify.data?.groups.reduce((s, g) => s + g.count, 0) ?? 0
  const pending = pro ? 'Sans correspondance' : 'À classer'
  const switchTo = (a: Account) => {
    setAccount(a)
    setView(a === 'PRO' ? 'check' : 'month')
  }
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Opérations du compte</Title>
        {canWrite && (
          <ImportButton key={account} account={account} onImported={(n) => n > 0 && setView('to-classify')} />
        )}
      </Group>
      <SegmentedControl
        value={account}
        onChange={(v) => switchTo(v as Account)}
        data={[
          { value: 'PERSO', label: 'Compte du foyer' },
          { value: 'PRO', label: 'Compte pro' },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />
      {pro && <HiwaySync onSynced={(n) => n > 0 && setView('to-classify')} />}
      <SegmentedControl
        value={view}
        onChange={setView}
        data={[
          ...(pro ? [{ value: 'check', label: 'Rapprochement' }] : []),
          { value: 'month', label: 'Mois' },
          ...(pro ? [] : [{ value: 'category', label: 'Par catégorie' }]),
          { value: 'to-classify', label: count ? `${pending} (${count})` : pending },
          ...(pro ? [] : [{ value: 'recurring', label: 'Récurrents' }]),
          { value: 'rules', label: 'Règles' },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />
      {view === 'check' && pro ? (
        <Reconciliation
          key={year}
          year={year}
          categories={categories}
          initialMonth={open?.account === 'PRO' ? open.month : undefined}
        />
      ) : view === 'month' ? (
        <MonthOperations key={`${account}-${year}`} year={year} categories={categories} account={account} />
      ) : view === 'to-classify' ? (
        <ToClassify year={year} categories={categories} account={account} />
      ) : view === 'category' && !pro ? (
        <CategoryOperations categories={categories} initial={opened?.category} />
      ) : view === 'recurring' && !pro ? (
        <RecurringPayments />
      ) : (
        <Rules key={account} categories={categories} account={account} initial={opened?.category} />
      )}
      {pro ? (
        <Notes>
          <Note term="Relevé">
            export CSV du compte pro, depuis l’espace Swan ; réimporter une période déjà importée n’ajoute que les
            nouvelles opérations.
          </Note>
          <Note term="Poste prévu">
            chaque opération correspond à une{' '}
            <Anchor component={Link} to="/finances/charges" inherit>
              charge
            </Anchor>{' '}
            ou à un poste de la{' '}
            <Anchor component={Link} to="/finances/tresorerie" inherit>
              Trésorerie
            </Anchor>{' '}
            (rémunération, PER pro, assurance vie, cotisations, IS). Rattacher un fournisseur avec « Mémoriser pour les
            prochaines » rapproche aussi ses opérations des mois suivants.
          </Note>
          <Note term={NO_MATCH}>
            opération que rien ne prévoyait : « Ajouter aux charges » la crée dans le tableau des charges et y rattache
            son fournisseur.
          </Note>
          <Note term={PRO_TARGETS.RECEIPTS}>
            factures prévues hors taxes, encaissées TTC : le prévu inclut la TVA à {VAT_RATE * 100} %.
          </Note>
          <Note term="Conforme">réel égal au prévu, au centime près.</Note>
          <Note term={`${PRO_TARGETS.VAT}, ${PRO_TARGETS.INTERNAL}`}>
            sans montant prévu : vérifiés au réel seulement (capital, apports, virements entre comptes).
          </Note>
          <Note term={PRO_TARGETS.REJECTED}>
            l’export Swan ne signale pas les virements refusés : rattacher une telle opération à « Refusé » la fait
            ignorer (entrées, sorties, rapprochement, alerte). Cela vaut pour cette opération seulement, sans règle.
          </Note>
        </Notes>
      ) : (
        <Notes>        <Note term="Relevé">
            fichier OFX du compte commun, exporté depuis l’espace de la banque ; réimporter une période déjà importée
            n’ajoute que les nouvelles opérations.
          </Note>
          <Note term="Achat par carte">daté du jour de l’achat, pas du jour où il passe sur le compte.</Note>
          <Note term="À classer">
            commerce inconnu ; en le classant, « Mémoriser pour les prochaines » crée une règle qui classe aussi ses
            opérations suivantes. Une opération classée à la main ne change plus, même si la règle change.
          </Note>
          <Note term={UNKNOWN}>
            « Je ne sais pas » sur un commerce à classer : ses opérations de l’année comptent comme une dépense, sans
            rester à classer ; « Rechercher » cherche son nom sur le web pour l’identifier.
          </Note>
          <Note term={OUTSIDE}>
            ce qui n’est pas une dépense : salaires et allocations, impôt prélevé à la source, virements entre comptes. Ils ne comptent pas dans le{' '}
            <Anchor component={Link} to="/finances/budget" inherit>
              Budget
            </Anchor>
            .
          </Note>
          <Note term="Épargne">
            versements vers les livrets, une assurance vie ou un PER perso : pas des dépenses. Ils remplacent les
            versements prévus dans les comptes du foyer, le Budget et la Trésorerie ; un retrait se classe pareil.
          </Note>
          <Note term="Remboursement">classé dans la catégorie de la dépense, il la réduit (mutuelle en Santé…).</Note>
        </Notes>
      )}
    </Stack>
  )
}
