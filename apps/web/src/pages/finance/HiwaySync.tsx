import { Alert, Button, Group, List, Text } from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import { IconPlugConnected, IconRefresh } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { BankTransaction } from '../../finance.ts'
import { HIWAY_CONNECT, useHiway, useHiwayMutations } from '../../hiway.ts'
import { useActing } from '../../sharing.ts'
import { money } from './categories.ts'

const plural = (n: number, text: string) => `${n} ${text.replaceAll('(s)', n > 1 ? 's' : '')}`

/** Retour de la connexion Hiway (?hiway=…) : un message, puis l'adresse est nettoyée. */
function useConnectResult() {
  const [params, setParams] = useSearchParams()
  const result = params.get('hiway')
  useEffect(() => {
    if (!result) return
    notifications.show(
      result === 'connected'
        ? { id: 'hiway', color: 'teal', message: 'Hiway est connecté : tu peux synchroniser.' }
        : { id: 'hiway', color: 'red', message: 'La connexion à Hiway n’a pas abouti. Réessaie.' },
    )
    setParams(
      (p) => {
        p.delete('hiway')
        return p
      },
      { replace: true },
    )
  }, [result, setParams])
}

/**
 * Synchronisation du compte pro avec Hiway. Facultative : rien ne s'affiche si le serveur ne la
 * propose pas, ni sur les finances d'une autre personne.
 */
export function HiwaySync({ onSynced }: { onSynced: (toClassify: number) => void }) {
  useConnectResult()
  const own = !useActing()
  const { data: status } = useHiway(own)
  const { sync, disconnect } = useHiwayMutations()
  const [unknown, setUnknown] = useState<BankTransaction[]>([])
  if (!own || !status?.configured) return null

  if (!status.connected)
    return (
      <Group gap="xs">
        <Button
          component="a"
          href={HIWAY_CONNECT}
          size="compact-sm"
          variant="subtle"
          leftSection={<IconPlugConnected size={16} />}
        >
          Client Hiway ? Connecter le compte pro
        </Button>
      </Group>
    )

  const onError = (err: Error) => notifications.show({ color: 'red', message: err.message })
  const run = () =>
    sync.mutate(undefined, {
      onError,
      onSuccess: (r) => {
        setUnknown(r.unknown)
        notifications.show({
          title: plural(r.added, 'opération(s) ajoutée(s)'),
          message: [
            r.linked ? `${plural(r.linked, 'déjà importée(s), reconnue(s)')}.` : '',
            r.rejected ? `${plural(r.rejected, 'passée(s) en « Refusé »')}.` : '',
            r.invoices === null
              ? 'Les factures n’ont pas pu être lues.'
              : r.invoices
                ? `${plural(r.invoices, 'facture(s) à jour')}.`
                : '',
            r.toClassify ? `${r.toClassify} sans correspondance.` : 'Tout correspond à un poste prévu.',
          ]
            .filter(Boolean)
            .join(' '),
        })
        onSynced(r.toClassify)
      },
    })
  const confirmDisconnect = () =>
    modals.openConfirmModal({
      title: 'Déconnecter Hiway ?',
      children: <Text size="sm">Les opérations déjà importées restent. L’import CSV reste disponible.</Text>,
      labels: { confirm: 'Déconnecter', cancel: 'Annuler' },
      onConfirm: () => disconnect.mutate(undefined, { onError }),
    })

  return (
    <>
      <Group gap="sm">
        {status.expired ? (
          <Button component="a" href={HIWAY_CONNECT} color="orange" leftSection={<IconPlugConnected size={16} />}>
            Reconnecter Hiway
          </Button>
        ) : (
          <Button onClick={run} loading={sync.isPending} leftSection={<IconRefresh size={16} />}>
            Synchroniser avec Hiway
          </Button>
        )}
        <Text size="sm" c="dimmed">
          {status.expired
            ? 'L’accès a expiré.'
            : status.lastSyncAt
              ? `Dernière synchronisation le ${new Date(status.lastSyncAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`
              : 'Jamais synchronisé'}
        </Text>
        <Button size="compact-sm" variant="subtle" color="gray" onClick={confirmDisconnect} loading={disconnect.isPending}>
          Déconnecter
        </Button>
      </Group>
      {unknown.length > 0 && (
        <Alert
          color="orange"
          title={`${plural(unknown.length, 'opération(s)')} du CSV sans équivalent chez Hiway`}
          withCloseButton
          onClose={() => setUnknown([])}
        >
          <Text size="sm">Rien n’a été supprimé. Vérifie qu’elles ne font pas double emploi avec une opération ajoutée :</Text>
          <List size="sm">
            {unknown.map((t) => (
              <List.Item key={t.id}>
                {t.date.split('-').reverse().join('/')} · {t.memo || t.merchant} · {t.amount < 0 ? '−' : '+'}{' '}
                {money(Math.abs(t.amount))}
              </List.Item>
            ))}
          </List>
        </Alert>
      )}
    </>
  )
}
