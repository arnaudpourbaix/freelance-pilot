import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'

/** Infos extraites d'un post (par des règles, complétées par Claude au besoin). */
export type Extraction = {
  title: string | null
  contractType: string | null
  location: string | null
  tjmMin: number | null
  tjmMax: number | null
  /** Salaire annuel brut (CDI, CDD). */
  salaryMin?: number | null
  salaryMax?: number | null
  remoteDays: number | null
  remote: string | null
  duration: string | null
  start: string | null
  techs: string[]
  /** Société qui publie l'offre : intermédiaire de la piste. */
  intermediary: string | null
  client: string | null
  contactName: string | null
  contactTitle: string | null
  contactEmail: string | null
  contactPhone: string | null
  contactLinkedin: string | null
  /** Candidats déjà sur l'offre (« 68 candidats »), lu sur la page LinkedIn. */
  applicants?: string | null
}

/** Post repéré par l'extension navigateur (mission publiée dans le fil LinkedIn…). */
export type Capture = {
  id: number
  source: string
  externalId: string
  url: string
  author: string | null
  authorTitle: string | null
  authorUrl: string | null
  text: string
  keywords: string[]
  /** Ajouté avec le bouton de l'extension, pas seulement repéré au défilement. */
  starred: boolean
  firstSeenAt: string
  lastSeenAt: string
  dismissedAt: string | null
  extraction: Extraction | null
  /** « rules » ou « ai » (complétée par Claude). */
  extractedBy: string | null
  /** Pourquoi la piste n'a pas pu être créée automatiquement. */
  promoteError: string | null
  /** Raison d'un écart automatique (trajet, pas de télétravail) ; null si écarté à la main. */
  dismissReason: string | null
  /** Trajet en transports en commun depuis l'adresse de départ, en minutes. */
  transitMinutes: number | null
  /** Lecture de la page de l'offre LinkedIn : « pending » (en file), « done », « failed ». */
  pageStatus: 'pending' | 'done' | 'failed' | null
  opportunity: { id: number; title: string | null } | null
  /** Technos citées seulement comme optionnelles ou en exemple (« Python is a plus »). */
  optionalTechs?: string[]
  /** Autres repérages à trier et pistes chez le même client (s'il est connu). */
  sameClient?: {
    captures: { id: number; title: string | null }[]
    opportunities: {
      id: number
      title: string | null
      stage: string
      color: string
    }[]
  }
}

export type CaptureStatus = 'inbox' | 'pending' | 'starred' | 'dismissed' | 'linked'

export type CaptureUpdate = {
  dismissed?: boolean
  starred?: boolean
  opportunityId?: number | null
}

const CAPTURES_KEY = ['captures']

export const useCaptures = (status: CaptureStatus) =>
  useQuery({
    queryKey: [...CAPTURES_KEY, status],
    queryFn: () => api.get<Capture[]>(`/captures?status=${status}`),
    // Pages d'offres en cours de lecture (une par minute) : les offres lues quittent « En
    // attente » pour « À trier », les deux listes se mettent à jour seules.
    refetchInterval: (query) =>
      query.state.data?.some((c) => c.pageStatus === 'pending')
        ? 30_000
        : status === 'inbox'
          ? 60_000
          : false,
  })

/** Repérages à traiter (pastille du menu). */
export const useCaptureCounts = (enabled = true) =>
  useQuery({
    queryKey: [...CAPTURES_KEY, 'counts'],
    enabled,
    queryFn: () =>
      api.get<{
        inbox: number
        /** Offres dont la page est en cours de lecture. */
        pending: number
        starred: number
        ai: boolean
        transit: boolean
      }>('/captures/counts'),
    // Les posts arrivent de l'extension, pas de cet onglet : on regarde régulièrement.
    refetchInterval: 60_000,
  })

export function useCaptureMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: CAPTURES_KEY })
  return {
    update: useMutation({
      mutationFn: ({ id, ...input }: CaptureUpdate & { id: number }) =>
        api.patch<void>(`/captures/${id}`, input),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api.delete(`/captures/${id}`),
      onSuccess: refresh,
    }),
    /** Supprime tous les repérages écartés. */
    removeDismissed: useMutation({
      mutationFn: () => api.delete<{ deleted: number }>('/captures/dismissed'),
      onSuccess: refresh,
    }),
    /** Refait l'extraction, complétée par Claude. */
    extract: useMutation({
      mutationFn: (id: number) => api.post<Capture>(`/captures/${id}/extract`, {}),
      onSuccess: refresh,
    }),
    /** Crée la piste du repérage (intermédiaire, contact et infos extraites). */
    promote: useMutation({
      mutationFn: (id: number) =>
        api.post<{ opportunityId: number }>(`/captures/${id}/promote`, {}),
      onSettled: refresh,
      // Erreur gérée par la page : elle ouvre le formulaire prérempli.
      onError: () => undefined,
    }),
  }
}

/* ------------------------------------------------------------------ */
/* Jetons d'accès de l'extension                                       */
/* ------------------------------------------------------------------ */

export type ApiToken = {
  id: string
  /** Début du jeton, pour le reconnaître. */
  prefix: string
  label: string
  createdAt: string
  lastUsedAt: string | null
}

const TOKENS_KEY = ['settings', 'api-tokens']

export const useApiTokens = () =>
  useQuery({
    queryKey: TOKENS_KEY,
    queryFn: () => api.get<ApiToken[]>('/settings/api-tokens'),
  })

export function useApiTokenMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: TOKENS_KEY })
  return {
    /** Renvoie le jeton en clair : il n'est lisible qu'à ce moment. */
    create: useMutation({
      mutationFn: (label: string) =>
        api.post<ApiToken & { token: string }>('/settings/api-tokens', {
          label,
        }),
      onSuccess: refresh,
    }),
    revoke: useMutation({
      mutationFn: (id: string) => api.delete(`/settings/api-tokens/${id}`),
      onSuccess: refresh,
    }),
  }
}
