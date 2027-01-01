import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Group,
  Loader,
  NumberInput,
  Stack,
  Switch,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { useState } from 'react'
import { Link } from 'react-router'
import {
  MONTHS,
  euros,
  useFinanceMutations,
  useFinanceParameters,
  useFinanceSummary,
  type Household,
  type ParameterInfo,
} from '../../finance.ts'
import { useYear } from './useYear.ts'
import { CompanyCharges } from './CompanyCharges.tsx'
import { SocialRateCard } from './SocialRateCard.tsx'
import { useUnsavedChanges } from '../../unsaved.ts'
import { Note, Notes } from '../../components/Notes.tsx'

const SHORT = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']

const round2 = (x: number) => Math.round(x * 100) / 100
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0)
const num = (v: string | number) => (typeof v === 'number' ? v : Number(v) || 0)

/** Taux de cotisations et entreprise : onglet Entreprise des paramètres. */
const toParameters = (
  <Anchor component={Link} to="/finances/parametres?onglet=entreprise">
    Paramètres
  </Anchor>
)

/** Champ d'un montant du tableau, compact. */
function Cell({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number
  onChange: (v: number) => void
  label: string
  disabled?: boolean
}) {
  return (
    <NumberInput
      aria-label={label}
      disabled={disabled}
      size="xs"
      hideControls
      value={value || ''}
      onChange={(v) => onChange(Math.max(0, num(v)))}
      min={0}
      allowNegative={false}
      decimalScale={2}
      decimalSeparator=","
      thousandSeparator=" "
      w="100%"
      miw={72}
      styles={{ input: { textAlign: 'right' } }}
    />
  )
}

