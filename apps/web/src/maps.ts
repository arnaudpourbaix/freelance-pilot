import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import { ME_KEY, useMe, type Me } from './auth.ts'

/** Liens Google Maps (format « Maps URLs » : aucune clé d'API nécessaire). */
const MAPS = 'https://www.google.com/maps'

/** Recherche d'un lieu ou d'une adresse sur la carte. */
export const mapsSearchUrl = (place: string) =>
  `${MAPS}/search/?api=1&query=${encodeURIComponent(place)}`

/**
 * Itinéraire en transports en commun (train, métro, bus) vers un lieu. Sans adresse de
 * départ, Google Maps part de la position actuelle ou la demande.
 */
export function transitUrl(destination: string, origin: string | null) {
  const params = new URLSearchParams({ api: '1', destination, travelmode: 'transit' })
  if (origin) params.set('origin', origin)
  return `${MAPS}/dir/?${params.toString()}`
}

/** « 45 min », « 1 h 05 ». */
export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`
}

/** Couleur d'un trajet : vert jusqu'à 15 min, jaune jusqu'à 30, rouge au-delà. */
export function transitColor(minutes: number) {
  return minutes <= 15 ? 'green.8' : minutes <= 30 ? 'yellow.5' : 'red.8'
}

/** Adresse de départ des itinéraires (paramètres), ou null. */
export const useHomeAddress = () => useMe().data?.homeAddress ?? null

/** Nom affiché de l'adresse de départ : son nom court, sinon l'adresse ; null sans adresse. */
export function useHomeName() {
  const me = useMe().data
  return me?.homeAddress ? (me.homeLabel ?? me.homeAddress) : null
}

/** Infobulle d'un temps de trajet calculé depuis l'adresse de départ. */
export function useTransitHint(to: string | null = null) {
  const name = useHomeName()
  const from = `depuis ${name ?? "l'adresse de départ"}`
  return `En transports en commun ${from}${to ? ` jusqu'à ${to}` : ''}, un matin de semaine`
}

export type Itinerary = Partial<
  Pick<
    Me,
    | 'homeAddress'
    | 'homeLabel'
    | 'maxTransitMinutes'
    | 'requireRemote'
    | 'maxCaptureAgeDays'
    | 'soloExcludedTechs'
    | 'excludedKeywords'
    | 'keptKeywords'
  >
>

/**
 * Modifie l'adresse de départ, le temps de trajet maximum (null : effacés) , l'exigence
 * de télétravail, les mots exclus ou leurs exceptions ; un champ absent reste inchangé. L'API trie
 * alors de nouveau les repérages : leur liste est rechargée.
 */
export function useUpdateItinerary() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (itinerary: Itinerary) => api.patch<void>('/settings/preferences', itinerary),
    onSuccess: (_, itinerary) => {
      qc.setQueryData<Me | null>(ME_KEY, (me) => me && { ...me, ...itinerary })
      return qc.invalidateQueries({ queryKey: ['captures'] })
    },
  })
}
