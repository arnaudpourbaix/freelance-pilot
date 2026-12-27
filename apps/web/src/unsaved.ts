import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

/**
 * Saisies non enregistrées des cartes ouvertes (tableau des charges, budget, réglages…) : en
 * quitter la page, ou l'onglet, demande d'abord confirmation (UnsavedChangesPrompt).
 */
type Entry = {
  /** Enregistre la carte ; null : saisie pas enregistrable en l'état (champ invalide). */
  save: (() => Promise<unknown>) | null
}

const entries = new Map<symbol, Entry>()
const listeners = new Set<() => void>()
let version = 0

const emit = () => {
  version++
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Action en attente de confirmation (changement d'année…), hors navigation entre pages. */
let pending: (() => void) | null = null

/**
 * Fait une action qui perdrait les saisies (changer d'année) : tout de suite s'il n'y en a
 * pas, sinon après confirmation (enregistrer ou abandonner) dans UnsavedChangesPrompt.
 */
export function requestLeave(action: () => void) {
  if (entries.size === 0) return action()
  pending = action
  emit()
}

/** Action en attente de confirmation, s'il y en a une. */
export const pendingLeave = () => pending

/** Renonce à l'action en attente (rester). */
export function cancelLeave() {
  pending = null
  emit()
}

/**
 * Oublie les saisies en attente (enregistrées ou abandonnées), puis fait l'action en attente :
 * elle n'est plus bloquée par les cartes pas encore redessinées.
 */
export function proceedLeave() {
  const action = pending
  pending = null
  entries.clear()
  emit()
  action?.()
}

/** Des saisies ne sont pas enregistrées. */
export const hasUnsaved = () => entries.size > 0

/** Toutes les saisies en attente peuvent être enregistrées. */
export const canSaveAll = () => [...entries.values()].every((e) => e.save !== null)

/** Enregistre toutes les saisies en attente ; rejette si l'une échoue. */
export const saveAll = () => Promise.all([...entries.values()].map((e) => e.save?.()))

/** Suit les saisies en attente (nouveau rendu à chaque changement). */
export const useUnsavedVersion = () => useSyncExternalStore(subscribe, () => version)

/**
 * Signale les saisies non enregistrées d'une carte tant que dirty est vrai. save : enregistre
 * la carte (promesse rejetée en cas d'échec) ; null quand la saisie est invalide.
 */
export function useUnsavedChanges(dirty: boolean, save: (() => Promise<unknown>) | null) {
  const [id] = useState(() => Symbol('unsaved'))
  // Dernière version de l'enregistrement : elle lit les saisies du dernier rendu.
  const latest = useRef(save)
  useEffect(() => {
    latest.current = save
  })
  const savable = save !== null
  useEffect(() => {
    if (!dirty) return
    entries.set(id, { save: savable ? () => latest.current?.() ?? Promise.resolve() : null })
    emit()
    return () => {
      entries.delete(id)
      emit()
    }
  }, [id, dirty, savable])
}
