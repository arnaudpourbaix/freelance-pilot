import { Chip, NumberInput, SegmentedControl, SimpleGrid, Text } from '@mantine/core'
import { useState } from 'react'
import { MONTHS } from '../../finance.ts'
import { SHORT_MONTHS, modeOf, num, round2, type AmountsMode } from './amounts.ts'

/** Champ d'un montant, avec son unité. */
export function AmountInput({
  label,
  value,
  onChange,
  suffix,
  disabled,
  autoFocus,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  suffix?: string
  disabled?: boolean
  autoFocus?: boolean
}) {
  return (
    <NumberInput
      label={label}
      inputMode="decimal"
      hideControls
      disabled={disabled}
      value={value || ''}
      onChange={(v) => onChange(round2(num(v)))}
      min={0}
      allowNegative={false}
      decimalScale={2}
      decimalSeparator=","
      thousandSeparator=" "
      data-autofocus={autoFocus || undefined}
      rightSection={
        <Text size="xs" c="dimmed" pr={6} style={{ whiteSpace: 'nowrap' }}>
          {suffix ?? '€'}
        </Text>
      }
      rightSectionWidth={suffix ? 56 : 28}
    />
  )
}

/**
 * Saisie de 12 montants : le même tous les mois, le même certains mois (cochés), ou un par
 * mois. Les mois avant open (1 à 12) sont verrouillés à zéro. Rend les montants à chaque
 * changement ; l'état initial est lu une fois (remonter le composant pour repartir d'ailleurs).
 */
export function MonthAmounts({
  initial,
  onChange,
  suffix,
  unit = 'mois',
  open = 1,
  autoFocus,
}: {
  initial: number[]
  onChange: (amounts: number[]) => void
  /** Unité du montant, « €/sem » pour un montant par semaine. */
  suffix?: string
  /** Période d'un montant : « mois » ou « semaine ». */
  unit?: 'mois' | 'semaine'
  open?: number
  autoFocus?: boolean
}) {
  const locked = (i: number) => i + 1 < open
  const first = (xs: number[]) => xs.find((a, i) => !locked(i) && a > 0) ?? 0
  const [mode, setMode] = useState<AmountsMode>(() => modeOf(initial, open))
  const [each, setEach] = useState<number[]>(() => [...initial])
  const [same, setSame] = useState(() => first(initial))
  const [picked, setPicked] = useState<boolean[]>(() => initial.map((a, i) => !locked(i) && a > 0))
  const [some, setSome] = useState(() => first(initial))

  const compute = (m: AmountsMode, s = same, e = each, p = picked, v = some) =>
    MONTHS.map((_, i) => (locked(i) ? 0 : m === 'same' ? s : m === 'some' ? (p[i] ? v : 0) : e[i]))
  const emit = (m: AmountsMode, s = same, e = each, p = picked, v = some) => onChange(compute(m, s, e, p, v))

  const switchMode = (m: AmountsMode) => {
    // Passer d'un mode à l'autre garde ce qui a du sens : le montant, les mois choisis.
    const current = compute(mode)
    const amount = first(current)
    let s = same
    let e = each
    let p = picked
    let v = some
    if (m === 'same') s = amount
    if (m === 'each') e = current
    if (m === 'some') {
      p = mode === 'same' ? picked.map(() => false) : current.map((a) => a > 0)
      v = amount
    }
    setSame(s)
    setEach(e)
    setPicked(p)
    setSome(v)
    setMode(m)
    emit(m, s, e, p, v)
  }

  return (
    <>
      <SegmentedControl
        fullWidth
        size="xs"
        value={mode}
        onChange={(v) => switchMode(v as AmountsMode)}
        data={[
          { value: 'same', label: 'Tous les mois' },
          { value: 'some', label: 'Certains mois' },
          { value: 'each', label: 'Mois par mois' },
        ]}
      />
      {mode === 'same' && (
        <AmountInput
          label={unit === 'semaine' ? 'Chaque semaine' : 'Chaque mois'}
          value={same}
          suffix={suffix}
          autoFocus={autoFocus}
          onChange={(x) => {
            setSame(x)
            emit('same', x)
          }}
        />
      )}
      {mode === 'some' && (
        <>
          <Chip.Group
            multiple
            value={picked.flatMap((c, i) => (c ? [String(i)] : []))}
            onChange={(v) => {
              const p = picked.map((_, i) => v.includes(String(i)))
              setPicked(p)
              emit('some', same, each, p)
            }}
          >
            <SimpleGrid cols={{ base: 4, sm: 6 }} spacing={6} verticalSpacing={6}>
              {SHORT_MONTHS.map((m, i) => (
                <Chip
                  key={m}
                  value={String(i)}
                  size="xs"
                  disabled={locked(i)}
                  styles={{ label: { width: '100%', justifyContent: 'center' } }}
                >
                  {m}
                </Chip>
              ))}
            </SimpleGrid>
          </Chip.Group>
          <AmountInput
            label={unit === 'semaine' ? 'Chaque semaine de ces mois' : 'Chacun de ces mois'}
            value={some}
            suffix={suffix}
            onChange={(x) => {
              setSome(x)
              emit('some', same, each, picked, x)
            }}
          />
        </>
      )}
      {mode === 'each' && (
        <SimpleGrid cols={{ base: 3, sm: 4 }} spacing="xs" verticalSpacing="xs">
          {MONTHS.map((m, i) => (
            <AmountInput
              key={m}
              label={m}
              value={locked(i) ? 0 : each[i]}
              disabled={locked(i)}
              suffix={suffix}
              onChange={(x) => {
                const e = each.map((y, k) => (k === i ? x : y))
                setEach(e)
                emit('each', same, e)
              }}
            />
          ))}
        </SimpleGrid>
      )}
    </>
  )
}
