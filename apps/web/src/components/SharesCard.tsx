import { ActionIcon, Button, Card, Group, Select, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import type { Access, AccessLevel } from '../auth.ts'
import { FEATURES, useShareMutations, useShares, type Share } from '../sharing.ts'
import { Note, Notes } from './Notes.tsx'

/** Accès proposés à un nouveau partage : tout en lecture, budget et opérations modifiables. */
const DEFAULT_ACCESS: Access = { summary: 'READ', treasury: 'READ', caf: 'READ', budget: 'WRITE', operations: 'WRITE' }

const NONE = 'NONE'
const LEVELS = [
  { value: NONE, label: 'Aucun accès' },
  { value: 'READ', label: 'Lecture' },
  { value: 'WRITE', label: 'Modification' },
]

const onError = (err: Error) => notifications.show({ color: 'red', message: err.message })

function ShareRow({ share }: { share: Share }) {
  const { update, remove } = useShareMutations()
  const setLevel = (key: string, value: string) => {
    const access: Access = { ...share.access }
    if (value === NONE) delete access[key as keyof Access]
    else access[key as keyof Access] = value as AccessLevel
    update.mutate({ id: share.id, access }, { onError })
  }
  return (
    <Stack gap="xs" pt="sm" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={500} style={{ overflowWrap: 'anywhere' }}>
          {share.guestEmail}
        </Text>
        <ActionIcon
          variant="subtle"
          color="red"
          size="lg"
          aria-label={`Retirer le partage avec ${share.guestEmail}`}
          onClick={() =>
            modals.openConfirmModal({
              title: `Retirer le partage avec ${share.guestEmail} ?`,
              children: (
                <Text size="sm">Cette personne n’aura plus accès à tes finances et sera déconnectée aussitôt.</Text>
              ),
              labels: { confirm: 'Retirer', cancel: 'Annuler' },
              confirmProps: { color: 'red' },
              onConfirm: () => remove.mutate(share.id, { onError }),
            })
          }
        >
          <IconTrash size={18} />
        </ActionIcon>
      </Group>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs" verticalSpacing="xs">
        {FEATURES.map((f) => (
          <Select
            key={f.key}
            label={f.label}
            size="sm"
            data={f.readOnly ? LEVELS.slice(0, 2) : LEVELS}
            value={share.access[f.key] ?? NONE}
            onChange={(v) => v && setLevel(f.key, v)}
            allowDeselect={false}
          />
        ))}
      </SimpleGrid>
    </Stack>
  )
}

/** Partage de pages des finances avec une autre personne (le conjoint). */
export function SharesCard() {
  const { data } = useShares()
  const { create } = useShareMutations()
  const [email, setEmail] = useState('')
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  return (
    <Card withBorder>
      <Title order={4}>Partage des finances</Title>
      <Text size="sm" c="dimmed" mb="sm">
        Une personne invitée se connecte avec son compte Google et ne voit que les pages des finances que tu lui ouvres,
        avec tes données.
      </Text>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          create.mutate(
            { guestEmail: email.trim(), access: DEFAULT_ACCESS },
            { onSuccess: () => setEmail(''), onError },
          )
        }}
      >
        <Group align="flex-end" gap="xs" wrap="nowrap">
          <TextInput
            label="Adresse Google"
            placeholder="prenom@gmail.com"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.currentTarget.value)}
            style={{ flex: 1, minWidth: 0 }}
          />
          <Button type="submit" disabled={!valid} loading={create.isPending}>
            Partager
          </Button>
        </Group>
      </form>
      <Stack gap="sm" mt="sm">
        {data?.map((s) => (
          <ShareRow key={s.id} share={s} />
        ))}
      </Stack>
      <Notes mt="sm">
        <Note term="Lecture">la page se consulte sans rien pouvoir modifier.</Note>
        <Note term="Modification">
          budget : prévoir les dépenses ; opérations : importer les relevés et classer les opérations.
        </Note>
        <Note term="Non partagé">
          recherche de missions, missions, CRA, charges, paramètres et optimisation (le revenu nécessaire pour vivre
          reste visible dans les pages partagées).
        </Note>
        <Note term="Changement">appliqué tout de suite ; retirer le partage déconnecte la personne invitée.</Note>
      </Notes>
    </Card>
  )
}
