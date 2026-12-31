import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { BankTransaction } from './finance.ts'

/** Connecteur facultatif Hiway : synchronise les opérations du compte pro. */
export type HiwayStatus = {
  /** Proposé par ce serveur (clé de chiffrement définie). */
  configured: boolean
  connected: boolean
  /** Hiway refuse l'accès : il faut se reconnecter. */
  expired: boolean
  lastSyncAt: string | null
}

export type HiwaySync = {
  added: number
  /** Déjà importées d'un relevé, reconnues. */
  linked: number
  /** Passées en « Refusé ». */
  rejected: number
  toClassify: number
  /** Factures lues ; null : Hiway ne les a pas données. */
  invoices: number | null
  /** Importées d'un relevé, inconnues de Hiway sur la même période. */
  unknown: BankTransaction[]
}

const KEY = ['connectors', 'hiway']

/** Navigation du navigateur (pas un appel d'API) : mène à la connexion Hiway. */
export const HIWAY_CONNECT = '/api/connectors/hiway/connect'

export const useHiway = (enabled: boolean) =>
  useQuery({ queryKey: KEY, queryFn: () => api.get<HiwayStatus>('/connectors/hiway'), enabled })

export function useHiwayMutations() {
  const qc = useQueryClient()
  return {
    sync: useMutation({
      mutationFn: () => api.post<HiwaySync>('/connectors/hiway/sync', {}),
      // Même refusée : l'état (à reconnecter) a pu changer.
      onSettled: () => {
        void qc.invalidateQueries({ queryKey: KEY })
        void qc.invalidateQueries({ queryKey: ['finance'] })
        void qc.invalidateQueries({ queryKey: ['notifications'] })
      },
    }),
    disconnect: useMutation({
      mutationFn: () => api.delete('/connectors/hiway'),
      onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    }),
  }
}
