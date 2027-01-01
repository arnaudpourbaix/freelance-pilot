import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconArrowUp, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import {
  useBankMutations,
  useConditionRules,
  type ConditionRule,
  type ConditionRuleInput,
  type RuleDays,
} from '../../finance.ts'
import { useCanWrite } from '../../sharing.ts'
import { money } from './categories.ts'
import { RuleCount } from './bank.tsx'

const DAYS: { value: RuleDays; label: string }[] = [
  { value: 'WEEKDAY', label: 'En semaine (lundi à vendredi)' },
  { value: 'WEEKEND', label: 'Le week-end' },
]

/** « de 3 € à moins de 10 €, en semaine ». */
function describe({ minAmount, maxAmount, days }: ConditionRule) {
  const amount =
    minAmount !== null && maxAmount !== null
      ? `de ${money(minAmount)} à moins de ${money(maxAmount)}`
      : minAmount !== null
        ? `à partir de ${money(minAmount)}`
        : maxAmount !== null
          ? `moins de ${money(maxAmount)}`
          : null
  const day = days === 'WEEKDAY' ? 'en semaine' : days === 'WEEKEND' ? 'le week-end' : null
  return [amount, day].filter(Boolean).join(', ')
}

const onError = (err: Error) => notifications.show({ color: 'red', message: err.message })
const reclassified = ({ updated }: { updated: number }) =>
  notifications.show({
    message: updated
      ? `${updated} opération${updated > 1 ? 's' : ''} reclassée${updated > 1 ? 's' : ''}`
      : 'Aucune opération à reclasser',
  })

/** Règles du compte du foyer selon le montant ou le jour : elles passent devant celles des commerces. */
export function ConditionRules({ categories, only }: { categories: string[]; /** Seulement celles de cette catégorie. */ only?: string | null }) {
  const { data, isError, error } = useConditionRules()
  const { raiseCondition, removeCondition } = useBankMutations()
  const canWrite = useCanWrite('operations')
  const [editing, setEditing] = useState<ConditionRule | 'new' | null>(null)
  if (isError) return <Alert color="red">{error.message}</Alert>
  if (!data) return null
  const rows = only ? data.filter((r) => r.category === only) : data
  return (
    <Stack gap="xs">
      <Group justify="space-between" align="flex-start" gap="xs">
        <div style={{ flex: '1 1 260px' }}>
          <Title order={5}>Selon le montant ou le jour</Title>
          <Text size="sm" c="dimmed">
            Pour un commerce où les achats changent de catégorie : boulangerie à moins de 3 € en Courses, en semaine
            en Repas au travail. Ces règles passent devant celles des commerces ; la première remplie l’emporte.
          </Text>
        </div>
        {canWrite && (
          <Button size="xs" variant="light" leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')}>
            Nouvelle règle
          </Button>
        )}
      </Group>
      {rows.length > 0 && (
        <Card withBorder py={0}>
          {rows.map((r, i) => (
            <Group
              key={r.id}
              justify="space-between"
              gap="xs"
              py={8}
              style={{ borderTop: i ? '1px solid var(--mantine-color-default-border)' : undefined }}
            >
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                  <Text span inherit fw={500}>
                    {r.text}
                  </Text>{' '}
                  {describe(r)}
                </Text>
                <RuleCount
                  rule={{ kind: 'conditions', id: r.id }}
                  count={r.count}
                  title={`Règle ${r.text} ${describe(r)}`}
                  categories={categories}
                />
              </div>
              <Group gap={4} wrap="nowrap">
                <Badge variant="light" style={{ textTransform: 'none' }}>
                  {r.category}
                </Badge>
                {canWrite && (
                  <>
                    <ActionIcon
                      variant="subtle"
                      size="lg"
                      disabled={data.indexOf(r) === 0 || raiseCondition.isPending}
                      aria-label={`Faire passer la règle ${r.text} ${describe(r)} avant la précédente`}
                      onClick={() => raiseCondition.mutate(r.id, { onSuccess: reclassified, onError })}
                    >
                      <IconArrowUp size={18} />
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      size="lg"
                      aria-label={`Modifier la règle ${r.text} ${describe(r)}`}
                      onClick={() => setEditing(r)}
                    >
                      <IconPencil size={18} />
                    </ActionIcon>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      size="lg"
                      aria-label={`Supprimer la règle ${r.text} ${describe(r)}`}
                      onClick={() =>
                        modals.openConfirmModal({
                          title: 'Supprimer cette règle ?',
                          children: (
                            <Text size="sm">
                              Ses opérations reprennent la règle de leur commerce, sinon le classement automatique, ou
                              redeviennent à classer. Celles classées à la main ne changent pas.
                            </Text>
                          ),
                          labels: { confirm: 'Supprimer', cancel: 'Annuler' },
                          confirmProps: { color: 'red' },
                          onConfirm: () => removeCondition.mutate(r.id, { onSuccess: reclassified, onError }),
                        })
                      }
                    >
                      <IconTrash size={18} />
                    </ActionIcon>
                  </>
                )}
              </Group>
            </Group>
          ))}
        </Card>
      )}
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nouvelle règle' : 'Modifier la règle'}
      >
        {editing && (
          <ConditionForm
            rule={editing === 'new' ? null : editing}
            categories={categories}
            onClose={() => setEditing(null)}
          />
        )}
      </Modal>
    </Stack>
  )
}

