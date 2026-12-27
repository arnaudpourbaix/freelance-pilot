import { useLocalStorage } from '@mantine/hooks'
import { today } from '../../format.ts'
import { requestLeave } from '../../unsaved.ts'

/**
 * Année des finances, choisie dans le menu de gauche et gardée dans le navigateur
 * pour les sessions suivantes ; par défaut l'année en cours. Toutes les pages qui
 * l'utilisent restent synchronisées. Changer d'année avec des saisies non enregistrées
 * demande d'abord confirmation.
 */
export function useYear(): [number, (year: number) => void] {
  const [year, setYear] = useLocalStorage<number>({
    key: 'finances-year',
    defaultValue: Number(today().slice(0, 4)),
    getInitialValueInEffect: false,
  })
  const valid = Number.isInteger(year) && year >= 2000 && year <= 2100
  const current = valid ? year : Number(today().slice(0, 4))
  return [current, (next) => next !== current && requestLeave(() => setYear(next))]
}
