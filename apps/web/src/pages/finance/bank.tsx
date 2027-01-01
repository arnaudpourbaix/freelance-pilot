import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Card,
  Center,
  Loader,
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import {
  useBankMutations,
  useRuleTransactions,
  type RuleRef,
  type Account,
  type BankTransaction,
  type ClassifiedBy,
  type MerchantGroup,
} from '../../finance.ts'
import { today } from '../../format.ts'
import { useCanWrite } from '../../sharing.ts'
import { isExpense, money } from './categories.ts'
import { PRO_TARGETS, chargeSource, sortTargets, unclassified, type ChargeSource } from './pro.ts'
import { AddChargeModal } from './proCharge.tsx'
import { CategoryPicker } from './CategoryPicker.tsx'

/** Montant d'opération : « − 52,30 € » pour une dépense, « + 12,50 € » pour une rentrée. */
const signed = (n: number) => `${n < 0 ? '−' : '+'} ${money(Math.abs(n))}`

const BY: Record<ClassifiedBy, string> = {
  RULE: 'règle du commerce',
  CONDITION: 'règle selon le montant ou le jour',
  DEFAULT: 'classement automatique',
  MANUAL: 'classée à la main',
}

export function CategoryBadge({ category, account = 'PERSO' }: { category: string | null; account?: Account }) {
  if (category === null)
    return (
      <Badge color="orange" variant="light" style={{ flexShrink: 0 }}>
        {unclassified(account)}
      </Badge>
    )
  return (
    <Badge
      color="gray"
      variant={!isExpense(category) || category === PRO_TARGETS.INTERNAL || category === PRO_TARGETS.REJECTED ? 'outline' : 'light'}
      style={{ flexShrink: 0, textTransform: 'none', maxWidth: 160 }}
    >
      {category}
    </Badge>
  )
}

/** Une opération : commerce, détail, montant et catégorie ; un clic pour la classer. */
function TransactionRow({
  t,
  onOpen,
  divider,
  account,
}: {
  t: BankTransaction
  onOpen?: () => void
  divider: boolean
  account: Account
}) {
  return (
    <UnstyledButton
      onClick={onOpen}
      disabled={!onOpen}
      component={onOpen ? 'button' : 'div'}
      py={8}
      style={{
        display: 'block',
        width: '100%',
        borderTop: divider ? '1px solid var(--mantine-color-default-border)' : undefined,
      }}
      aria-label={`${t.merchant}, ${signed(t.amount)}, ${t.category ?? unclassified(account)}`}
    >
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
            {t.cash ? t.label : t.merchant}
          </Text>
          <Text size="xs" c="dimmed" lineClamp={1} style={{ overflowWrap: 'anywhere' }}>
            {t.date.slice(8)}/{t.date.slice(5, 7)} · {t.cash ? 'espèces' : t.memo || t.label}
          </Text>
        </div>
        <Stack gap={4} align="flex-end" style={{ flexShrink: 0 }}>
          <Text size="sm" fw={500} c={t.amount > 0 ? 'teal' : undefined} style={{ whiteSpace: 'nowrap' }}>
            {signed(t.amount)}
          </Text>
          <Group gap={4} wrap="nowrap">
            {t.classifiedBy === 'DEFAULT' && (
              <Tooltip
                label={
                  account === 'PRO'
                    ? 'Rattachement automatique, sans règle mémorisée'
                    : 'Classement automatique par mot-clé, sans règle mémorisée (voir l’onglet Règles)'
                }
                multiline
                w={240}
              >
                <Text span size="xs" c="dimmed" fs="italic">
                  auto
                </Text>
              </Tooltip>
            )}
            <CategoryBadge category={t.category} account={account} />
          </Group>
        </Stack>
      </Group>
    </UnstyledButton>
  )
}

/** Liste d'opérations, chacune ouvrant sa fenêtre de classement. */
export function TransactionList({
  transactions,
  categories,
  firstDivider = true,
  account = 'PERSO',
}: {
  transactions: BankTransaction[]
  categories: string[]
  /** Trait au-dessus de la première : non quand la liste ouvre une carte. */
  firstDivider?: boolean
  account?: Account
}) {
  const [open, setOpen] = useState<BankTransaction | null>(null)
  // Partage en lecture seule : les opérations se consultent sans se classer.
  const canWrite = useCanWrite('operations')
  return (
    <div>
      {transactions.map((t, i) => (
        <TransactionRow
          key={t.id}
          t={t}
          onOpen={canWrite ? () => setOpen(t) : undefined}
          divider={firstDivider || i > 0}
          account={account}
        />
      ))}
      <ClassifyModal
        target={open ? { tx: open } : null}
        onClose={() => setOpen(null)}
        categories={categories}
        account={account}
      />
    </div>
  )
}

