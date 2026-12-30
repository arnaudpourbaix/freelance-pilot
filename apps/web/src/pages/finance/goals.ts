import { notifications } from '@mantine/notifications'
import { useLocalStorage } from '@mantine/hooks'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from '../../api.ts'
import type { Goals } from '../../finance.ts'
import { useActing } from '../../sharing.ts'

/** Objectifs enregistrés ; le revenu nécessaire reste saisi même décoché. */
export type StoredGoals = Omit<Goals, 'needMonthly'> & {
  needOn: boolean
  need: number
}
export const DEFAULT_GOALS: StoredGoals = {
  per: true,
  caf: true,
  reserveMonths: 0,
  needOn: false,
  need: 0,
  payoutRate: 0.11,
  retirementRate: 0.11,
  lockRate: 0.1,
  cafMargin: 1_000,
}

const KEY = ['finance', 'goals']
/** Ancienne place des objectifs, avant leur enregistrement côté serveur : reprise une fois. */
const LOCAL_KEY = 'finances-goals'

/** Enregistrement différé : une saisie au clavier n'envoie qu'une requête. */
let timer: ReturnType<typeof setTimeout> | undefined
function saveLater(qc: QueryClient, goals: StoredGoals) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    api
      .put('/finance/goals', goals)
      // Les dépenses saisies font le nécessaire, faute de budget : Trésorerie et Optimisation.
      .then(() => {
        for (const k of ['cashflow', 'simulation', 'simulation-base', 'optimization'])
          void qc.invalidateQueries({ queryKey: ['finance', k] })
      })
      .catch((err: Error) =>
        notifications.show({ color: 'red', message: `Objectifs non enregistrés : ${err.message}` }),
      )
  }, 600)
}

/**
 * Objectifs d'Optimisation (revenu nécessaire pour vivre…), enregistrés sur le serveur : les
 * mêmes sur tous les appareils, et lisibles par qui consulte des finances partagées (sans
 * pouvoir les changer).
 */
export function useGoals() {
  const qc = useQueryClient()
  const acting = useActing()
  const [local, setLocal] = useLocalStorage<StoredGoals | null>({
    key: LOCAL_KEY,
    defaultValue: null,
    getInitialValueInEffect: false,
  })
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get<{ goals: Partial<StoredGoals> | null }>('/finance/goals'),
    staleTime: 60_000,
  })
  const goals: StoredGoals = { ...DEFAULT_GOALS, ...(data?.goals ?? (acting ? {} : (local ?? {}))) }
  const migrate = data !== undefined && data.goals === null && !acting && local !== null
  // Première fois : le serveur n'a rien, le navigateur avait les objectifs : on les reprend.
  useEffect(() => {
    if (!migrate) return
    const next = { ...DEFAULT_GOALS, ...local }
    qc.setQueryData(KEY, { goals: next })
    saveLater(qc, next)
  }, [migrate, local, qc])
  const set = (patch: Partial<StoredGoals>) => {
    if (acting) return
    const next = { ...goals, ...patch }
    qc.setQueryData(KEY, { goals: next })
    setLocal(next)
    saveLater(qc, next)
  }
  return [goals, set] as const
}
