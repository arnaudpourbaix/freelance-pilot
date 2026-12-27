import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useBlocker } from 'react-router'
import {
  cancelLeave,
  canSaveAll,
  hasUnsaved,
  pendingLeave,
  proceedLeave,
  saveAll,
  useUnsavedVersion,
} from '../unsaved.ts'

/**
 * Avant de quitter une page qui a des saisies non enregistrées, ou de changer d'année :
 * enregistrer, quitter sans enregistrer, ou rester. Fermer ou recharger l'onglet :
 * avertissement du navigateur.
 */
export function UnsavedChangesPrompt() {
  useUnsavedVersion()
  const dirty = hasUnsaved()
  const [saving, setSaving] = useState(false)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => hasUnsaved() && currentLocation.pathname !== nextLocation.pathname,
  )

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const action = pendingLeave() !== null
  const blocked = blocker.state === 'blocked' || action
  const stay = () => (action ? cancelLeave() : blocker.reset?.())
  const leave = () => (action ? proceedLeave() : blocker.proceed?.())
  const save = async () => {
    setSaving(true)
    try {
      await saveAll()
      leave()
    } catch {
      // L'erreur est déjà affichée (notification) : on reste sur la page pour corriger.
      stay()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal opened={blocked} onClose={stay} title="Modifications non enregistrées" closeOnClickOutside={!saving}>
      <Stack>
        <Text size="sm">
          {action ? 'Veux-tu enregistrer avant de changer d’année ?' : 'Veux-tu enregistrer avant de quitter la page ?'}
        </Text>
        {blocked && !canSaveAll() && (
          <Text size="sm" c="orange">
            Une saisie est incomplète (champ en rouge) : reste sur la page pour la corriger, ou quitte sans enregistrer.
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={stay} disabled={saving}>
            Rester
          </Button>
          <Button variant="light" color="red" onClick={leave} disabled={saving}>
            {action ? 'Changer sans enregistrer' : 'Quitter sans enregistrer'}
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={blocked && !canSaveAll()}>
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