function UrssafCard({ info, year, open }: { info: ParameterInfo<'SOCIAL'>; year: number; open: number }) {
  const { setParameter } = useFinanceMutations()
  const own = info.years.find((y) => y.year === year)
  const [debits, setDebits] = useState<number[] | null>(own?.value.debits ?? null)
  const [dirty, setDirty] = useState(false)
  const update = (next: number[] | null) => {
    setDebits(next)
    setDirty(true)
  }
  const save = async () => {
    if (!own) return
    await setParameter.mutateAsync({ key: 'SOCIAL', year, value: { ...own.value, debits: debits?.map(round2) ?? null } })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Prélèvements URSSAF
      </Title>
      {!own ? (
        <Text size="sm" c="dimmed">
          Applique d’abord le taux de cotisations {year} estimé ci-dessus, ou saisis-le dans les {toParameters}.
        </Text>
      ) : (
        <Stack gap="xs">
          <Switch
            label="Saisir les prélèvements de l’année"
            description={
              <Notes inline>
                <Note term="Montants">
                  réellement prélevés, ou annoncés par l’échéancier : provisionnels, puis régularisation (en général
                  de juillet à septembre).
                </Note>
                <Note term="Trésorerie">ils y remplacent les cotisations lissées.</Note>
                <Note term="Écart">
                  avec les cotisations dues sur ta rémunération, il est régularisé l’année suivante.
                </Note>
              </Notes>
            }
            checked={debits !== null}
            onChange={(e) => update(e.currentTarget.checked ? Array(12).fill(0) : null)}
          />
          {debits && (
            <Table.ScrollContainer minWidth={1100}>
              <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    {SHORT.map((m, i) => (
                      <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                        {m}
                      </Table.Th>
                    ))}
                    <Table.Th ta="right">Année</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  <Table.Tr>
                    {debits.map((d, m) => (
                      <Table.Td key={m}>
                        <Cell
                          label={`Prélèvement URSSAF, ${MONTHS[m].toLowerCase()}`}
                          disabled={m + 1 < open}
                          value={d}
                          onChange={(v) => update(debits.map((x, k) => (k === m ? v : x)))}
                        />
                      </Table.Td>
                    ))}
                    <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
                      {euros(sum(debits))}
                    </Table.Td>
                  </Table.Tr>
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setDebits(own.value.debits ?? null)
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button
              disabled={!dirty}
              loading={setParameter.isPending}
              onClick={() => void save().catch(() => {})}
            >
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

function PayCard({ household, year, open }: { household?: Household; year: number; open: number }) {
  const { setHousehold } = useFinanceMutations()
  const empty = () => Array<number | null>(12).fill(null)
  const [payments, setPayments] = useState<(number | null)[]>(() => household?.payments ?? empty())
  const [perPayments, setPerPayments] = useState<(number | null)[]>(
    () => household?.companyPerPayments ?? empty(),
  )
  const [lifePayments, setLifePayments] = useState<(number | null)[]>(
    () => household?.companyLifeInsurancePayments ?? empty(),
  )
  const [dirty, setDirty] = useState(false)
  const setLife = (i: number, v: number | null) => {
    setLifePayments(lifePayments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const set = (i: number, v: number | null) => {
    setPayments(payments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const setPer = (i: number, v: number | null) => {
    setPerPayments(perPayments.map((p, k) => (k === i ? v : p)))
    setDirty(true)
  }
  const entered = payments.filter((p): p is number => p !== null)
  const perEntered = perPayments.filter((p): p is number => p !== null)
  // PER pro : ligne affichée s'il y en a un dans le plan ou déjà saisi.
  const showPer = !!household && (household.perCompany > 0 || perEntered.length > 0)
  const lifeEntered = lifePayments.filter((p): p is number => p !== null)
  // Assurance vie payée par l'EURL : pareil.
  const showLife = !!household && (household.companyLifeInsurance > 0 || lifeEntered.length > 0)
  const saved = (list: (number | null)[], n: number) =>
    n ? list.map((p, i) => (i + 1 < open || p === null ? null : round2(p))) : null
  const save = async () => {
    if (!household) return
    await setHousehold.mutateAsync({
      ...household,
      payments: saved(payments, entered.length),
      companyPerPayments: saved(perPayments, perEntered.length),
      companyLifeInsurancePayments: saved(lifePayments, lifeEntered.length),
    })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  const row = (
    label: string,
    list: (number | null)[],
    change: (i: number, v: number | null) => void,
    total: number,
  ) => (
    <Table.Tr>
      <Table.Td fw={600} style={{ whiteSpace: 'nowrap' }}>
        {label}
      </Table.Td>
      {list.map((p, m) => (
        <Table.Td key={m}>
          <NumberInput
            aria-label={`${label}, ${MONTHS[m].toLowerCase()}`}
            size="xs"
            hideControls
            disabled={m + 1 < open}
            placeholder="calculé"
            value={p ?? ''}
            onChange={(v) => change(m, v === '' ? null : Math.max(0, num(v)))}
            min={0}
            allowNegative={false}
            decimalScale={2}
            decimalSeparator=","
            thousandSeparator=" "
            w="100%"
            miw={72}
            styles={{ input: { textAlign: 'right' } }}
          />
        </Table.Td>
      ))}
      <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
        {euros(total)}
      </Table.Td>
    </Table.Tr>
  )
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Rémunération, PER pro et assurance vie versés
      </Title>
      {!household ? (
        <Text size="sm" c="dimmed">
          Saisis d’abord l’entreprise {year} dans les {toParameters}.
        </Text>
      ) : (
        <Stack gap="xs">
          <Notes size="sm">
            <Note>Virements réels de l’EURL vers ton compte personnel, ton PER pro et ton assurance vie.</Note>
            <Note term="Mois rempli">remplace le calcul de la Trésorerie (en bleu) ; mets 0 pour un mois sans versement.</Note>
            <Note term="Mois vide">reste calculé : le total de l’année, moins les mois remplis et les mois écoulés figés, réparti sur les autres (puis réserve, minimum).</Note>
            <Note term="Reste dû">si tous les mois sont remplis, ce qui manque sur la rémunération {year} est versé l’année suivante.</Note>
          </Notes>
          <Table.ScrollContainer minWidth={1100}>
            <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  {SHORT.map((m, i) => (
                    <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                      {m}
                    </Table.Th>
                  ))}
                  <Table.Th ta="right">Saisi</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {row('Rémunération', payments, set, sum(entered))}
                {showPer && row('PER pro', perPayments, setPer, sum(perEntered))}
                {showLife && row('Assurance vie', lifePayments, setLife, sum(lifeEntered))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setPayments(household.payments ?? empty())
                  setPerPayments(household.companyPerPayments ?? empty())
                  setLifePayments(household.companyLifeInsurancePayments ?? empty())
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button
              disabled={!dirty}
              loading={setHousehold.isPending}
              onClick={() => void save().catch(() => {})}
            >
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

/**
 * Dividendes bruts versés chaque mois par la société : sortis de sa trésorerie, comptés dans
 * le foyer de l'année (prélèvements, impôt, ressources CAF).
 */
function DividendsCard({ household, year, open }: { household?: Household; year: number; open: number }) {
  const { setHousehold } = useFinanceMutations()
  const { data: summary } = useFinanceSummary(year)
  const empty = () => Array<number | null>(12).fill(null)
  const [months, setMonths] = useState<(number | null)[]>(() => household?.dividends ?? empty())
  const [dirty, setDirty] = useState(false)
  const entered = months.filter((p): p is number => p !== null && p > 0)
  const save = async () => {
    if (!household) return
    await setHousehold.mutateAsync({
      ...household,
      dividends: entered.length ? months.map((p, i) => (i + 1 < open || !p ? null : round2(p))) : null,
    })
    setDirty(false)
  }
  useUnsavedChanges(dirty, save)
  const sasu = household?.legalForm === 'SASU'
  const d = summary?.dividends ?? null
  const toEnterprise = (
    <Anchor component={Link} to="/finances/parametres" size="sm">
      entreprise {year}
    </Anchor>
  )
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Dividendes versés
      </Title>
      {!household ? (
        <Text size="sm" c="dimmed">
          Saisis d’abord l’entreprise {year} dans les {toParameters}.
        </Text>
      ) : household.taxRegime === 'IR' ? (
        <Text size="sm" c="dimmed">
          En {year}, la société est à l’impôt sur le revenu : son bénéfice est imposé chez toi l’année où il est fait.
          Le sortir ensuite ne coûte rien de plus : pas de dividendes à suivre.
        </Text>
      ) : (
        <Stack gap="xs">
          <Notes size="sm">
            <Note>
              Montant brut décidé par l’associé unique (procès-verbal), le mois du virement : il sort du compte de la
              société, qui retient les prélèvements sociaux et l’acompte d’impôt de 12,8 % (formulaire 2777).
            </Note>
            <Note term="Avant">
              comptes de l’exercice approuvés (dans les 6 mois de la clôture), sur le bénéfice laissé les années
              précédentes ; versement au plus tard 9 mois après la clôture.
            </Note>
            <Note term="Foyer">
              comptés dans les revenus de l’année : impôt, ressources CAF (allocations de {year + 2}), revenu net.
            </Note>
            {sasu ? (
              <Note term="SASU">jamais de cotisations sociales, quel que soit le montant.</Note>
            ) : (
              <Note term="EURL">
                au-delà de 10 % du capital et du compte courant ({euros(0.1 * ((household.shareCapital ?? 0) + (household.currentAccount ?? 0)))}, voir l’{toEnterprise}), cotisations TNS au taux de l’année, sans droits, payées par la société avec les autres.
              </Note>
            )}
          </Notes>
          <Table.ScrollContainer minWidth={1100}>
            <Table fz="sm" verticalSpacing={4} horizontalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th />
                  {SHORT.map((m, i) => (
                    <Table.Th key={m} ta="right" c={i + 1 < open ? 'dimmed' : undefined}>
                      {m}
                    </Table.Th>
                  ))}
                  <Table.Th ta="right">Année</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                <Table.Tr>
                  <Table.Td fw={600} style={{ whiteSpace: 'nowrap' }}>
                    Brut
                  </Table.Td>
                  {months.map((p, m) => (
                    <Table.Td key={m}>
                      <NumberInput
                        aria-label={`Dividendes, ${MONTHS[m].toLowerCase()}`}
                        size="xs"
                        hideControls
                        disabled={m + 1 < open}
                        value={p ?? ''}
                        onChange={(v) => {
                          setMonths(months.map((x, k) => (k === m ? (v === '' ? null : Math.max(0, num(v))) : x)))
                          setDirty(true)
                        }}
                        min={0}
                        allowNegative={false}
                        decimalScale={2}
                        decimalSeparator=","
                        thousandSeparator=" "
                        w="100%"
                        miw={72}
                        styles={{ input: { textAlign: 'right' } }}
                      />
                    </Table.Td>
                  ))}
                  <Table.Td ta="right" fw={700} style={{ whiteSpace: 'nowrap' }}>
                    {euros(sum(entered))}
                  </Table.Td>
                </Table.Tr>
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {d && !dirty && (
            <Notes size="sm">
              <Note term="Retenu au versement">
                {euros(d.socialLevies)} de prélèvements sociaux et {euros(d.withheld)} d’acompte d’impôt :{' '}
                <b>{euros(d.received)}</b> sur ton compte.
              </Note>
              {d.excess > 0.5 && (
                <Note term="Cotisations TNS">
                  {euros(d.excess)} au-delà du seuil de {euros(d.threshold ?? 0)} : environ {euros(d.contributions)}, payées
                  par l’EURL.
                </Note>
              )}
              <Note term="Impôt">
                {d.progressive
                  ? `au barème : ${euros(d.taxable)} ajoutés au revenu imposable (après abattement de 40 %), ${euros(d.deductible)} de CSG déductible ; l’acompte est déduit de l’impôt.`
                  : `prélèvement forfaitaire de 12,8 % (${euros(d.flatTax)}), déjà payé par l’acompte.`}
              </Note>
            </Notes>
          )}
          <Group justify="flex-end">
            {dirty && (
              <Button
                variant="default"
                onClick={() => {
                  setMonths(household.dividends ?? empty())
                  setDirty(false)
                }}
              >
                Annuler
              </Button>
            )}
            <Button disabled={!dirty} loading={setHousehold.isPending} onClick={() => void save().catch(() => {})}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Card>
  )
}

/** Charges de la société, prélèvements URSSAF et rémunération versée, mois par mois. */
export function ChargesPage() {
  const [year] = useYear()
  const { data, isPending, isError, error } = useFinanceParameters()
  const charges = data?.parameters.find((p) => p.key === 'CHARGES') as ParameterInfo<'CHARGES'> | undefined
  const social = data?.parameters.find((p) => p.key === 'SOCIAL') as ParameterInfo<'SOCIAL'> | undefined
  const household = data?.households.find((h) => h.year === year)
  const selfEmployed = (household?.selfEmployedIncome ?? null) !== null
  // Première année : mois d'ouverture du compte, les mois d'avant sont verrouillés.
  const open = household?.accountOpenMonth ?? 1
  // Remonter les cartes quand l'année ou les valeurs enregistrées changent.
  const stamp = (info?: ParameterInfo) =>
    `${year}-${open}-${info?.years.find((y) => y.year === year)?.updatedAt ?? ''}`
  return (
    <Stack>
      <Title order={2}>Charges et cotisations {year}</Title>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : selfEmployed ? (
        <Alert color="gray">
          {year} est en entreprise individuelle : pas de charges ni de cotisations de société à suivre.
        </Alert>
      ) : (
        <>
          {charges && <CompanyCharges key={stamp(charges)} info={charges} year={year} open={open} />}
          {social && <SocialRateCard info={social} year={year} />}
          {social && <UrssafCard key={stamp(social)} info={social} year={year} open={open} />}
          <PayCard
            key={`${year}-${open}-${JSON.stringify([household?.payments ?? null, household?.companyPerPayments ?? null, household?.companyLifeInsurancePayments ?? null])}-${!!household}`}
            household={household}
            year={year}
            open={open}
          />
          <DividendsCard
            key={`${year}-${open}-${JSON.stringify(household?.dividends ?? null)}-${!!household}`}
            household={household}
            year={year}
            open={open}
          />
        </>
      )}
    </Stack>
  )
}
