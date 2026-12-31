import { useLocalStorage } from '@mantine/hooks'
import { api } from './api.ts'
import { useMe, type Access, type Feature, type SharedWithMe } from './auth.ts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

/** Pages des finances qui se partagent, dans l'ordre du menu. */
export const FEATURES: { key: Feature; label: string; paths: string[]; readOnly?: boolean }[] = [
  {
    key: 'summary',
    label: 'Synthèses mensuelle et annuelle',
    paths: ['/finances', '/finances/annuelle'],
    readOnly: true,
  },
  { key: 'treasury', label: 'Trésorerie', paths: ['/finances/tresorerie'], readOnly: true },
  { key: 'budget', label: 'Budget', paths: ['/finances/budget'] },
  { key: 'operations', label: 'Opérations et factures', paths: ['/finances/operations', '/finances/factures'] },
  { key: 'caf', label: 'Plafond CAF', paths: ['/finances/caf'], readOnly: true },
]

const ACTING_KEY = 'finances-acting-as'

/**
 * Finances partagées consultées, ou null pour ses propres données. Une personne seulement
 * invitée consulte toujours un partage (le premier, ou celui choisi).
 */
export function useActing(): SharedWithMe | null {
  const { data: me } = useMe()
  const [chosen] = useLocalStorage<number | null>({
    key: ACTING_KEY,
    defaultValue: null,
    getInitialValueInEffect: false,
  })
  if (!me) return null
  const shares = me.sharedWithMe ?? []
  const share = shares.find((s) => s.ownerId === chosen) ?? null
  return me.guestOnly ? (share ?? shares[0] ?? null) : share
}

/** Passe aux finances partagées par ownerId, ou à ses propres données (null) ; recharge la page. */
export function switchActing(ownerId: number | null) {
  window.localStorage.setItem(ACTING_KEY, JSON.stringify(ownerId))
  window.location.assign(ownerId === null ? '/' : '/finances')
}

/** Peut-on modifier cette page ? Toujours sur ses propres données. */
export function useCanWrite(feature: Feature) {
  const acting = useActing()
  return !acting || acting.access[feature] === 'WRITE'
}

/** Pages ouvertes par un partage. */
export const allowedPaths = (access: Access) => FEATURES.filter((f) => access[f.key]).flatMap((f) => f.paths)

// ---------------------------------------------------------------- Partages faits

export type Share = { id: number; guestEmail: string; access: Access; createdAt: string }
const KEY = ['shares']

export const useShares = () => useQuery({ queryKey: KEY, queryFn: () => api.get<Share[]>('/shares') })

export function useShareMutations() {
  const qc = useQueryClient()
  const onSuccess = (data: Share[]) => qc.setQueryData(KEY, data)
  return {
    create: useMutation({
      mutationFn: (body: { guestEmail: string; access: Access }) => api.post<Share[]>('/shares', body),
      onSuccess,
    }),
    update: useMutation({
      mutationFn: ({ id, access }: { id: number; access: Access }) => api.put<Share[]>(`/shares/${id}`, { access }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api.delete<Share[]>(`/shares/${id}`),
      onSuccess,
    }),
  }
}
