import {
  Alert,
  Anchor,
  Badge,
  Card,
  Center,
  Group,
  Loader,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import {
  MONTHS,
  decimal,
  euros,
  percent,
  useCashFlow,
  useFinanceSummary,
  type CafPoint,
  type CafStatus,
  type FinanceSummary,
} from '../../finance.ts'
import { useGoals } from './goals.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useYear } from './useYear.ts'

const STATUS: Record<CafStatus, { color: string; label: string }> = {
  OK: { color: 'teal', label: 'Sous le plafond' },
  NEAR: { color: 'orange', label: 'Proche du plafond' },
  EXCEEDED: { color: 'red', label: 'Plafond dépassé' },
}

const MISSING: Record<string, string> = {
  PAY: 'Saisis les charges et le taux de cotisations de l’année dans les paramètres : sans eux, la rémunération n’est pas calculable.',
  HOUSEHOLD: 'Renseigne le foyer (revenus du conjoint, enfants) dans les paramètres.',
  CEILINGS: 'Saisis les allocations familiales (plafonds de ressources) dans les paramètres.',
  CHILDREN: 'Pas d’allocations familiales avec moins de 2 enfants à charge.',
  TAX: 'Saisis le barème de l’impôt (abattement pour frais professionnels) dans les paramètres.',
}

const MISSING_LABEL: Record<FinanceSummary['missing'][number], string> = {
  CHARGES: 'charges de la société',
  SOCIAL: 'taux de cotisations',
  HOUSEHOLD: 'foyer',
  TAX: 'barème de l’impôt',
}

const toParameters = <Anchor component={Link} to="/finances/parametres">Paramètres des finances</Anchor>

function CafCard({ s }: { s: FinanceSummary }) {
  const caf = s.caf
  if (!caf.available) {
    return (
      <Card withBorder>
        <Title order={4}>Plafond CAF</Title>
        <Text size="sm" c="dimmed" mb="sm">
          Revenus {s.year}, retenus pour les allocations familiales {caf.allowanceYear}.
        </Text>
        <Alert color="gray" icon={<IconInfoCircle />}>
          {MISSING[caf.reason]} {toParameters}
        </Alert>
      </Card>
    )
  }
  const { color, label } = STATUS[caf.status]
  const lost = caf.amounts && (caf.amounts.monthly[0] - caf.amounts.monthly[1]) * 12
  return (
    <Card withBorder>
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={4}>Plafond CAF</Title>
          <Text size="sm" c="dimmed">
            Revenus {s.year}, retenus pour les allocations familiales {caf.allowanceYear}
          </Text>
        </div>
        <Badge color={color} size="lg" variant="light">
          {label}
        </Badge>
      </Group>
      <Group justify="space-between" mt="md" mb={4}>
        <Text size="sm">
          Ressources du foyer projetées : <b>{euros(caf.resources)}</b>
        </Text>
        <Text size="sm">
          Plafond : <b>{euros(caf.tier1)}</b>
        </Text>
      </Group>
      <Progress
        value={Math.min(100, caf.ratio * 100)}
        color={color}
        size="xl"
        aria-label={`${percent(caf.ratio)} du plafond`}
      />
      <Text size="sm" mt="sm">
        {caf.revenueMargin === null ? (
          <>Année en entreprise individuelle : bénéfice déclaré, pas de marge à calculer.</>
        ) : caf.revenueMargin >= 0 && caf.daysMargin !== null && caf.daysMargin < 0.5 ? (
          <>
            <b>Pile au plafond</b> ({euros(caf.revenueMargin)} de chiffre d’affaires possible) : le
            moindre jour facturé en plus le dépasse. Garde une marge de sécurité dans{' '}
            <Anchor component={Link} to="/finances/optimisation" size="sm">
              Optimisation
            </Anchor>
            .
          </>
        ) : caf.revenueMargin >= 0 ? (
          <>
            Encore <b>{euros(caf.revenueMargin)}</b> de chiffre d’affaires possible
            {caf.daysMargin !== null && (
              <>
                , soit <b>{decimal(caf.daysMargin)} jours</b> à {euros(caf.tjm!)}
              </>
            )}
            .
          </>
        ) : (
          <>
            Dépassement de <b>{euros(-caf.revenueMargin)}</b> de chiffre d’affaires
            {caf.daysMargin !== null && (
              <>
                , soit <b>{decimal(-caf.daysMargin)} jours</b> de trop à {euros(caf.tjm!)}
              </>
            )}
            .
          </>
        )}
      </Text>
      {caf.amounts && (
        <Text size="sm" mt={4}>
          Allocations ({caf.children} enfants) : {euros(caf.monthly!)} par mois
          {caf.supplement ? ` (complément dégressif de ${euros(caf.supplement)} compris)` : ''}
          {caf.tier > 0
            ? `, au lieu de ${euros(caf.amounts.monthly[0])}`
            : lost
              ? ` ; au-dessus du plafond : ${euros(caf.amounts.monthly[1])}, soit ${euros(lost)} de moins par an`
              : ''}
          .
        </Text>
      )}
      {caf.tradeoff && (
        <Tradeoff t={caf.tradeoff} allowanceYear={caf.allowanceYear} tjm={caf.tjm} year={s.year} />
      )}
      <Notes mt="sm">
        <Note term="Plafond">
          celui de {caf.ceilingsYear} pour {caf.children} enfants
          {caf.ceilingsYear < caf.allowanceYear && ` (dernier connu : celui de ${caf.allowanceYear} sera revalorisé)`}.
        </Note>
        <Note term="Second plafond">{euros(caf.tier2)}.</Note>
        <Note term="Ressources">
          rémunération et revenus du conjoint, après l’abattement pour frais professionnels.
        </Note>
      </Notes>
    </Card>
  )
}

/** Bilan du dépassement du premier plafond : revenu du foyer au plafond, à la perte maximale et pour l'année. */
function Tradeoff({
  t,
  allowanceYear,
  tjm,
  year,
}: {
  t: { ceiling: CafPoint; worst: CafPoint; current: CafPoint; breakEven: number | null }
  allowanceYear: number
  tjm: number | null
  year: number
}) {
  const cols: { label: string; p: CafPoint }[] = [
    { label: 'Au plafond', p: t.ceiling },
    ...(t.breakEven !== null ? [{ label: 'Perte maximale', p: t.worst }] : []),
    { label: `Ton année ${year}`, p: t.current },
  ]
  const diff = (p: CafPoint) => {
    const raw = p.net - t.ceiling.net
    const d = Math.abs(raw) < 1 ? 0 : Math.round(raw)
    return d === 0 ? '—' : `${d > 0 ? '+ ' : '− '}${euros(Math.abs(d))}`
  }
  const loss = Math.round(t.ceiling.net - t.worst.net)
  const days = (revenue: number) =>
    tjm ? `, soit ${decimal(Math.ceil(((revenue - t.ceiling.revenue) / tjm) * 2) / 2)} jours de plus qu’au plafond à ${euros(tjm)}` : ''
  const lines: { label: string; value: (p: CafPoint) => string; strong?: boolean }[] = [
    { label: 'Chiffre d’affaires', value: (p) => euros(p.revenue) },
    { label: 'Rémunération nette', value: (p) => euros(p.remuneration) },
    { label: `Impôt sur les revenus ${year}`, value: (p) => `− ${euros(p.tax)}` },
    { label: `Allocations ${allowanceYear} (par an)`, value: (p) => `+ ${euros(p.allowances)}` },
    { label: 'Revenu du foyer', value: (p) => euros(p.net), strong: true },
    { label: 'Écart avec le plafond', value: diff, strong: true },
  ]
  return (
    <>
      <Title order={5} mt="lg">
        Dépasser le plafond : combien ça rapporte ?
      </Title>
      <Table mt={4} fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th />
            {cols.map((c) => (
              <Table.Th key={c.label} ta="right">
                {c.label}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {lines.map((l) => (
            <Table.Tr key={l.label}>
              <Table.Td fw={l.strong ? 700 : undefined}>{l.label}</Table.Td>
              {cols.map((c) => (
                <Table.Td key={c.label} ta="right" fw={l.strong ? 700 : undefined} style={{ whiteSpace: 'nowrap' }}>
                  {l.value(c.p)}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="sm" mt="xs">
        {t.breakEven === null ? (
          <>
            Le complément dégressif compense : dépasser le plafond ne fait pas baisser le revenu
            du foyer.
          </>
        ) : (
          <>
            Entre <b>{euros(t.ceiling.revenue)}</b> et <b>{euros(t.breakEven)}</b> de chiffre
            d’affaires, le foyer gagne moins qu’au plafond (jusqu’à <b>{euros(loss)}</b> de moins
            par an, à {euros(t.worst.revenue)}). Dépasser n’est rentable qu’au-delà de{' '}
            <b>{euros(t.breakEven)}</b>
            {days(t.breakEven)}.
          </>
        )}
      </Text>
      <Notes mt={4}>
        <Note term="Revenu du foyer">
          rémunération + conjoint − impôt {year} + allocations {allowanceYear}, perçues deux ans plus tard.
        </Note>
        <Note term="Juste au-dessus du plafond">
          le complément dégressif retire 1 € d’allocations par euro de ressources, jusqu’à la moitié du taux plein.
        </Note>
        <Note term="PER perso">baisse l’impôt, pas les ressources retenues par la CAF.</Note>
        <Note term="PER pro">payé par l’EURL, il baisse les deux.</Note>
      </Notes>
    </>
  )
}

function Row({
  label,
  value,
  strong,
  hint,
}: {
  label: ReactNode
  value: ReactNode
  strong?: boolean
  hint?: ReactNode
}) {
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={strong ? 700 : undefined}>
          {label}
        </Text>
        {hint && (
          <Text size="xs" c="dimmed">
            {hint}
          </Text>
        )}
      </Table.Td>
      <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
        <Text size="sm" fw={strong ? 700 : undefined}>
          {value}
        </Text>
      </Table.Td>
    </Table.Tr>
  )
}

/** Barème officiel (impôt, CAF) pas encore publié : celui d'une année antérieure est repris. */
const provisional = (used: number | null, expected: number) =>
  used !== null && used !== expected ? (
    <Tooltip label={`Valeur ${expected} non saisie : celle de ${used} est reprise`}>
      <Badge size="xs" color="orange" variant="light" ml={6}>
        {used}
      </Badge>
    </Tooltip>
  ) : null

const ALLOWANCES_MISSING = {
  INCOME_YEAR: (y: number) =>
    `Foyer, charges ou cotisations ${y} non saisis : les allocations dépendent des revenus de ${y}`,
  CEILINGS: () => 'Allocations familiales à saisir dans les paramètres',
  AMOUNT: () => 'Montant mensuel à taux plein à saisir dans les paramètres',
  TAX: () => 'Barème de l’impôt à saisir (abattement pour frais professionnels)',
}
const TIERS = ['taux plein', 'moitié', 'quart']

/** Allocations familiales perçues dans l'année, calculées sur les ressources de N − 2. */
function AllowancesRow({ s }: { s: FinanceSummary }) {
  const a = s.allowances
  if (!a.available) {
    return (
      <Row
        label="Allocations familiales"
        value={<Text span c="dimmed" size="sm">N/A</Text>}
        hint={ALLOWANCES_MISSING[a.reason](a.incomeYear)}
      />
    )
  }
  return (
    <Row
      label={<>Allocations familiales{provisional(a.ceilingsYear, s.year)}</>}
      value={`+ ${euros(a.annual)}`}
      hint={
        a.tier === null
          ? `Moins de 2 enfants à charge : pas d’allocations`
          : `${euros(a.monthly)} par mois (${TIERS[a.tier]}` +
            (a.supplement ? `, complément dégressif ${euros(a.supplement)}` : '') +
            `), ressources ${a.incomeYear} : ${euros(a.resources!)}`
      }
    />
  )
}

const NA = (
  <Text span c="dimmed" size="sm">
    N/A
  </Text>
)

function IncomeCard({ s }: { s: FinanceSummary }) {
  const miss = (k: FinanceSummary['missing'][number]) => s.missing.includes(k)
  // Sans charges ni cotisations de l'année, rien après la marge n'est calculable.
  const pay = !miss('CHARGES') && !miss('SOCIAL')
  const household = pay && !!s.household
  const net = household && !!s.tax
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Revenus {s.year}
      </Title>
      <Table>
        <Table.Tbody>
          <Row
            label="Chiffre d’affaires HT"
            value={euros(s.revenue.total)}
            strong
            hint={`${decimal(s.revenue.done.days)} jours faits, ${decimal(s.revenue.planned.days)} prévus`}
          />
          {s.selfEmployed ? (
            <Row
              label="Bénéfice imposable (entreprise individuelle)"
              value={euros(s.remuneration)}
              strong
              hint="Déclaré dans le foyer, sans abattement de 10 % : remplace la rémunération calculée"
            />
          ) : (
          <>
          <Row
            label="Charges de la société"
            value={miss('CHARGES') ? NA : `− ${euros(s.charges.total)}`}
            hint={
              miss('CHARGES')
                ? `Charges ${s.year} non saisies`
                : s.charges.items
                    .map((c) =>
                      c.share && c.share < 100
                        ? `${c.label} ${euros((c.amount * c.share) / 100)} (${c.share} %)`
                        : `${c.label} ${euros(c.amount)}`,
                    )
                    .join(' · ')
            }
          />
          <Row label="Marge" value={miss('CHARGES') ? NA : euros(s.margin)} strong />
          {s.retained > 0 && (
            <Row
              label={`Bénéfice laissé dans la société`}
              value={`− ${euros(s.retained)}`}
              hint={
                s.taxRegime === 'IR'
                  ? `Non versé mais imposé chez toi (barème, sans abattement), avec ${euros(s.quotaLevies)} de prélèvements sociaux payés par le foyer ; il reste dans la société`
                  : `Non versé : impôt sur les sociétés ${euros(s.corporateTax)}, trésorerie ${euros(s.treasury)}`
              }
            />
          )}
          <Row
            label="Cotisations sociales"
            value={pay ? `− ${euros(s.contributions)}` : NA}
            hint={
              miss('SOCIAL')
                ? `Taux ${s.year} non saisi`
                : `${percent(s.social.rate, 1)} de la rémunération nette`
            }
          />
          {s.companyPer > 0 && (
            <Row
              label="PER pro payé par l’EURL"
              value={`− ${euros(s.companyPer)}`}
              hint="Pris sur ta rémunération et déduit de tes revenus professionnels (154 bis) : hors impôt et ressources CAF"
            />
          )}
          <Row
            label={
              s.taxRegime === 'IR' && s.legalForm === 'EURL'
                ? 'Bénéfice imposable (EURL à l’IR, sans abattement de 10 %)'
                : 'Rémunération nette (avant impôt)'
            }
            value={pay ? euros(s.remuneration) : NA}
            strong
            hint={
              pay && s.companyLifeInsurance > 0
                ? `Dont ${euros(s.companyLifeInsurance)} d’assurance vie payée par l’EURL (imposable, versée à l’assureur) : ${euros(s.remunerationPaid)} sur ton compte`
                : undefined
            }
          />
          </>
          )}
          {s.dividends && (
            <Row
              label="Dividendes, nets de prélèvements sociaux"
              value={`+ ${euros(s.dividends.net)}`}
              hint={
                `${euros(s.dividends.gross)} bruts, ${euros(s.dividends.socialLevies)} de prélèvements sociaux` +
                (s.dividends.excess > 0.5
                  ? ` ; ${euros(s.dividends.excess)} au-delà du seuil de ${euros(s.dividends.threshold ?? 0)}, cotisations TNS ${euros(s.dividends.contributions)} payées par l’EURL`
                  : '') +
                (s.dividends.progressive ? ' ; imposés au barème' : ' ; prélèvement forfaitaire de 12,8 % dans l’impôt')
              }
            />
          )}
          {s.quotaShare > 0 && (
            <Row
              label="Prélèvements sociaux sur le bénéfice laissé"
              value={`− ${euros(s.quotaLevies)}`}
              hint={`SASU à l’IR : ${euros(s.quotaShare)} imposés chez toi, payés par le foyer`}
            />
          )}
          <Row
            label="Revenus du conjoint"
            value={s.household ? `+ ${euros(s.partnerIncome)}` : NA}
            hint={s.household ? undefined : `Foyer ${s.year} non saisi`}
          />
          <Row label="Revenu du foyer avant impôt" value={household ? euros(s.householdIncome) : NA} strong />
          <Row
            label="Revenu net imposable"
            value={net ? euros(s.tax!.taxable) : NA}
            strong
            hint={
              net && s.tax
                ? `Après l’abattement de 10 % pour frais (${euros(s.tax.allowance)})` +
                  (s.household!.perSelf + s.household!.perPartner
                    ? ` et les versements PER perso (${euros(s.household!.perSelf + s.household!.perPartner)})`
                    : '') +
                  ` : ligne « Revenu imposable » de l’avis d’impôt ${s.year + 1}`
                : undefined
            }
          />
          <Row
            label={
              <>
                Impôt sur les revenus {s.year}
                {s.tax && provisional(s.tax.year, s.year)}
                <Text span size="xs" c="dimmed" display="block">
                  à comparer à l’avis d’impôt {s.year + 1}, pas à l’avis {s.year}
                </Text>
              </>
            }
            value={net ? `− ${euros(s.tax!.amount)}` : NA}
            hint={
              net && s.tax
                ? `${decimal(s.household!.taxParts)} parts` +
                  (s.tax.decote ? `, décote ${euros(s.tax.decote)} sur ${euros(s.tax.beforeDecote)}` : '') +
                  (s.tax.reductions
                    ? `, réductions ${euros(s.tax.reductions)} sur ${euros(s.tax.beforeReductions)}`
                    : '') +
                  (s.tax.dividendFlatTax ? `, dont ${euros(s.tax.dividendFlatTax)} de prélèvement forfaitaire sur les dividendes` : '')
                : miss('TAX')
                  ? `Barème des revenus ${s.year} non saisi`
                  : 'Foyer, charges et cotisations nécessaires'
            }
          />
          <AllowancesRow s={s} />
          <Row label="Revenu net du foyer" value={net ? euros(s.net) : NA} strong />
        </Table.Tbody>
      </Table>
    </Card>
  )
}

const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

/** Le mois type : du chiffre d’affaires au revenu net du foyer, puis l’épargne libre. */
function PlanCard({ s }: { s: FinanceSummary }) {
  const [goals] = useGoals()
  // Versements ajustés au seuil de trésorerie de la page Trésorerie (pas de découvert).
  const floorOn = !s.selfEmployed
  const { data: cash } = useCashFlow(s.year, floorOn)
  const c = floorOn && cash?.available ? cash : null
  // Mois écoulés figés (année en cours) : le mois type devient celui des mois restants, le
  // reste de l'année moins ce qui est déjà passé.
  const closed = c ? c.frozenMonth : (s.household?.frozen?.month ?? 0)
  const restMode = closed > 0 && closed < 12
  const upcoming = (m: { month: number }) => m.month > (restMode ? closed : 0)
  const adjusted =
    c && c.months.some((m) => upcoming(m) && m.active && Math.abs(m.pay - m.previousPay - c.basePay) >= 0.5)
      ? c
      : null
  const miss = (k: FinanceSummary['missing'][number]) => s.missing.includes(k)
  const pay = s.selfEmployed || (!miss('CHARGES') && !miss('SOCIAL'))
  const net = pay && !!s.household && !!s.tax
  const h = s.household
  // Le PER pro payé par l'EURL ne sort pas du foyer : seuls les versements personnels se déduisent.
  const personal = h ? h.perSelf + h.perPartner : 0
  // Montants du mois arrondis à l'euro, pour que chaque sous-total soit la somme des lignes
  // affichées : les cotisations absorbent l'écart d'arrondi de la rémunération.
  const r = (x: number) => Math.round(x / 12)
  // PER perso des mois restants : le total moins les mois figés, réparti sur les autres.
  const personalFrozen = restMode && h?.frozen ? h.frozen.perPersonal.reduce((t, x) => t + x, 0) : null
  const mo = {
    margin: r(s.margin),
    retained: r(s.retained),
    companyPer: restMode && c ? Math.round(c.basePer) : r(s.companyPer),
    lifeInsurance: r(s.companyLifeInsurance),
    pay: restMode && c ? Math.round(c.basePay) : r(s.remunerationPaid),
    partner: r(s.partnerIncome),
    tax: r(s.tax?.amount ?? 0),
    allowances: r(s.allowances.available ? s.allowances.annual : 0),
    personal:
      personalFrozen === null ? r(personal) : Math.round(Math.max(0, personal - personalFrozen) / (12 - closed)),
  }
  // Mois restants : les cotisations de la Trésorerie, et ce qui reste de la marge est laissé
  // dans l'EURL (rattrape ce qui a été versé en plus les mois écoulés).
  if (restMode && c && !miss('CHARGES'))
    mo.retained = mo.margin - Math.round(c.baseContributions) - mo.companyPer - mo.lifeInsurance - mo.pay
  const contributions = s.selfEmployed || miss('CHARGES')
    ? r(s.contributions)
    : mo.margin - mo.retained - mo.companyPer - mo.lifeInsurance - mo.pay
  const past = restMode && c ? c.months.filter((m) => !upcoming(m)) : []
  const pastPay = past.reduce((t, m) => t + m.pay - m.previousPay, 0)
  const pastPer = past.reduce((t, m) => t + m.companyPer, 0)
  const left = mo.pay + mo.partner - mo.tax + mo.allowances - mo.personal
  const toTreasury = (
    <Anchor component={Link} to="/finances/tresorerie" size="xs">
      Trésorerie
    </Anchor>
  )
  const need = goals.needOn ? goals.need : 0
  const toOptimization = (
    <Anchor component={Link} to="/finances/optimisation" size="xs">
      Optimisation
    </Anchor>
  )
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        {!restMode ? 'Chaque mois' : closed === 11 ? 'En décembre' : `Chaque mois, de ${MONTHS[closed].toLowerCase()} à décembre`}
      </Title>
      {restMode && (
        <Text size="sm" c="dimmed" mb="xs">
          {closed === 1 ? 'Janvier est écoulé' : `Janvier à ${MONTHS[closed - 1].toLowerCase()} sont écoulés`}
          {c && (
            <>
              {' '}
              : {euros(pastPay)} versés
              {pastPer > 0.5 && <>, {euros(pastPer)} de PER pro</>}
            </>
          )}
          . Ces mois sont figés ; les montants ci-dessous {closed === 11 ? 'portent' : 'répartissent'} ce qui reste de
          l’année sur {closed === 11 ? 'le dernier mois' : `les ${12 - closed} mois restants`}, pour tenir le plan de l’année.
        </Text>
      )}
      <Table>
        <Table.Tbody>
          {s.selfEmployed ? (
            <Row
              label="Bénéfice (entreprise individuelle)"
              value={euros(mo.pay)}
              strong
              hint="Déclaré dans le foyer, sans abattement de 10 %"
            />
          ) : (
            <>
              <Row
                label="Marge de l’EURL, lissée"
                value={miss('CHARGES') ? NA : euros(mo.margin)}
                strong
                hint={
                  miss('CHARGES')
                    ? `Charges ${s.year} non saisies`
                    : 'Chiffre d’affaires moins charges sur l’année, divisé par 12 : la même somme chaque mois, quel que soit le nombre de jours travaillés'
                }
              />
              {(restMode ? mo.retained !== 0 : s.retained > 0) && (
                <Row
                  label="Laissé dans l’EURL"
                  value={mo.retained < 0 ? `+ ${euros(-mo.retained)}` : `− ${euros(mo.retained)}`}
                  hint={
                    <>
                      Réserve pour l’intercontrat, à ne pas prélever une année travaillée (ressources CAF)
                      {s.corporateTax > 0 && (
                        <>
                          , et de quoi payer l’impôt sur les sociétés {s.year} ({euros(s.corporateTax)}) :
                          acomptes trimestriels s’il y a lieu et solde le 15 mai {s.year + 1}, mois par mois
                          dans {toTreasury}
                        </>
                      )}
                    </>
                  }
                />
              )}
              <Row
                label="Cotisations sociales"
                value={pay ? `− ${euros(contributions)}` : NA}
                hint={miss('SOCIAL') ? `Taux ${s.year} non saisi` : 'Prélevées par l’URSSAF'}
              />
              {s.companyPer > 0 && (
                <Row
                  label="PER pro payé par l’EURL"
                  value={`− ${euros(mo.companyPer)}`}
                  hint="Pris sur ta rémunération, bloqué jusqu’à la retraite"
                />
              )}
              {s.companyLifeInsurance > 0 && (
                <Row
                  label="Assurance vie payée par l’EURL"
                  value={`− ${euros(mo.lifeInsurance)}`}
                  hint="Prise sur ta rémunération, versée à l’assureur : imposable et comptée pour la CAF"
                />
              )}
              <Row
                label="À te verser par l’EURL"
                value={pay ? euros(mo.pay) : NA}
                strong
                hint={
                  adjusted
                    ? 'En moyenne : le montant de chaque mois est ajusté pour la trésorerie, ci-dessous'
                    : 'Virement mensuel vers ton compte, avant impôt sur le revenu'
                }
              />
              {adjusted && (
                <Row
                  label="Versements ajustés, mois par mois"
                  value=""
                  hint={
                    <>
                      {adjusted.months
                        .filter((m) => upcoming(m) && m.active)
                        .map((m) => `${SHORT_MONTHS[m.month - 1]} ${euros(m.pay - m.previousPay)}`)
                        .join(' · ')}
                      {adjusted.payDeferred > 0.5 && ` · ${euros(adjusted.payDeferred)} versés début ${s.year + 1}`}
                      . Pour garder au moins {euros(adjusted.floor)} sur le compte de
                      l’EURL : voir {toTreasury}.
                    </>
                  }
                />
              )}
            </>
          )}
          <Row
            label="Revenus du conjoint"
            value={h ? `+ ${euros(mo.partner)}` : NA}
            hint={h ? undefined : `Foyer ${s.year} non saisi`}
          />
          <Row
            label={
              <>
                Impôt sur le revenu
                {s.tax && provisional(s.tax.year, s.year)}
              </>
            }
            value={net ? `− ${euros(mo.tax)}` : NA}
            hint={net ? `Impôt sur les revenus ${s.year}, réparti sur 12 mois` : undefined}
          />
          <Row
            label="Allocations familiales"
            value={s.allowances.available ? `+ ${euros(mo.allowances)}` : NA}
            hint={s.allowances.available ? undefined : ALLOWANCES_MISSING[s.allowances.reason](s.allowances.incomeYear)}
          />
          {personal > 0 && (
            <Row
              label="Versements PER perso"
              value={`− ${euros(mo.personal)}`}
              hint={
              personalFrozen === null
                ? `Depuis vos comptes : toi ${euros(h!.perSelf / 12)} · conjoint ${euros(h!.perPartner / 12)}, bloqués jusqu’à la retraite`
                : `Depuis vos comptes : ${euros(personal)} sur l’année, dont ${euros(personalFrozen)} les mois écoulés ; bloqués jusqu’à la retraite`
            }
            />
          )}
          <Row
            label={personal > 0 ? 'Revenu net du foyer, PER perso déduit' : 'Revenu net du foyer'}
            value={net ? euros(left) : NA}
            strong
            hint="Ce qui reste au foyer chaque mois pour vivre et épargner"
          />
          {need > 0 ? (
            <>
              <Row label="Revenu nécessaire pour vivre" value={`− ${euros(need)}`} hint={<>Fixé dans {toOptimization}</>} />
              <Row
                label="Épargne libre à constituer"
                value={net ? euros(Math.max(0, left - need)) : NA}
                strong
                hint={
                  net && left < need ? (
                    <Text span size="xs" c="orange">
                      Il manque {euros(need - left)} par mois pour atteindre le revenu nécessaire
                    </Text>
                  ) : (
                    'Assurance vie, livrets : disponible à tout moment'
                  )
                }
              />
            </>
          ) : (
            <Row
              label="Épargne libre à constituer"
              value="—"
              hint={<>Fixe le revenu nécessaire pour vivre dans {toOptimization} pour la calculer</>}
            />
          )}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed" mt="xs">
        D’après le foyer et l’entreprise {s.year} : pour changer le PER ou le bénéfice laissé dans l’EURL, applique un
        scénario depuis {toOptimization}.
      </Text>
    </Card>
  )
}

function MonthsCard({ s }: { s: FinanceSummary }) {
  const current = s.today.startsWith(String(s.year)) ? Number(s.today.slice(5, 7)) : null
  return (
    <Card withBorder>
      <Title order={4} mb="xs">
        Chiffre d’affaires par mois
      </Title>
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Mois</Table.Th>
            <Table.Th ta="right">Jours</Table.Th>
            <Table.Th ta="right">CA HT</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {s.revenue.months.map((m) => (
            <Table.Tr key={m.month} fw={m.month === current ? 700 : undefined}>
              <Table.Td>
                <Anchor
                  component={Link}
                  to={`/finances/calendrier#mois-${m.month}`}
                  size="sm"
                  c="inherit"
                >
                  {MONTHS[m.month - 1]}
                </Anchor>
              </Table.Td>
              <Table.Td ta="right">{m.days ? decimal(m.days) : '—'}</Table.Td>
              <Table.Td ta="right">{m.revenue ? euros(m.revenue) : '—'}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Card>
  )
}

export type SummaryView = 'month' | 'year' | 'caf'

const VIEW_TITLE: Record<SummaryView, string> = {
  month: 'Synthèse mensuelle',
  year: 'Synthèse annuelle',
  caf: 'Plafond CAF',
}

/** Synthèse des finances de l'année choisie : le mois type, l'année détaillée ou le plafond CAF. */
export function FinanceSummaryPage({ view }: { view: SummaryView }) {
  const [year] = useYear()
  const { data, isPending, isError, error } = useFinanceSummary(year)

  return (
    <Stack>
      <Title order={2}>
        {VIEW_TITLE[view]} {year}
      </Title>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <>
          {data.missing.length > 0 && (
            <Alert color="orange" icon={<IconInfoCircle />}>
              Valeurs {year} non saisies : {data.missing.map((k) => MISSING_LABEL[k]).join(', ')}.
              Rien n’est repris d’une autre année : les montants qui en dépendent restent à N/A.{' '}
              {toParameters}
            </Alert>
          )}
          {view === 'month' && <PlanCard s={data} />}
          {view === 'year' && (
            <>
              <SimpleGrid cols={{ base: 1, md: 2 }}>
                <IncomeCard s={data} />
                <MonthsCard s={data} />
              </SimpleGrid>
              <Notes>
                <Note term="Jours prévus">
                  jours ouvrés des missions, hors congés saisis dans le{' '}
                  <Anchor component={Link} to="/finances/calendrier" size="xs">
                    calendrier
                  </Anchor>
                  .
                </Note>
                <Note term="Marge">
                  hors bénéfice laissé dans l’EURL (entreprise), toute la marge est versée en rémunération, sans
                  dividendes.
                </Note>
              </Notes>
            </>
          )}
          {view === 'caf' && <CafCard s={data} />}
        </>
      )}
    </Stack>
  )
}