/** Opération seule, ou toutes les opérations à classer d'un commerce. */
type Target = { tx: BankTransaction; group?: never } | { group: MerchantGroup; tx?: never }

/**
 * Classer une opération ou un commerce. « Mémoriser pour les prochaines » (coché par défaut)
 * crée la règle du commerce ; décoché, seule l'opération (ou ce lot) change, et aucune règle ne
 * la reclassera ensuite.
 */
export function ClassifyModal({
  target,
  onClose,
  categories,
  account = 'PERSO',
}: {
  target: Target | null
  onClose: () => void
  categories: string[]
  account?: Account
}) {
  const [charge, setCharge] = useState<ChargeSource | null>(null)
  return (
    <>
      <Modal
        opened={target !== null && charge === null}
        onClose={onClose}
        title={account === 'PRO' ? 'Rattacher à un poste prévu' : 'Classer'}
      >
        {/* Remonté à chaque ouverture : les champs repartent de l'opération choisie. */}
        {target && (
          <ClassifyForm
            key={target.tx?.id ?? target.group?.merchant}
            target={target}
            onClose={onClose}
            categories={categories}
            account={account}
            onAddCharge={setCharge}
          />
        )}
      </Modal>
      <AddChargeModal
        source={charge}
        onClose={() => {
          setCharge(null)
          onClose()
        }}
      />
    </>
  )
}

function ClassifyForm({
  target,
  onClose,
  categories,
  account,
  onAddCharge,
}: {
  target: Target
  onClose: () => void
  categories: string[]
  account: Account
  onAddCharge: (source: ChargeSource) => void
}) {
  const { classify, classifyMerchant, remove } = useBankMutations(account)
  const pro = account === 'PRO'
  const tx = target.tx
  const merchant = tx ? tx.merchant : target.group.merchant
  const [category, setCategory] = useState(tx?.category ?? '')
  const [remember, setRemember] = useState(!tx?.cash)
  // Un refus vaut pour une opération seulement : jamais de règle.
  const rejecting = pro && category === PRO_TARGETS.REJECTED
  const memorize = remember && !rejecting
  const valid = category.trim() !== ''
  const pending = classify.isPending || classifyMerchant.isPending
  const onError = (err: Error) => notifications.show({ color: 'red', message: err.message })
  const done = (r: { updated: number }) => {
    if (r.updated > 1) notifications.show({ message: `${r.updated} opérations classées en ${category.trim()}` })
    onClose()
  }
  const submit = () => {
    if (!valid) return
    const c = category.trim()
    if (tx) classify.mutate({ id: tx.id, category: c, remember: memorize }, { onSuccess: done, onError })
    // Sans mémoriser : seulement les opérations affichées, celles de l'année du groupe.
    else {
      const year = Number(target.group.transactions[0]?.date.slice(0, 4)) || undefined
      classifyMerchant.mutate({ merchant, category: c, remember, year }, { onSuccess: done, onError })
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Stack>
        <div>
          <Text fw={500} style={{ overflowWrap: 'anywhere' }}>
            {tx?.cash ? tx.label : merchant}
          </Text>
          {tx ? (
            <>
              <Text size="sm">
                {tx.date.split('-').reverse().join('/')} · {signed(tx.amount)}
              </Text>
              {!tx.cash && (
                <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                  {tx.memo || tx.label}
                </Text>
              )}
              {tx.classifiedBy && (
                <Text size="xs" c="dimmed">
                  {tx.category} : {BY[tx.classifiedBy]}
                </Text>
              )}
            </>
          ) : (
            <Text size="sm">
              {target.group.count} opération{target.group.count > 1 ? 's' : ''}{' '}
              {pro ? 'sans correspondance' : 'à classer'} · {signed(target.group.total)}
            </Text>
          )}
        </div>
        {pro ? (
          // Compte pro : un poste prévu existant, ou une nouvelle charge.
          <Stack gap={6}>
            <Select
              label="Poste prévu"
              // Refusé : pour une opération seule, pas pour tout un fournisseur.
              data={sortTargets([...categories, ...(category ? [category] : [])]).filter(
                (c) => tx || c !== PRO_TARGETS.REJECTED,
              )}
              value={category || null}
              onChange={(v) => setCategory(v ?? '')}
              searchable
              data-autofocus
              required
            />
            <Button
              variant="subtle"
              size="compact-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => onAddCharge(chargeSource(target))}
            >
              Pas prévu : ajouter aux charges
            </Button>
          </Stack>
        ) : (
          <CategoryPicker
            label="Catégorie"
            categories={categories}
            value={category}
            onChange={setCategory}
            maxLength={40}
            data-autofocus
            required
          />
        )}
        {rejecting && (
          <Text size="xs" c="dimmed">
            Opération refusée par la banque (l’export ne le signale pas) : ignorée des entrées, sorties et du
            rapprochement. Seulement cette opération, sans règle.
          </Text>
        )}
        {!tx?.cash && !rejecting && (
          <Checkbox
            checked={remember}
            onChange={(e) => setRemember(e.currentTarget.checked)}
            label="Mémoriser pour les prochaines"
            description={
              remember
                ? pro
                  ? 'Toutes les opérations de ce fournisseur, passées et à venir, iront à ce poste, sauf celles rattachées à la main.'
                  : `Toutes les opérations de ce commerce, passées et à venir, iront dans cette catégorie, sauf celles classées à la main.`
                : tx
                  ? 'Seulement cette opération : aucune règle ne la changera.'
                  : 'Seulement les opérations à classer de ce commerce, sans règle pour les suivantes.'
            }
          />
        )}
        <Group justify="space-between">
          <Group gap="xs">
            {tx?.cash && (
              <ActionIcon
                variant="subtle"
                color="red"
                size="lg"
                aria-label="Supprimer la dépense en espèces"
                onClick={() =>
                  modals.openConfirmModal({
                    title: 'Supprimer cette dépense en espèces ?',
                    labels: { confirm: 'Supprimer', cancel: 'Annuler' },
                    confirmProps: { color: 'red' },
                    onConfirm: () => remove.mutate(tx.id, { onSuccess: onClose, onError }),
                  })
                }
              >
                <IconTrash size={18} />
              </ActionIcon>
            )}
            {tx && tx.category !== null && !tx.cash && (
              <Button
                variant="subtle"
                color="gray"
                loading={classify.isPending}
                onClick={() =>
                  classify.mutate({ id: tx.id, category: null, remember: false }, { onSuccess: onClose, onError })
                }
              >
                {pro ? 'Retirer le rattachement' : 'Remettre à classer'}
              </Button>
            )}
          </Group>
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={!valid} loading={pending}>
              {pro ? 'Rattacher' : 'Classer'}
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  )
}

/** Dépense en espèces : la seule opération saisie à la main. */
export function CashModal({
  opened,
  onClose,
  categories,
  defaultDate,
}: {
  opened: boolean
  onClose: () => void
  categories: string[]
  defaultDate?: string
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Dépense en espèces">
      {opened && <CashForm onClose={onClose} categories={categories} defaultDate={defaultDate ?? today()} />}
    </Modal>
  )
}

function CashForm({
  onClose,
  categories,
  defaultDate,
}: {
  onClose: () => void
  categories: string[]
  defaultDate: string
}) {
  const { addCash } = useBankMutations()
  const [date, setDate] = useState(defaultDate)
  const [label, setLabel] = useState('')
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState<string | number>('')
  const value = typeof amount === 'number' ? amount : Number(String(amount).replace(',', '.'))
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && label.trim() !== '' && category.trim() !== '' && value > 0
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        addCash.mutate(
          { date, label: label.trim(), category: category.trim(), amount: Math.round(value * 100) / 100 },
          {
            onSuccess: onClose,
            onError: (err) => notifications.show({ color: 'red', message: err.message }),
          },
        )
      }}
    >
      <Stack>
        <TextInput label="Date" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} required />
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
          categories={categories.filter(isExpense)}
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
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!valid} loading={addCash.isPending}>
            Ajouter
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

