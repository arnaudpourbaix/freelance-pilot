import { Button, Checkbox, Group, Modal, NumberInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useState } from 'react'
import { MONTHS, useBankMutations, useFinanceMutations, type Charge } from '../../finance.ts'
import { money } from './categories.ts'
import { PRO_TARGETS, VAT_RATE, chargeLabel, useProCharges, type ChargeSource } from './pro.ts'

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
  const part = Math.min(100, Math.max(1, Math.round(Number(share)) || 100))
  const paid = typeof amount === 'number' ? amount : Number(String(amount).replace(',', '.'))
  // Charges saisies HT et pour la part de l'EURL : le prélèvement est TTC (avec TVA) et entier.
  const value = round2(((vat ? paid / (1 + VAT_RATE) : paid) * part) / 100)
  const name = label.trim().replace(/\s+/g, ' ')
  const taken =
    charges.some((c) => c.label.toLowerCase() === name.toLowerCase()) ||
    (Object.values(PRO_TARGETS) as string[]).some((t) => t.toLowerCase() === name.toLowerCase())
  const valid = name !== '' && !taken && value > 0 && charges.length < 50
  const pending = setParameter.isPending || classify.isPending || classifyMerchant.isPending
  const months = MONTHS.map((_, i) =>
    rhythm === 'once' ? (i + 1 === source.month ? round2(value) : 0) : i + 1 >= source.month ? round2(value) : 0,
  )
  const total = round2(months.reduce((t, m) => t + m, 0))

  const submit = async () => {
    if (!valid) return
    const charge: Charge = { label: name, amount: total, month: null, months, recurring: rhythm === 'monthly', vat, ...(part < 100 ? { share: part } : {}) }
    try {
      await setParameter.mutateAsync({ key: 'CHARGES', year: source.year, value: { items: [...charges, charge] } })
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
              ? `Dépense partagée : seuls ${money(value || 0)}${vat ? ' HT' : ''} sont une charge de l’EURL.`
              : undefined
          }
          value={share}
          onChange={setShare}
          min={1}
          max={100}
          allowNegative={false}
          allowDecimal={false}
          suffix=" %"
        />
        <SegmentedControl
          value={rhythm}
          onChange={(v) => setRhythm(v as 'monthly' | 'once')}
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
        {charges.length >= 50 && (
          <Text size="sm" c="red">
            50 charges au plus par année : regroupe-en dans la page Charges et cotisations.
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!valid} loading={pending}>
            Ajouter
          </Button>
        </Group>
      </Stack>
    </form>
  )
}
