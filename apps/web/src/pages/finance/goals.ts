import { useLocalStorage } from '@mantine/hooks'
import type { Goals } from '../../finance.ts'

/** Objectifs gardés dans le navigateur ; le revenu nécessaire reste saisi même décoché. */
export type StoredGoals = Omit<Goals, 'needMonthly'> & {
  needOn: boolean
  need: number
  /**
   * Trésorerie : la rémunération est reportée pour garder au moins cashFloor sur le compte
   * de l'EURL (banque en ligne, sans découvert : 0 au minimum).
   */
  cashFloor: number
  /** Rémunération minimale d'un mois, quitte à puiser dans cette réserve (jamais sous 0). */
  minPay: number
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
  cashFloor: 0,
  minPay: 0,
}

/** Objectifs de la page, gardés dans le navigateur. */
export function useGoals() {
  const [stored, setGoals] = useLocalStorage<StoredGoals>({
    key: 'finances-goals',
    defaultValue: DEFAULT_GOALS,
    getInitialValueInEffect: false,
  })
  const goals = { ...DEFAULT_GOALS, ...stored }
  return [goals, (patch: Partial<StoredGoals>) => setGoals({ ...goals, ...patch })] as const
}