/**
 * « 3 opérations classées par la règle » : cliquable, une fenêtre liste exactement ces
 * opérations, à reclasser au besoin.
 */
export function RuleCount({
  rule,
  count,
  title,
  categories,
  account = 'PERSO',
}: {
  rule: RuleRef
  count: number
  /** Titre de la fenêtre : la règle décrite. */
  title: string
  categories: string[]
  account?: Account
}) {
  const [open, setOpen] = useState(false)
  const pro = account === 'PRO'
  const label = `${count} opération${count > 1 ? 's' : ''} ${pro ? 'rattachée' : 'classée'}${count > 1 ? 's' : ''} par la règle`
  return (
    <>
      <Text size="xs" c="dimmed">
        {count ? (
          <Anchor component="button" type="button" inherit onClick={() => setOpen(true)}>
            {label}
          </Anchor>
        ) : (
          label
        )}
      </Text>
      <Modal opened={open} onClose={() => setOpen(false)} title={title} size="lg">
        {open && <RuleOperations rule={rule} categories={categories} account={account} />}
      </Modal>
    </>
  )
}

function RuleOperations({ rule, categories, account }: { rule: RuleRef; categories: string[]; account: Account }) {
  const { data, isPending, isError, error } = useRuleTransactions(rule)
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  if (!data.length)
    return (
      <Text size="sm" c="dimmed">
        Plus aucune opération classée par cette règle.
      </Text>
    )
  return (
    <Card withBorder py={0}>
      <TransactionList transactions={data} categories={categories} firstDivider={false} account={account} />
    </Card>
  )
}