function ConditionForm({
  rule,
  categories,
  onClose,
}: {
  rule: ConditionRule | null
  categories: string[]
  onClose: () => void
}) {
  const { saveCondition } = useBankMutations()
  const [text, setText] = useState(rule?.text ?? '')
  const [min, setMin] = useState<number | string>(rule?.minAmount ?? '')
  const [max, setMax] = useState<number | string>(rule?.maxAmount ?? '')
  const [days, setDays] = useState<RuleDays | null>(rule?.days ?? null)
  const [category, setCategory] = useState<string | null>(rule?.category ?? null)
  const amount = (v: number | string) => (v === '' ? null : Number(v))
  const [minAmount, maxAmount] = [amount(min), amount(max)]
  const reversed = minAmount !== null && maxAmount !== null && minAmount >= maxAmount
  const conditional = minAmount !== null || maxAmount !== null || days !== null
  const input: ConditionRuleInput | null =
    text.trim() && category && conditional && !reversed ? { text: text.trim(), minAmount, maxAmount, days, category } : null
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!input) return
        saveCondition.mutate(
          { id: rule?.id, ...input },
          {
            onSuccess: (r) => {
              reclassified(r)
              onClose()
            },
            onError,
          },
        )
      }}
    >
      <Stack>
        <TextInput
          label="Commerce"
          description="Un mot de son nom, ou le début : « boulang » vaut pour toutes les boulangeries"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          maxLength={60}
          required
          data-autofocus
        />
        <Group grow align="flex-start">
          <NumberInput
            label="À partir de"
            value={min}
            onChange={setMin}
            min={0.01}
            max={1_000_000}
            decimalScale={2}
            decimalSeparator=","
            suffix=" €"
            hideControls
          />
          <NumberInput
            label="Moins de"
            value={max}
            onChange={setMax}
            min={0.01}
            max={1_000_000}
            decimalScale={2}
            decimalSeparator=","
            suffix=" €"
            hideControls
            error={reversed && 'Doit dépasser le minimum'}
          />
        </Group>
        <Select
          label="Jours"
          placeholder="Tous les jours"
          data={DAYS}
          value={days}
          onChange={(d) => setDays(d as RuleDays | null)}
          clearable
        />
        <Select
          label="Catégorie"
          data={[...new Set([...categories, ...(rule ? [rule.category] : [])])]}
          value={category}
          onChange={setCategory}
          searchable
          required
        />
        {!conditional && (
          <Text size="xs" c="dimmed">
            Indique au moins un montant ou des jours.
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!input} loading={saveCondition.isPending}>
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
