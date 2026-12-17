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
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconChevronLeft, IconChevronRight, IconPlus, IconSearch, IconTrash, IconUpload } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Note, Notes } from '../../components/Notes.tsx'
import {
  MONTHS,
  useBankMonth,
  useBankMutations,
  useCategoryRules,
  useToClassify,
  type BankTransaction,
  type MerchantGroup,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { CashModal, ClassifyModal, TransactionList } from './bank.tsx'
import { OUTSIDE, TO_CLASSIFY, UNKNOWN, money, readStatement, searchUrl, useCategories } from './categories.ts'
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

function ImportButton({ onImported }: { onImported: (toClassify: number) => void }) {
  const { importStatement } = useBankMutations()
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
          r.toClassify ? `${r.toClassify} à classer.` : 'Tout est classé.',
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
    <FileButton onChange={(f) => void onFile(f)} accept=".ofx,.OFX,application/x-ofx">
      {(props) => (
        <Button {...props} leftSection={<IconUpload size={16} />} loading={reading}>
          Importer un relevé
        </Button>
      )}
    </FileButton>
  )
}

// ---------------------------------------------------------------- Mois

function MonthOperations({ year, categories }: { year: number; categories: string[] }) {
  const now = today()
  const [month, setMonth] = useState(Number(now.slice(0, 4)) === year ? Number(now.slice(5, 7)) : 12)
  const [chosen, setChosen] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [cash, setCash] = useState(false)
  const canWrite = useCanWrite('operations')
  const { data, isPending, isError, error } = useBankMonth(year, month)
  const txs = data?.transactions ?? []
  const nameOf = (t: BankTransaction) => t.category ?? TO_CLASSIFY
  const used = [...new Set(txs.map(nameOf))].sort((a, b) => a.localeCompare(b, 'fr'))
  const shown = txs.filter(
    (t) =>
      (chosen.length === 0 || chosen.includes(nameOf(t))) &&
      fold(`${t.merchant} ${t.label} ${t.memo}`).includes(fold(search)),
  )
  const spent = -txs.filter((t) => t.category !== OUTSIDE).reduce((s, t) => s + t.amount, 0)
  const outsideIn = txs.filter((t) => t.category === OUTSIDE && t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const outsideOut = -txs.filter((t) => t.category === OUTSIDE && t.amount < 0).reduce((s, t) => s + t.amount, 0)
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
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          <Card withBorder>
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
          </Card>
          <Group gap="xs" align="flex-end" wrap="wrap">
            <MultiSelect
              aria-label="Catégories"
              placeholder={chosen.length ? undefined : 'Toutes les catégories'}
              data={used}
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
            {canWrite && (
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
              <TransactionList transactions={shown} categories={categories} firstDivider={false} />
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
  onClassify,
  categories,
}: {
  group: MerchantGroup
  onClassify: () => void
  categories: string[]
}) {
  const [open, setOpen] = useState(false)
  const canWrite = useCanWrite('operations')
  const { classifyMerchant } = useBankMutations()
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
          <Anchor component="button" type="button" size="sm" onClick={() => setOpen(!open)}>
            {group.count} opération{group.count > 1 ? 's' : ''} · {group.total < 0 ? '−' : '+'}{' '}
            {money(Math.abs(group.total))}
          </Anchor>
        </div>
        {canWrite && (
          <Button size="xs" onClick={onClassify} style={{ flexShrink: 0 }}>
            Classer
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
          {canWrite && (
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
        <TransactionList transactions={group.transactions} categories={categories} />
      </Collapse>
    </Card>
  )
}

function ToClassify({ year, categories }: { year: number; categories: string[] }) {
  const { data, isPending, isError, error } = useToClassify(year)
  const [, setYear] = useYear()
  const [group, setGroup] = useState<MerchantGroup | null>(null)
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  const { groups, otherYears } = data
  // Reste à classer d'autres années : un lien pour y passer.
  const others = otherYears.length > 0 && (
    <Alert color="orange" p="xs">
      <Text size="sm">
        Aussi à classer :{' '}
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
          Tout est classé en {year}.
        </Text>
        {others}
      </Stack>
    )
  return (
    <Stack gap="xs">
      {others}
      <Text size="sm" c="dimmed">
        {groups.length} commerce{groups.length > 1 ? 's' : ''} inconnu{groups.length > 1 ? 's' : ''} en {year}, les plus
        fréquents d’abord. Classe un commerce d’un coup, ou ouvre ses opérations pour les classer une à une.
      </Text>
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="xs">
        {groups.map((g) => (
          <MerchantCard key={g.merchant} group={g} onClassify={() => setGroup(g)} categories={categories} />
        ))}
      </SimpleGrid>
      <ClassifyModal target={group ? { group } : null} onClose={() => setGroup(null)} categories={categories} />
    </Stack>
  )
}

// ---------------------------------------------------------------- Règles

function Rules({ categories }: { categories: string[] }) {
  const { data, isPending, isError, error } = useCategoryRules()
  const { updateRule, removeRule } = useBankMutations()
  const canWrite = useCanWrite('operations')
  const [search, setSearch] = useState('')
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
        Aucune règle : elles se créent en classant une opération avec « Mémoriser pour les prochaines ».
      </Text>
    )
  const shown = data.filter((r) => fold(`${r.merchant} ${r.category}`).includes(fold(search)))
  return (
    <Stack gap="xs">
      <TextInput
        aria-label="Rechercher une règle"
        placeholder="Rechercher un commerce ou une catégorie"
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
              <Text size="xs" c="dimmed">
                {r.count} opération{r.count > 1 ? 's' : ''} classée{r.count > 1 ? 's' : ''} par la règle
              </Text>
            </div>
            <Group gap="xs" wrap="nowrap">
              <Select
                aria-label={`Catégorie de ${r.merchant}`}
                data={[...new Set([...categories, r.category])]}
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
                          Ses opérations reprennent le classement automatique, ou redeviennent à classer. Celles
                          classées à la main ne changent pas.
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

// ---------------------------------------------------------------- Page

export function OperationsPage() {
  const [year] = useYear()
  const [view, setView] = useState('month')
  const categories = useCategories(year)
  const toClassify = useToClassify(year)
  const canWrite = useCanWrite('operations')
  const count = toClassify.data?.groups.reduce((s, g) => s + g.count, 0) ?? 0
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Opérations du compte</Title>
        {canWrite && <ImportButton onImported={(n) => n > 0 && setView('to-classify')} />}
      </Group>
      <SegmentedControl
        value={view}
        onChange={setView}
        data={[
          { value: 'month', label: 'Mois' },
          { value: 'to-classify', label: count ? `À classer (${count})` : 'À classer' },
          { value: 'rules', label: 'Règles' },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />
      {view === 'month' ? (
        <MonthOperations key={year} year={year} categories={categories} />
      ) : view === 'to-classify' ? (
        <ToClassify year={year} categories={categories} />
      ) : (
        <Rules categories={categories} />
      )}
      <Notes>
        <Note term="Relevé">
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
          ce qui n’est pas une dépense : salaires et allocations, impôt prélevé à la source, épargne, virements entre
          comptes. Ils ne comptent pas dans le{' '}
          <Anchor component={Link} to="/finances/budget" inherit>
            Budget
          </Anchor>
          .
        </Note>
        <Note term="Remboursement">classé dans la catégorie de la dépense, il la réduit (mutuelle en Santé…).</Note>
      </Notes>
    </Stack>
  )
}
