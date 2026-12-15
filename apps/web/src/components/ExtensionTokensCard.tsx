import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { IconCheck, IconCopy, IconKey, IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { useApiTokenMutations, useApiTokens, type ApiToken } from '../captures.ts'
import { formatDay, localDay } from '../format.ts'
import { Note, Notes } from './Notes.tsx'

const lastUse = (t: ApiToken) =>
  t.lastUsedAt ? `utilisé le ${formatDay(localDay(t.lastUsedAt))}` : 'jamais utilisé'

/** Jetons d'accès de l'extension navigateur qui envoie les posts repérés. */
export function ExtensionTokensCard() {
  const { data: tokens = [] } = useApiTokens()
  const { create, revoke } = useApiTokenMutations()
  const [label, setLabel] = useState('')
  const [created, setCreated] = useState<string | null>(null)

  const confirmRevoke = (t: ApiToken) =>
    modals.openConfirmModal({
      title: `Révoquer « ${t.label} » ?`,
      children: (
        <Text size="sm">L'extension qui l'utilise ne pourra plus envoyer de repérages.</Text>
      ),
      labels: { confirm: 'Révoquer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () => revoke.mutate(t.id),
    })

  return (
    <Card withBorder>
      <Title order={4}>Extension navigateur</Title>
      <Notes size="sm" mb="sm">
        <Note>Jetons d'accès de l'extension Chrome qui repère les missions dans ton fil LinkedIn.</Note>
        <Note term="Un jeton">ne sert qu'à envoyer des repérages : il ne donne pas accès à tes pistes.</Note>
      </Notes>

      {created && (
        <Alert
          color="green"
          title="Jeton créé"
          mb="sm"
          withCloseButton
          onClose={() => setCreated(null)}
        >
          <Text size="sm" mb={6}>
            Colle-le dans les options de l'extension. Il ne sera plus affiché.
          </Text>
          <Group gap="xs" wrap="nowrap">
            <Code style={{ overflowWrap: 'anywhere' }}>{created}</Code>
            <CopyButton value={created}>
              {({ copied, copy }) => (
                <Tooltip label={copied ? 'Copié' : 'Copier'}>
                  <ActionIcon variant="subtle" onClick={copy} aria-label="Copier le jeton">
                    {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  </ActionIcon>
                </Tooltip>
              )}
            </CopyButton>
          </Group>
        </Alert>
      )}

      <Stack gap={6} mb="sm">
        {tokens.map((t) => (
          <Group key={t.id} justify="space-between" wrap="nowrap">
            <div>
              <Text size="sm">
                {t.label} <Code>{t.prefix}…</Code>
              </Text>
              <Text size="xs" c="dimmed">
                Créé le {formatDay(localDay(t.createdAt))} · {lastUse(t)}
              </Text>
            </div>
            <Tooltip label="Révoquer">
              <ActionIcon
                variant="subtle"
                color="red"
                onClick={() => confirmRevoke(t)}
                aria-label={`Révoquer ${t.label}`}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        ))}
        {!tokens.length && (
          <Text size="sm" c="dimmed">
            Aucun jeton.
          </Text>
        )}
      </Stack>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate(label.trim(), {
            onSuccess: (t) => {
              setCreated(t.token)
              setLabel('')
            },
          })
        }}
      >
        <Group align="flex-end" gap="xs">
          <TextInput
            label="Nouveau jeton"
            placeholder="Navigateur, ex. Chrome perso"
            maxLength={100}
            style={{ flex: '1 1 220px' }}
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
          />
          <Button
            type="submit"
            leftSection={<IconKey size={16} />}
            disabled={!label.trim()}
            loading={create.isPending}
          >
            Créer
          </Button>
        </Group>
      </form>
    </Card>
  )
}
