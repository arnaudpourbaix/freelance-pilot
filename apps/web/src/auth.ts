import { useQuery } from '@tanstack/react-query'
import { api, isUnauthorized } from './api.ts'
import { queryClient } from './queries.ts'

/** Utilisateur connecté (compte Google). */
export type Me = {
  id: number
  email: string
  name: string | null
  picture: string | null
  /** Délai de relance : jours sans contact avant qu'une piste soit « à relancer ». */
  staleDays: number
  /** Jours sans réponse, malgré des relances, avant de proposer la clôture. */
  silenceDays: number
  /** Adresse de départ des itinéraires (null : non renseignée). */
  homeAddress: string | null
  /** Nom court de l'adresse de départ (« Domicile »), affiché à sa place. */
  homeLabel: string | null
  /** Temps de trajet maximum des repérages, en minutes (null : aucun tri). */
  maxTransitMinutes: number | null
  /** Écarte d'office les repérages dont l'offre exclut le télétravail. */
  requireRemote: boolean
  /** Âge maximum d'un repérage à trier, en jours depuis sa réception (null : aucun tri). */
  maxCaptureAgeDays: number | null
  /** Technos qui écartent d'office un repérage quand elles sont sa seule exigence. */
  soloExcludedTechs: string[]
  /** Mots ou expressions qui écartent d'office un repérage. */
  excludedKeywords: string[]
  /** Exceptions aux mots exclus (« Chef de projet technique »). */
  keptKeywords: string[]
  /** Hors de la liste d'accès : ne voit que les pages des finances partagées avec lui. */
  guestOnly: boolean
  /** Pages des finances que d'autres partagent avec lui. */
  sharedWithMe: SharedWithMe[]
}

/** Pages des finances qui se partagent. */
export type Feature = 'summary' | 'caf' | 'treasury' | 'budget' | 'operations'
export type AccessLevel = 'READ' | 'WRITE'
/** Accès par page ; page absente : aucun accès. */
export type Access = Partial<Record<Feature, AccessLevel>>
export type SharedWithMe = { ownerId: number; ownerName: string; access: Access }

export const ME_KEY = ['me'] as const

/** Utilisateur connecté, ou null sans session (page de connexion). */
export const useMe = () =>
  useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me')
      } catch (error) {
        if (isUnauthorized(error)) return null
        throw error
      }
    },
    staleTime: Infinity,
    retry: false,
  })

/** Oublie tout ce qui a été chargé : les données d'un compte ne restent pas affichées. */
export function signedOut() {
  // La requête « me » reste (l'application l'observe) : elle passe à null, ce qui
  // affiche la page de connexion. Tout le reste est effacé.
  queryClient.setQueryData(ME_KEY, null)
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] })
  queryClient.getMutationCache().clear()
}

/** Déconnexion : la session est supprimée côté serveur. */
export async function logout() {
  try {
    await api.post('/auth/logout', {})
  } finally {
    signedOut()
  }
}
