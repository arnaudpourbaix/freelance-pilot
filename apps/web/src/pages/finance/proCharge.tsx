import { Button, Checkbox, Group, Modal, NumberInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useState } from 'react'
import { MONTHS, useBankMutations, useCashFlow, useFinanceMutations, type Charge } from '../../finance.ts'
import { money } from './categories.ts'
import {
  PRO_TARGETS,
  VAT_RATE,
  alignedNextYear,
  chargeLabel,
  chargeMonths,
  isAnnual,
  useProCharges,
  withActual,
  type ChargeSource,
} from './pro.ts'

const round2 = (x: number) => Math.round(x * 100) / 100

/**
 * Ajoute une charge à la page Charges et cotisations à partir d'une opération sans
 * correspondance, puis y rattache le fournisseur (règle) : les mois suivants se rapprochent seuls.
 */
export function AddChargeModal({ source, onClose }: { source: ChargeSource | null; onClose: () => void }) {
  return (
    <Modal opened={source !== null} onClose={onClose} title="Ajouter aux charges prévues">
      {source && <AddChargeForm key={`${source.merchant}-${source.txId}`} source={source} onClose={onClose} />}
    </Modal>
  )
}

function AddChargeForm({ source, onClose }: { source: ChargeSource; onClose: () => void }) {
  const charges = useProCharges(source.year)
  const { setParameter } = useFinanceMutations()
  const { classify, classifyMerchant } = useBankMutations('PRO')
  const [label, setLabel] = useState(chargeLabel(source.merchant))
  const [amount, setAmount] = useState<string | number>(source.amount)
  const [rhythm, setRhythm] = useState<'monthly' | 'once'>('monthly')
  const [vat, setVat] = useState(true)
  const [share, setShare] = useState<string | number>(100)
  /**
   * Libellé de la charge déjà enregistrée par cette fenêtre : la liste rechargée la contient,
   * ce n'est pas un doublon, et un nouvel essai (rattachement échoué) ne la recrée pas.
   */
  const [created, setCreated] = useState<string | null>(null)
  const part = Math.min(100, Math.max(1, Math.round(Number(share)) || 100))
  const paid = typeof amount === 'number' ? amount : Number(String(amount).replace(',', '.'))
  // Charges saisies HT : le prélèvement d'une charge avec TVA est TTC.
  const value = round2(vat ? paid / (1 + VAT_RATE) : paid)
  const name = label.trim().replace(/\s+/g, ' ')
  const taken =
    (created !== name && charges.some((c) => c.label.toLowerCase() === name.toLowerCase())) ||
    (Object.values(PRO_TARGETS) as string[]).some((t) => t.toLowerCase() === name.toLowerCase())
  const valid = name !== '' && !taken && value > 0 && (created === name || charges.length < 50)
  const pending = setParameter.isPending || classify.isPending || classifyMerchant.isPending
  const months = MONTHS.map((_, i) =>
    rhythm === 'once' ? (i + 1 === source.month ? round2(value) : 0) : i + 1 >= source.month ? round2(value) : 0,
  )
  const total = round2(months.reduce((t, m) => t + m, 0))

  const submit = async () => {
    if (!valid) return
    const charge: Charge = { label: name, amount: total, month: null, months, recurring: rhythm === 'monthly', vat, ...(part < 100 ? { share: part } : {}) }
    try {
      if (created !== name) {
        await setParameter.mutateAsync({ key: 'CHARGES', year: source.year, value: { items: [...charges, charge] } })
        setCreated(name)
      }
      // Le fournisseur est rattaché à la nouvelle charge, pour ses opérations passées et à venir.
      if (source.txId !== undefined) await classify.mutateAsync({ id: source.txId, category: name, remember: true })
      else await classifyMerchant.mutateAsync({ merchant: source.merchant, category: name, remember: true })
      notifications.show({ message: `Charge « ${name} » ajoutée pour ${source.year}` })
      onClose()
    } catch (err) {
      notifications.show({ color: 'red', message: (err as Error).message })
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {source.merchant} · {MONTHS[source.month - 1]} {source.year}
        </Text>
        <TextInput
          label="Libellé de la charge"
          value={label}
          onChange={(e) => setLabel(e.currentTarget.value)}
          maxLength={80}
          disabled={created !== null}
          error={taken ? 'Ce poste existe déjà : rattache l’opération à lui' : undefined}
          data-autofocus
          required
        />
        <NumberInput
          label="Montant prélevé"
          description={vat ? 'TTC, comme sur le relevé' : undefined}
          inputMode="decimal"
          value={amount}
          onChange={setAmount}
          disabled={created !== null}
          min={0}
          allowNegative={false}
          decimalScale={2}
          decimalSeparator=","
          thousandSeparator=" "
          rightSection={
            <Text size="xs" c="dimmed">
              €
            </Text>
          }
          required
        />
        <Checkbox
          checked={vat}
          onChange={(e) => setVat(e.currentTarget.checked)}
          disabled={created !== null}
          label="Facturée avec TVA (20 %)"
          description={
            vat
              ? 'Enregistrée hors taxes.'
              : 'Pas de TVA (assurance, mutuelle, frais bancaires, fournisseur étranger…).'
          }
        />
        <NumberInput
          label="Part prise en charge par l’EURL"
          description={
            part < 100
              ? `Dépense partagée : seuls ${money(round2((value * part) / 100) || 0)}${vat ? ' HT' : ''} sont une charge de l’EURL (IS, rémunération).`
              : undefined
          }
          value={share}
          onChange={setShare}
          disabled={created !== null}
          min={1}
          max={100}
          allowNegative={false}
          allowDecimal={false}
          suffix=" %"
        />
        <SegmentedControl
          value={rhythm}
          onChange={(v) => setRhythm(v as 'monthly' | 'once')}
          disabled={created !== null}
          data={[
            { value: 'monthly', label: 'Chaque mois' },
            { value: 'once', label: 'Ce mois seulement' },
          ]}
        />
        <Text size="xs" c="dimmed">
          {rhythm === 'monthly'
            ? `${money(round2(value) || 0)}${vat ? ' HT' : ''} par mois de ${MONTHS[source.month - 1].toLowerCase()} à décembre ${source.year} (${money(total)}), reprise les années suivantes.`
            : `${money(total)}${vat ? ' HT' : ''} en ${MONTHS[source.month - 1].toLowerCase()} ${source.year} seulement.`}{' '}
          Le fournisseur sera rattaché à cette charge pour ses opérations suivantes.
        </Text>
        {created && !pending && (
          <Text size="sm" c="orange">
            La charge « {created} » est enregistrée, mais le fournisseur n’a pas pu y être rattaché.
          </Text>
        )}
        {charges.length >= 50 && created === null && (
          <Text size="sm" c="red">
            50 charges au plus par année : regroupe-en dans la page Charges et cotisations.
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!valid} loading={pending}>
            {created ? 'Réessayer le rattachement' : 'Ajouter'}
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

/** Ligne du rapprochement dont le réel doit remplacer le prévu d'une charge. */
export type ActualSource = {
  label: string
  year: number
  month: number
  /** Prélevé ce mois, en positif (TTC). */
  paid: number
  /** Prévu du mois, TTC. */
  planned: number
}

/**
 * Retient le prélèvement réel d'un mois à la place du prévu de la charge. Une charge annuelle
 * plus chère que prévu (hausse de tarif) peut aussi être alignée dans l'année suivante.
 */
export function RetainActualModal({ source, onClose }: { source: ActualSource | null; onClose: () => void }) {
  return (
    <Modal opened={source !== null} onClose={onClose} title="Retenir le réel">
      {source && <RetainActualForm key={`${source.label}-${source.month}`} source={source} onClose={onClose} />}
    </Modal>
  )
}

function RetainActualForm({ source, onClose }: { source: ActualSource; onClose: () => void }) {
  const charges = useProCharges(source.year)
  const nextCharges = useProCharges(source.year + 1)
  const cash = useCashFlow(source.year)
  const { setParameter } = useFinanceMutations()
  const start = cash.data?.available ? cash.data.accountOpenMonth : null
  const index = charges.findIndex((c) => c.label === source.label)
  const charge = index >= 0 ? charges[index] : null
  const annual = charge !== null && isAnnual(charge, start)
  const nextIndex = nextCharges.findIndex((c) => c.label === source.label)
  const next = annual && source.paid > source.planned && nextIndex >= 0 ? alignedNextYear(nextCharges[nextIndex], source.paid) : null
  const [align, setAlign] = useState(true)
  const [always, setAlways] = useState(false)
  const month = MONTHS[source.month - 1].toLowerCase()
  const ht = charge?.vat ? ' HT' : ''

  if (!charge) return <Text size="sm">Aucune charge « {source.label} » en {source.year}.</Text>
  const retained = withActual(charge, start, source.month, source.paid)
  const updated = always ? { ...retained, actual: true } : retained
  const others = chargeMonths(charge, start).filter((a, i) => i + 1 !== source.month && a > 0)

  const submit = async () => {
    try {
      await setParameter.mutateAsync({
        key: 'CHARGES',
        year: source.year,
        value: { items: charges.map((c, i) => (i === index ? updated : c)) },
      })
      if (next && align)
        await setParameter.mutateAsync({
          key: 'CHARGES',
          year: source.year + 1,
          value: { items: nextCharges.map((c, i) => (i === nextIndex ? next : c)) },
        })
      notifications.show({
        message: always
          ? `« ${source.label} » est au réel : ses mois couverts par le relevé reprennent ses opérations`
          : `« ${source.label} » : réel de ${month} retenu${next && align ? `, ${source.year + 1} aligné` : ''}`,
      })
      onClose()
    } catch (err) {
      notifications.show({ color: 'red', message: (err as Error).message })
    }
  }

  return (
    <Stack>
      <Text size="sm">
        En {month} {source.year}, « {source.label} » compte {money(source.paid)} prélevés au lieu de{' '}
        {money(source.planned)} prévus
        {charge.vat ? `, soit ${money(updated.months![source.month - 1])} HT` : ''}.
        {others.length > 0 && !annual && ' Les autres mois gardent leur prévu.'}
      </Text>
      <Checkbox
        checked={always}
        onChange={(e) => setAlways(e.currentTarget.checked)}
        label="Toujours retenir le réel pour cette charge"
        description="Elle passe « au réel » : chaque import ou rattachement remplace les mois couverts par le relevé par leurs opérations, les mois suivants gardent leur prévu."
      />
      <Text size="sm" c="dimmed">
        Total {source.year} : {money(updated.amount)}
        {ht} au lieu de {money(charge.amount)}
        {ht}. La trésorerie, l’IS et la rémunération en tiennent compte.
      </Text>
      {next && (
        <Checkbox
          checked={align}
          onChange={(e) => setAlign(e.currentTarget.checked)}
          label={`Aligner ${source.year + 1} sur ce montant`}
          description={`Charge annuelle plus chère que prévu : ${money(next.amount)}${ht} en ${source.year + 1} au lieu de ${money(nextCharges[nextIndex].amount)}${ht}.`}
        />
      )}
      {annual && source.paid > source.planned && nextIndex < 0 && (
        <Text size="xs" c="dimmed">
          Pas encore de charges saisies pour {source.year + 1} : elles reprendront ce montant quand tu les
          recopieras depuis {source.year}.
        </Text>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button onClick={() => void submit()} loading={setParameter.isPending}>
          Retenir
        </Button>
      </Group>
    </Stack>
  )
}
