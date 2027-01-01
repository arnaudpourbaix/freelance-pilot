import { notifications } from '@mantine/notifications'
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api.ts'
import type { Day, Ref } from './types.ts'

export type Mission = {
  id: number
  company: Ref
  tjm: number
  startDate: Day
  endDate: Day | null
  role: string | null
  clientSigner: string | null
  notes: string | null
  /** Délai de paiement en jours, après une facture émise le 1er du mois suivant. */
  paymentDays: number
}
export type MissionInput = Omit<Mission, 'id' | 'company'> & { companyId: number }

export type CalendarDay = {
  date: Day
  weekend: boolean
  holiday: string | null
  missionId: number | null
  presence: number
  /** Saisie à la main (exception à la règle par défaut). */
  saved: boolean
}

/**
 * Présence suivante au clic. Jour ouvré : travaillé → congé → demi-journée → travaillé.
 * Week-end ou férié (non travaillé par défaut) : 0 → travaillé → demi-journée → 0.
 */
export function nextPresence(d: Pick<CalendarDay, 'presence'>) {
  if (d.presence === 1) return 0
  if (d.presence === 0.5) return 1
  return 0.5
}

/** Jour cliquable : jour ouvré d'une mission (ni week-end ni férié ; le lundi de Pentecôte l'est). */
export const isWorkable = (d: Pick<CalendarDay, 'missionId' | 'weekend' | 'holiday'>) =>
  !!d.missionId && !d.weekend && !d.holiday

export type LegalForm = 'EURL' | 'SASU'
/** Régime fiscal de la société : IS, ou IR (bénéfice imposé chez l'associé). */
export type TaxRegime = 'IS' | 'IR'

/** Dividendes de l'année et ce qu'ils coûtent (synthèse). */
export type Dividends = {
  gross: number
  /** EURL : montant jusqu'auquel ils échappent aux cotisations TNS ; null en SASU. */
  threshold: number | null
  /** EURL : part au-delà du seuil, soumise aux cotisations TNS. */
  excess: number
  socialLevies: number
  /** Cotisations TNS sur excess, payées par la société. */
  contributions: number
  /** Acompte d'impôt de 12,8 % retenu au versement. */
  withheld: number
  /** Impôt forfaitaire de 12,8 % ; 0 au barème. */
  flatTax: number
  taxable: number
  deductible: number
  cafResources: number
  /** Versé sur ton compte : brut − prélèvements sociaux − acompte. */
  received: number
  /** Brut − prélèvements sociaux, avant impôt. */
  net: number
  progressive: boolean
}

export type Household = {
  year: number
  couple: boolean
  taxParts: number
  cafChildren: number
  /** Salaire net imposable annuel du conjoint : impôt et CAF. */
  partnerIncome: number
  /** Net à payer avant impôt annuel du conjoint : rentrées du foyer. Null : pas encore saisi. */
  partnerNet: number | null
  /** PER déductible, « montant retenu » : gérant (6NS) et conjoint (6NT). */
  perSelf: number
  perPartner: number
  /** Entreprise individuelle : bénéfice imposable déclaré ; null : EURL à l'IS. */
  selfEmployedIncome: number | null
  /** Réductions et crédits d'impôt (dons, scolarité…). */
  taxReductions: number
  /** Plafonds PER disponibles, toi et conjoint (avis d'impôt de l'année) ; null : inconnu. */
  perCeiling: number | null
  perCeilingPartner: number | null
  /** EURL : PER pro payé par la société (154 bis), à part de perSelf (6NS). */
  perCompany: number
  /** EURL : assurance vie à ton nom payée par la société, par an (rémunération, pas une charge). */
  companyLifeInsurance: number
  /** Épargne programmée chaque mois (assurances vie…), hors PER perso, en euros par mois. */
  scheduledSavings: number
  /** Versements vers les livrets, de janvier à décembre ; null : aucun. Épargne programmée. */
  savingsTransfers: number[] | null
  /** EURL : bénéfice laissé dans la société (avant IS), non versé. */
  retainedProfit: number
  /** EURL : solde du compte de la société au 1er janvier ; null : inconnu. */
  openingCash: number | null
  /** EURL : réserve de sécurité du compte, et rémunération minimale d'un mois (null : calculée). */
  cashFloor: number
  minPay: number | null
  /** Première année : mois d'ouverture du compte de l'EURL ; null : toute l'année. */
  accountOpenMonth: number | null
  /** Rémunération versée chaque mois, de janvier à décembre (null : calculée) ; null : aucune. */
  payments: (number | null)[] | null
  /** EURL : PER pro payé chaque mois, de janvier à décembre (null : calculé) ; null : aucun. */
  companyPerPayments?: (number | null)[] | null
  /** EURL : assurance vie payée chaque mois, de janvier à décembre (null : calculée) ; null : aucune. */
  companyLifeInsurancePayments?: (number | null)[] | null
  /** Forme de la société (sans objet en entreprise individuelle). */
  legalForm?: LegalForm
  /** Régime fiscal de la société. */
  taxRegime?: TaxRegime
  /** EURL : capital social et primes d'émission, et compte courant d'associé moyen de l'année. */
  shareCapital?: number
  currentAccount?: number
  /** Dividendes bruts versés chaque mois, de janvier à décembre (null : rien) ; null : aucun. */
  dividends?: (number | null)[] | null
  /** Dividendes imposés au barème (abattement de 40 %) plutôt qu'au prélèvement forfaitaire. */
  dividendsProgressive?: boolean
  /** Mois écoulés figés (calculés par le serveur, jamais envoyés). */
  frozen?: FrozenMonths | null
}

/**
 * Montants des mois 1 à month, figés quand ils se sont clos : rémunération, PER pro,
 * cotisations (hors régularisation) et PER perso. Une réoptimisation ne les change plus.
 */
export type FrozenMonths = {
  month: number
  pay: number[]
  companyPer: number[]
  contributions: number[]
  perPersonal: number[]
}

export type TaxValue = {
  brackets: { from: number; rate: number }[]
  halfPartCap: number
  decote: { single: number; couple: number; rate: number }
  allowance: { rate: number; min: number; max: number }
}
/** Plafonds pour 2 enfants, majoration par enfant en plus, allocations du foyer au taux plein. */
export type CafValue = {
  tier1: number
  tier2: number
  perExtraChild: number
  monthly: number | null
}
export type Triple = [number, number, number]
/**
 * debits : prélèvements URSSAF de janvier à décembre ; absents : cotisations lissées.
 * created, acre : création de la société et aide à la création, pour l'estimation du taux.
 */
export type SocialValue = { rate: number; debits?: number[] | null; created?: Day | null; acre?: boolean }
/** Charge : montant annuel, payé en une fois le mois indiqué, sinon par douzièmes. */
/**
 * months : montant de chaque mois, de janvier à décembre (amount en est la somme).
 * recurring : reprise d'une année sur l'autre (abonnement, cotisation) ; absent : oui.
 * vat : facturée avec TVA (20 %), donc prélevée TTC sur le compte pro ; absent : non.
 * share : part de la dépense prise en charge par l'EURL, en % ; amount et months sont le montant
 * facturé, prélevé en entier sur le compte pro. Absent : 100.
 * actual : au réel ; les mois couverts par le relevé pro prennent ses opérations (fait par l'API).
 */
export type Charge = {
  label: string
  amount: number
  month?: number | null
  months?: number[] | null
  recurring?: boolean
  vat?: boolean
  share?: number
  actual?: boolean
}
export type ChargesValue = { items: Charge[] }

export type ParameterValues = {
  TAX: TaxValue
  CAF: CafValue
  SOCIAL: SocialValue
  CHARGES: ChargesValue
}
export type ParameterKey = keyof ParameterValues

export type ParameterInfo<K extends ParameterKey = ParameterKey> = {
  key: K
  label: string
  yearOf: 'income' | 'application'
  expectedYear: number
  years: { year: number; value: ParameterValues[K]; updatedAt: string }[]
}

export type FinanceParameters = {
  parameters: ParameterInfo[]
  households: Household[]
  householdExpectedYear: number
}

export type CafStatus = 'OK' | 'NEAR' | 'EXCEEDED'

export type FinanceSummary = {
  year: number
  today: Day
  revenue: {
    total: number
    done: { days: number; revenue: number }
    planned: { days: number; revenue: number }
    months: { month: number; days: number; revenue: number }[]
  }
  charges: { year: number | null; items: Charge[]; total: number }
  social: { year: number | null; rate: number }
  margin: number
  /** Bénéfice laissé dans l'EURL, son IS et la trésorerie qui reste. */
  retained: number
  corporateTax: number
  treasury: number
  contributions: number
  /** PER payé par l'EURL, pris sur la rémunération ; 0 sinon. */
  companyPer: number
  /** Assurance vie payée par l'EURL, comprise dans remuneration ; 0 sinon. */
  companyLifeInsurance: number
  /** Rémunération nette imposable (assurance vie payée par l'EURL comprise). */
  remuneration: number
  /** Versée sur ton compte : remuneration moins l'assurance vie payée par l'EURL. */
  remunerationPaid: number
  /** Année en entreprise individuelle : remuneration est le bénéfice déclaré. */
  selfEmployed: boolean
  /** Forme de la société ; null en entreprise individuelle. */
  legalForm: LegalForm | null
  /** Régime fiscal de la société ; null en entreprise individuelle. */
  taxRegime: TaxRegime | null
  /** SASU à l'IR : bénéfice laissé imposé chez toi, et ses prélèvements sociaux. */
  quotaShare: number
  quotaLevies: number
  /** Dividendes versés dans l'année ; null : aucun. */
  dividends: Dividends | null
  household: Household | null
  /**
   * Épargne du foyer versée chaque mois : réel des relevés, sinon prévu ; actual : comptes suivis
   * d'après les opérations classées en épargne.
   */
  saved: Record<'savings' | 'lifeInsurance' | 'per', number[]> & { actual: ('savings' | 'lifeInsurance' | 'per')[] }
  /** Valeurs de l'année non saisies : rien n'est repris d'une autre année. */
  missing: ('CHARGES' | 'SOCIAL' | 'HOUSEHOLD' | 'TAX')[]
  partnerIncome: number
  /** Net à payer avant impôt du conjoint (le net imposable s'il n'est pas saisi). */
  partnerNet: number
  householdIncome: number
  tax: {
    year: number
    allowance: number
    taxable: number
    beforeDecote: number
    decote: number
    beforeReductions: number
    reductions: number
    /** Impôt forfaitaire de 12,8 % sur les dividendes, compris dans amount. */
    dividendFlatTax: number
    amount: number
  } | null
  /** Allocations familiales perçues dans l'année, d'après les ressources de N − 2. */
  allowances:
    | {
        incomeYear: number
        available: false
        reason: 'INCOME_YEAR' | 'CEILINGS' | 'AMOUNT' | 'TAX'
      }
    | {
        incomeYear: number
        available: true
        ceilingsYear: number
        children: number
        resources: number | null
        tier: number | null
        monthly: number
        supplement: number
        annual: number
      }
  net: number
  netMonthly: number
  caf:
    | {
        allowanceYear: number
        available: false
        reason: 'PAY' | 'HOUSEHOLD' | 'CEILINGS' | 'CHILDREN' | 'TAX'
      }
    | {
        allowanceYear: number
        available: true
        ceilingsYear: number
        children: number
        tier1: number
        tier2: number
        resources: number
        ratio: number
        status: CafStatus
        tier: number
        revenueMargin: number | null
        tjm: number | null
        daysMargin: number | null
        amounts: { year: number; monthly: Triple } | null
        /** Montant mensuel attendu, complément dégressif compris. */
        monthly: number | null
        supplement: number | null
        /** Bilan pour le foyer de dépasser le premier plafond (EURL uniquement). */
        tradeoff: {
          ceiling: CafPoint
          worst: CafPoint
          current: CafPoint
          /** Chiffre d'affaires à partir duquel dépasser redevient rentable. */
          breakEven: number | null
        } | null
      }
}

/** Revenu du foyer pour un chiffre d'affaires, allocations de N + 2 comprises. */
export type CafPoint = {
  revenue: number
  remuneration: number
  tax: number
  allowances: number
  net: number
}

export type Cra = {
  month: string
  consultant: string | null
  mission: Mission
  days: Omit<CalendarDay, 'missionId'>[]
  total: number
  amount: number
}

const KEY = ['finance']
const DAY_MUTATION = ['finance', 'day']

/** 12 345 € (sans décimales). */
export const euros = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`

/** 0,46 → 46 % */
export const percent = (rate: number, digits = 0) =>
  `${(rate * 100).toLocaleString('fr-FR', { maximumFractionDigits: digits })} %`

/** 4.5 → « 4,5 » */
export const decimal = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

export const MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
]

export const useFinanceSummary = (year: number) =>
  useQuery({
    queryKey: [...KEY, 'summary', year],
    queryFn: () => api.get<FinanceSummary>(`/finance/summary?year=${year}`),
  })

/** Taux de cotisations estimé par le modèle de l'URSSAF, face au taux saisi (null : non saisi). */
export type SocialRate = { year: number; entered: number | null; created: Day | null; acre: boolean } & (
  | { available: false; reason: 'UNSUPPORTED' | 'NO_CHARGES' | 'NO_PAY' | 'MODEL' }
  | {
      available: true
      rate: number
      contributions: number
      /** Rémunération nette, PER payé par l'EURL compris. */
      pay: number
      /** Année des barèmes : avant « year » tant que le modèle n'a pas ceux de l'année. */
      scaleYear: number
      /** Cotisations en plus (ou en moins) avec le taux estimé. */
      difference: number | null
      /** Écart d'un demi-point ou plus. */
      off: boolean
    }
)

export const useSocialRate = (year: number) =>
  useQuery({
    queryKey: [...KEY, 'social-rate', year],
    queryFn: () => api.get<SocialRate>(`/finance/social-rate?year=${year}`),
  })

/** Comptes du foyer d'une année : soldes au 1er janvier ; null : non saisi. */
export type Savings = {
  year: number
  checking: number | null
  savings: number | null
  lifeInsurance: number | null
  per: number | null
}

export const useSavings = (year: number) =>
  useQuery({
    queryKey: [...KEY, 'savings', year],
    queryFn: () => api.get<{ current: Savings; previous: Savings }>(`/finance/savings?year=${year}`),
  })

export function useSaveSavings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ year, ...body }: Savings) => api.put<Savings>(`/finance/savings/${year}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...KEY, 'savings'] }),
  })
}

export type CashMonth = {
  month: number
  receipts: number
  /** Les mêmes, par mois de travail payé. */
  receiptsFrom: { year: number; month: number; amount: number }[]
  charges: number
  pay: number
  /** Part de pay qui solde la rémunération de l'année précédente. */
  previousPay: number
  /** Rémunération saisie (versement réel), pas calculée. */
  payEntered: boolean
  /** Mois écoulé figé : ses montants ne changent plus quand l'année est réoptimisée. */
  frozen: boolean
  /** PER pro saisi (versement réel), pas calculé. */
  companyPerEntered: boolean
  /** Assurance vie payée par l'EURL saisie (versement réel), pas calculée. */
  companyLifeInsuranceEntered: boolean
  /** Compte ouvert ce mois-là. */
  active: boolean
  companyPer: number
  companyLifeInsurance: number
  /** Dividendes bruts sortis du compte de la société. */
  dividends: number
  /** Dividendes arrivés sur ton compte : brut − prélèvements sociaux − acompte d'impôt. */
  dividendsReceived: number
  contributions: number
  corporateTax: number
  flow: number
  balance: number
}

export type CashFlow =
  | { year: number; available: false; reason: 'SELF_EMPLOYED' | 'PAY' }
  | {
      year: number
      available: true
      openingCash: number | null
      /** Solde de départ saisi, ou repris du 31 décembre de l'année précédente simulée. */
      openingSource: 'entered' | 'previous' | null
      /** Réserve de sécurité du compte (entreprise). */
      floor: number
      /** Rémunération minimale du mois : forcée avec l'entreprise, ou d'après le nécessaire. */
      minPay: number
      minPaySource: 'entered' | 'need' | null
      need: Need
      /** Rémunération d'un mois ni saisi ni figé, avant ajustement : le reste de l'année réparti. */
      basePay: number
      /** PER pro et cotisations (hors régularisation) d'un mois ni saisi ni figé. */
      basePer: number
      baseContributions: number
      /** Mois écoulés figés : janvier à ce mois ; 0 : aucun. */
      frozenMonth: number
      /** Première année : mois d'ouverture du compte ; null : toute l'année. */
      accountOpenMonth: number | null
      /** Rémunération de l'année non versée avant le 31 décembre à cause du seuil. */
      payDeferred: number
      /** Rémunération N − 1 restant à verser au 1er janvier ; null : N − 1 pas simulable. */
      previousPay: number | null
      /** Reste de N − 1 encore dû au 31 décembre. */
      previousPayLeft: number
      /** N − 1 en entreprise individuelle : ses factures ne sont pas encaissées par l'EURL. */
      previousSelfEmployed: boolean
      months: CashMonth[]
      closing: number
      lowest: { month: number; balance: number }
      receivables: number
      corporateTax: { current: number; previous: number; beforePrevious: number; due: number }
      /**
       * Cotisations : dues sur la rémunération de l'année, régularisation de N − 1, prélevées ;
       * gap : reste à régulariser en N + 1 (négatif : trop prélevé), avec des prélèvements saisis.
       */
      contributions: { due: number; previous: number; debits: boolean; paid: number; gap: number }
      charges: Charge[]
      /** Factures émises connues (connecteur), par mois travaillé ; vide : tout est estimé. */
      invoices: { year: number; month: number; number: string; issuedOn: Day }[]
    }

/** Trésorerie de l'EURL mois par mois, avec la réserve et le minimum saisis pour l'entreprise. */
/** Trésorerie d'une année, aussi lue par l'alerte du rapprochement (useQueries). */
export const cashFlowQuery = (year: number) =>
  queryOptions({
    queryKey: [...KEY, 'cashflow', year],
    queryFn: () => api.get<CashFlow>(`/finance/cashflow?year=${year}`),
  })

export const useCashFlow = (year: number, enabled = true) => useQuery({ ...cashFlowQuery(year), enabled })

/** Leviers d'un scénario d'optimisation (montants annuels). */
export type Levers = {
  /** PER personnels (6NS, 6NT). */
  perSelf: number
  perPartner: number
  /** EURL : PER pro payé par la société (154 bis). */
  perCompany: number
  retainedProfit: number
  otherReductions: number
  donations: number
  donationsAid: number
  college: number
  highSchool: number
  higherEducation: number
  homeHelp: number
  childcare: number
  childcareKids: number
}

export type Projection = {
  margin: number
  retained: number
  corporateTax: number
  treasury: number
  remuneration: number
  contributions: number
  per: number
  /** PER payé par l'EURL et son plafond (154 bis) ; plafond null si tes versements sont personnels. */
  companyPer: number
  companyPerCeiling: number | null
  /** Assurance vie payée par l'EURL : comprise dans remuneration, mise de côté. */
  companyLifeInsurance: number
  /** Dividendes nets de prélèvements sociaux, avant impôt ; 0 sans dividendes. */
  dividends: number
  /** SASU à l'IR : prélèvements sociaux sur le bénéfice laissé, payés par le foyer. */
  quotaLevies: number
  /** Trésorerie déjà imposée (société à l'IR). */
  treasuryTaxed: boolean
  perDeduction: number
  perOverCeiling: number
  taxable: number
  breaks: {
    donations: number
    schooling: number
    homeHelp: number
    childcare: number
    reductions: number
    credits: number
  }
  reductions: number
  credits: number
  incomeTax: number
  cafResources: number
  /** Allocations de N + 2 par an ; null sans montant à taux plein saisi. */
  allowances: number | null
  spending: number
  /** Disponible de l'année, allocations perçues comprises. */
  available: number
  monthly: number
  wealth: number
}

/** Nécessaire du foyer par mois, et la rémunération minimale qui le couvre. */
export type Need = {
  /** Versements vers les livrets et dépenses hors train de vie de l'année. */
  savingsYear: number
  exceptionalYear: number
  /** Train de vie moyen du Budget (hors dépenses hors train de vie) ; null : budget non tenu. */
  expenses: number | null
  /** Dépenses saisies dans Optimisation, faute de budget ; null : rien. */
  entered: number | null
  /** Épargne programmée vers les assurances vie et les livrets, par mois. */
  scheduled: number
  /** Dépenses + épargne programmée ; null : dépenses inconnues. */
  monthly: number | null
  source: 'budget' | 'entered' | null
  /** Rémunération à verser chaque mois pour le couvrir ; null : foyer ou impôt manquant. */
  minPay: number | null
}

export type Simulation =
  | {
      year: number
      available: false
      missing: ('HOUSEHOLD' | 'TAX' | 'CHARGES' | 'SOCIAL')[]
    }
  | {
      year: number
      available: true
      /** Nécessaire du foyer, épargne programmée comprise. */
      need: Need
      eurl: boolean
      /** PER pro payé par la société (154 bis) : gérant d'EURL seulement. */
      companyPerAllowed: boolean
      /** Société à l'IR : pas d'IS, bénéfice imposé chez toi. */
      ir: boolean
      /** Bénéfice laissé dans la société utile (pas en EURL à l'IR). */
      retainedAllowed: boolean
      /** Dividendes bruts de l'année, les mêmes dans chaque scénario. */
      dividends: number
      revenue: number
      allowanceYear: number
      /** Allocations perçues dans l'année (ressources de N − 2) ; null : non calculables. */
      received: number | null
      ceilingsYear: number | null
      cafTier1: number | null
      perCeiling: number | null
      /** Plafond PER estimé d'après N − 1, faute de plafond saisi ; null sinon. */
      perCeilingEstimate: {
        fromYear: number
        carry: number
        fresh: number
        total: number
        carryKnown: boolean
      } | null
      currentLevers: Levers
      current: Projection
      scenario: Projection
      proposal: {
        goals: Goals
        levers: Levers
        steps: OptimizationStep[]
        projection: Projection
      } | null
      comparison: {
        rates: { payout: number; retirement: number; lock: number }
        needMonthly: number
        /** Ce qui manque chaque mois pendant l'intercontrat (train de vie − conjoint − allocations). */
        reserveGap: number
        /** Réserve d'intercontrat visée (mois × ce qui manque) ; 0 : aucune. */
        reserveTarget: number
        /** Train de vie mensuel sur lequel la durée se compte. */
        reserveLiving: number
        /** Épargne de l'année sur le compte courant et les livrets, hors surplus : livrets − hors train de vie. */
        reserveBase: number
        notes: OptimizationStep[]
        /** Stratégie la plus rentable qui respecte le nécessaire et la réserve ; null : aucune. */
        best: StrategyKey | null
        strategies: Strategy[]
      } | null
    }

export type StrategyKey = 'ALL_PAID' | 'NEED' | 'CAF' | 'BEST'

export type Strategy = {
  key: StrategyKey
  levers: Levers
  projection: Projection
  value: { available: number; allowances: number; per: number; treasury: number; total: number }
  /** Revenu net mensuel du foyer pour vivre. */
  income: number
  /** Épargne personnelle mensuelle (surplus au-delà du nécessaire). */
  savings: number
  /** Réserve d'intercontrat : épargne de l'année sur le compte courant et les livrets ; et sa durée en mois. */
  reserve: number
  reserveMonths: number | null
  /** En complément, hors objectif : la trésorerie de l'EURL une fois reprise, en mois. */
  treasuryMonths: number | null
  enough: boolean
  reserveOk: boolean
  /** Impôt sur le revenu économisé par les versements PER. */
  perSaving: number
  /** Économie d'impôt des derniers euros versés (au plus 1 000) ; null sans versement. */
  perLastAmount: number
  perLastRate: number | null
  /** Sans versement : économie d'impôt qu'auraient les premiers euros (au plus 1 000). */
  perNextAmount: number
  perNextRate: number | null
}

/** Objectifs cochés sur la page Optimisation. */
export type Goals = {
  per: boolean
  caf: boolean
  reserveMonths: number
  needMonthly: number
  /** Taux d'impôt à la reprise de la trésorerie (intercontrat) et à la sortie du PER. */
  payoutRate: number
  retirementRate: number
  /** Coût du blocage du PER face à une épargne disponible. */
  lockRate: number
  /** Marge de sécurité sous le plafond CAF, en euros de ressources. */
  cafMargin: number
}

export type OptimizationStep =
  | { key: 'PER'; amount: number; company: number; personal: number }
  | { key: 'PER_NO_CEILING' }
  | { key: 'PER_FULL' }
  | { key: 'CAF'; retained: number }
  | { key: 'CAF_OK' }
  | { key: 'CAF_UNKNOWN' }
  | { key: 'CAF_IMPOSSIBLE' }
  | { key: 'RESERVE_NO_NEED' }
  | { key: 'RESERVE_IMPOSSIBLE'; target: number }
  | { key: 'NOT_EURL' }
  | { key: 'NEED'; monthly: number; retained: number; treasury: number }
  | { key: 'NEED_LIMITS'; retained: number; wanted: number }
  | { key: 'NEED_SHORT'; monthly: number; missing: number }

/** Proposition pour des objectifs, calculée à partir du foyer de l'année. */
export const optimizationQuery = (year: number, goals: Goals | null) => ({
  queryKey: [...KEY, 'optimization', year, goals],
  queryFn: () => api.post<Simulation>('/finance/simulation', { year, ...NO_LEVERS, goals }),
})

export const useOptimization = (year: number, goals: Goals | null) =>
  useQuery({ ...optimizationQuery(year, goals), enabled: goals !== null })

export const useSimulation = (year: number, levers: Levers | null) =>
  useQuery({
    queryKey: [...KEY, 'simulation', year, levers],
    queryFn: () => api.post<Simulation>('/finance/simulation', { year, ...(levers ?? {}) }),
    enabled: levers !== null,
    placeholderData: (prev) => prev,
  })

/** Situation de l'année seule (leviers du foyer), pour initialiser le scénario. */
export const useSimulationBase = (year: number) =>
  useQuery({
    queryKey: [...KEY, 'simulation-base', year],
    queryFn: () => api.post<Simulation>('/finance/simulation', { year, ...NO_LEVERS }),
  })

export const NO_LEVERS: Levers = {
  perSelf: 0,
  perPartner: 0,
  perCompany: 0,
  retainedProfit: 0,
  otherReductions: 0,
  donations: 0,
  donationsAid: 0,
  college: 0,
  highSchool: 0,
  higherEducation: 0,
  homeHelp: 0,
  childcare: 0,
  childcareKids: 0,
}

export const useCalendar = (year: number) =>
  useQuery({
    queryKey: [...KEY, 'calendar', year],
    queryFn: async () => (await api.get<{ days: CalendarDay[] }>(`/finance/calendar?year=${year}`)).days,
  })

export const useMissions = () =>
  useQuery({ queryKey: [...KEY, 'missions'], queryFn: () => api.get<Mission[]>('/finance/missions') })

export const useFinanceParameters = () =>
  useQuery({
    queryKey: [...KEY, 'parameters'],
    queryFn: () => api.get<FinanceParameters>('/finance/parameters'),
  })

export const useCra = (missionId: number | null, month: string) =>
  useQuery({
    queryKey: [...KEY, 'cra', missionId, month],
    queryFn: () => api.get<Cra>(`/finance/cra?missionId=${missionId}&month=${month}`),
    enabled: missionId !== null,
  })

/** Toute modification des finances rafraîchit la synthèse, le calendrier et le CRA. */
export function useFinanceMutations() {
  const qc = useQueryClient()
  const onSuccess = () => qc.invalidateQueries({ queryKey: KEY })
  return {
    createMission: useMutation({
      mutationFn: (input: MissionInput) => api.post<Mission>('/finance/missions', input),
      onSuccess,
    }),
    updateMission: useMutation({
      mutationFn: ({ id, ...input }: MissionInput & { id: number }) =>
        api.patch<Mission>(`/finance/missions/${id}`, input),
      onSuccess,
    }),
    removeMission: useMutation({
      mutationFn: (id: number) => api.delete(`/finance/missions/${id}`),
      onSuccess,
    }),
    /**
     * Présence d'un jour, affichée tout de suite dans le calendrier (clics rapides) ;
     * la réponse de l'API y remplace le jour, la synthèse et le CRA sont rechargés.
     */
    setDay: useMutation({
      mutationKey: DAY_MUTATION,
      // Les clics s'enregistrent dans l'ordre, l'un après l'autre.
      scope: { id: 'finance-days' },
      mutationFn: ({ date, presence }: { date: Day; presence: number; year: number }) =>
        api.put<CalendarDay>(`/finance/days/${date}`, { presence }),
      onMutate: ({ date, presence, year }) => {
        const key = [...KEY, 'calendar', year]
        void qc.cancelQueries({ queryKey: key })
        qc.setQueryData<CalendarDay[]>(key, (days) => days?.map((d) => (d.date === date ? { ...d, presence } : d)))
      },
      onSuccess: (day, { year }) => {
        // D'autres clics en attente : leur affichage est plus récent que cette réponse.
        if (qc.isMutating({ mutationKey: DAY_MUTATION }) > 1) return
        qc.setQueryData<CalendarDay[]>([...KEY, 'calendar', year], (days) =>
          days?.map((d) => (d.date === day.date ? day : d)),
        )
        void qc.invalidateQueries({ queryKey: [...KEY, 'summary'] })
        void qc.invalidateQueries({ queryKey: [...KEY, 'cashflow'] })
        void qc.invalidateQueries({ queryKey: [...KEY, 'cra'] })
      },
      // Échec : le calendrier est rechargé tel qu'enregistré.
      onError: (error, { year }) => {
        notifications.show({ color: 'red', message: error.message })
        void qc.invalidateQueries({ queryKey: [...KEY, 'calendar', year] })
      },
    }),
    setParameter: useMutation({
      mutationFn: ({ key, year, value }: { key: ParameterKey; year: number; value: unknown }) =>
        api.put(`/finance/parameters/${key}/${year}`, { value }),
      onSuccess,
    }),
    removeParameter: useMutation({
      mutationFn: ({ key, year }: { key: ParameterKey; year: number }) =>
        api.delete(`/finance/parameters/${key}/${year}`),
      onSuccess,
    }),
    setHousehold: useMutation({
      mutationFn: ({ year, ...body }: Household) => api.put(`/finance/households/${year}`, body),
      onSuccess,
    }),
    removeHousehold: useMutation({
      mutationFn: (year: number) => api.delete(`/finance/households/${year}`),
      onSuccess,
    }),
    /** Recalcule les mois écoulés figés avec les données actuelles, puis les refige. */
    refreeze: useMutation({
      mutationFn: (year: number) => api.post(`/finance/households/${year}/refreeze`, {}),
      onSuccess,
    }),
  }
}

// ---------------------------------------------------------------- Budget du foyer

/** « MONTH » : montant du mois ; « WEEK » : montant par semaine (au mois de son lundi). */
export type BudgetRhythm = 'MONTH' | 'WEEK'
/** Une période de saisie du réel : le mois (daté du 1er) ou une semaine (datée du lundi). */
export type BudgetPeriod = { date: Day; planned: number; actual: number | null }
export type BudgetLineMonth = {
  month: number
  planned: number
  /** Somme des réels saisis ; null : rien de saisi. */
  actual: number | null
  /** Réel là où il est saisi, prévu ailleurs. */
  estimated: number
  periods: BudgetPeriod[]
}
export type BudgetLine = {
  id: number
  year: number
  label: string
  category: string
  rhythm: BudgetRhythm
  recurring: boolean
  /** 12 montants prévus ; par semaine si WEEK. */
  amounts: number[]
  order: number
  hasActuals: boolean
  months: BudgetLineMonth[]
}
export type BudgetMonth = { month: number; planned: number; actual: number; estimated: number }
export type Budget = {
  year: number
  lines: BudgetLine[]
  /** Prévu des lignes ; réel des opérations du compte ; estimé selon la dernière importée. */
  totals: BudgetMonth[]
  /** Catégories exceptionnelles (financées par l'épargne) et leurs totaux, compris dans totals. */
  exceptional: string[]
  exceptionalTotals: BudgetMonth[]
  /** Les mêmes, par catégorie ; « À classer » : opérations pas encore classées. */
  byCategory: { category: string; months: BudgetMonth[] }[]
  /** Par catégorie de premier niveau, sous-catégories additionnées (estimé sur l'ensemble). */
  byGroup: { category: string; months: BudgetMonth[] }[]
  /** Sous-catégorie → catégorie parente. */
  parents: Record<string, string>
  /** Dernière opération importée ; null : aucune. */
  lastDay: Day | null
  /** Opérations à classer, toutes années. */
  toClassify: number
  categories: string[]
  copyYears: number[]
}
export type BudgetLineInput = Pick<BudgetLine, 'label' | 'category' | 'rhythm' | 'recurring' | 'amounts'> & {
  id?: number
}
export type OneOffInput = { label: string; category: string; month: number; amount: number; paid: boolean }

export const useBudget = (year: number, enabled = true) =>
  useQuery({
    queryKey: [...KEY, 'budget', year],
    queryFn: () => api.get<Budget>(`/finance/budget?year=${year}`),
    enabled,
  })

/** Modifications du budget : la réponse remplace le budget de l'année, puis tout est rafraîchi. */
export function useBudgetMutations(year: number) {
  const qc = useQueryClient()
  const onSuccess = (data: Budget) => {
    qc.setQueryData([...KEY, 'budget', data.year], data)
    void qc.invalidateQueries({ queryKey: [...KEY, 'budget'] })
    // Le train de vie fait le nécessaire : rémunération minimale (Trésorerie) et Optimisation.
    void qc.invalidateQueries({ queryKey: [...KEY, 'cashflow'] })
    void qc.invalidateQueries({ queryKey: [...KEY, 'optimization'] })
    void qc.invalidateQueries({ queryKey: [...KEY, 'simulation-base'] })
    void qc.invalidateQueries({ queryKey: ['notifications'] })
  }
  return {
    save: useMutation({
      mutationFn: (body: { lines: BudgetLineInput[]; removedIds: number[] }) =>
        api.put<Budget>(`/finance/budget/${year}`, body),
      onSuccess,
    }),
    addOneOff: useMutation({
      mutationFn: (body: OneOffInput) => api.post<Budget>(`/finance/budget/${year}/lines`, body),
      onSuccess,
    }),
    copy: useMutation({
      mutationFn: (from: number) => api.post<Budget & { copied: number }>(`/finance/budget/${year}/copy`, { from }),
      onSuccess,
    }),
  }
}

// ---------------------------------------------------------------- Opérations du compte

export type ClassifiedBy = 'RULE' | 'CONDITION' | 'DEFAULT' | 'MANUAL'
export type BankTransaction = {
  id: number
  date: Day
  /** Négatif : dépense ; positif : rentrée ou remboursement. */
  amount: number
  label: string
  memo: string
  merchant: string
  /** null : à classer. */
  category: string | null
  classifiedBy: ClassifiedBy | null
  /** Dépense en espèces saisie à la main. */
  cash: boolean
}
export type BankMonth = {
  year: number
  month: number
  transactions: BankTransaction[]
  toClassify: number
  firstDay: Day | null
  lastDay: Day | null
}
export type MerchantGroup = { merchant: string; count: number; total: number; transactions: BankTransaction[] }
/** À classer de l'année, et combien il en reste les autres années. */
export type ToClassify = { groups: MerchantGroup[]; otherYears: { year: number; count: number }[] }
export type CategoryRule = { id: number; merchant: string; category: string; count: number }
export type RuleDays = 'WEEKDAY' | 'WEEKEND'
/** Règle selon le montant (minimum compris, maximum non compris) ou le jour ; null : sans condition. */
export type ConditionRuleInput = {
  text: string
  minAmount: number | null
  maxAmount: number | null
  days: RuleDays | null
  category: string
}
export type ConditionRule = ConditionRuleInput & { id: number; count: number }
export type ImportResult = { added: number; known: number; toClassify: number; from: Day | null; to: Day | null }
export type CashInput = { date: Day; amount: number; label: string; category: string }

const BANK = [...KEY, 'bank']

/** PERSO : compte du foyer (relevé OFX) ; PRO : compte de l'EURL (export CSV Swan). */
export type Account = 'PERSO' | 'PRO'
/** Paramètre d'URL du compte ; rien pour celui du foyer. */
const acc = (account: Account, sep: '?' | '&') => (account === 'PRO' ? `${sep}account=PRO` : '')

/** Opérations d'une année, pour rapprocher celles du compte pro des postes prévus. */
export type BankYear = { year: number; transactions: BankTransaction[]; firstDay: Day | null; lastDay: Day | null }

export const useBankMonth = (year: number, month: number, account: Account = 'PERSO') =>
  useQuery({
    queryKey: [...BANK, account, 'month', year, month],
    queryFn: () => api.get<BankMonth>(`/finance/bank/transactions?year=${year}&month=${month}${acc(account, '&')}`),
  })

/** Opérations d'une année d'un compte, aussi lues par l'alerte du rapprochement (useQueries). */
export const bankYearQuery = (year: number, account: Account = 'PERSO') =>
  queryOptions({
    queryKey: [...BANK, account, 'year', year],
    queryFn: () => api.get<BankYear>(`/finance/bank/year?year=${year}${acc(account, '&')}`),
  })

export const useBankYear = (year: number, account: Account = 'PERSO', enabled = true) =>
  useQuery({ ...bankYearQuery(year, account), enabled })

export const useToClassify = (year: number, account: Account = 'PERSO') =>
  useQuery({
    queryKey: [...BANK, account, 'to-classify', year],
    queryFn: () => api.get<ToClassify>(`/finance/bank/to-classify?year=${year}${acc(account, '&')}`),
  })

/** Classement automatique du compte du foyer : description du commerce et catégorie. */
export type DefaultRule = { match: string; category: string }

export const useDefaultRules = () =>
  useQuery({
    queryKey: [...BANK, 'default-rules'],
    queryFn: () => api.get<DefaultRule[]>('/finance/bank/default-rules'),
  })

/** Abonnement, assurance, crédit : un paiement qui revient chaque mois. */
export type RecurringPayment = {
  supplier: string
  category: string | null
  family: string | null
  monthly: number
  first: Day
  last: Day
  /** Encore prélevé d'après le dernier relevé. */
  active: boolean
  increase: { from: number; to: number; since: Day } | null
  payments: { date: Day; amount: number }[]
}
export type RecurringYear = {
  lastDay: Day | null
  /** Coût mensuel des paiements en cours. */
  monthly: number
  items: RecurringPayment[]
  /** Abonnements de même famille, ou identiques chez un même fournisseur. */
  overlaps: { label: string; suppliers: string[]; count: number; monthly: number }[]
}

export const useRecurring = () =>
  useQuery({
    queryKey: [...BANK, 'recurring'],
    queryFn: () => api.get<RecurringYear>('/finance/bank/recurring'),
  })

/** Règles du compte du foyer selon le montant ou le jour, dans l'ordre où elles s'appliquent. */
/** Opérations du compte du foyer classées dans une catégorie, toutes années. */
export const useCategoryTransactions = (category: string | null) =>
  useQuery({
    queryKey: [...BANK, 'PERSO', 'category', category],
    queryFn: () =>
      api.get<{ category: string; transactions: BankTransaction[] }>(
        `/finance/bank/categories/transactions?name=${encodeURIComponent(category!)}`,
      ),
    enabled: category !== null,
  })

/** Règle dont on ouvre les opérations : de commerce (« rules ») ou avec conditions. */
export type RuleRef = { kind: 'rules' | 'conditions'; id: number }

/** Opérations que classe une règle : celles de son compteur. */
export const useRuleTransactions = (rule: RuleRef | null) =>
  useQuery({
    queryKey: [...BANK, 'rule-transactions', rule?.kind, rule?.id],
    queryFn: () => api.get<BankTransaction[]>(`/finance/bank/${rule!.kind}/${rule!.id}/transactions`),
    enabled: rule !== null,
  })

export const useConditionRules = () =>
  useQuery({
    queryKey: [...BANK, 'conditions'],
    queryFn: () => api.get<ConditionRule[]>('/finance/bank/conditions'),
  })

export const useCategoryRules = (enabled = true, account: Account = 'PERSO') =>
  useQuery({
    queryKey: [...BANK, account, 'rules'],
    queryFn: () => api.get<CategoryRule[]>(`/finance/bank/rules${acc(account, '?')}`),
    enabled,
  })

/** Catégorie du foyer et ce qui l'utilise ; fixed : traitée à part, elle ne se renomme pas. */
export type CategoryUse = {
  name: string
  transactions: number
  rules: number
  lines: number
  /** Années où elle a des lignes du budget, croissantes. */
  lineYears: number[]
  fixed: boolean
  /** Exceptionnelle : financée par l'épargne, hors du revenu nécessaire pour vivre. */
  exceptional: boolean
  /** Catégorie parente ; null : premier niveau. */
  parent: string | null
}
/** Catégories du foyer, et renommages (ancien nom → nouveau). */
export type CategoryList = { categories: CategoryUse[]; renames: Record<string, string> }

export const useCategoryList = () =>
  useQuery({
    queryKey: [...BANK, 'categories'],
    queryFn: () => api.get<CategoryList>('/finance/bank/categories'),
  })

/** Renomme une catégorie du foyer partout (opérations, règles, budget). */
export function useRenameCategory() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { from: string; to: string }) =>
      api.post<{ transactions: number; rules: number; lines: number }>('/finance/bank/categories/rename', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: BANK })
      void qc.invalidateQueries({ queryKey: [...KEY, 'budget'] })
    },
  })
}

/** Crée une catégorie du foyer, sans usage pour l'instant ; supprime une catégorie inutilisée. */
export function useCategoryMutations() {
  const qc = useQueryClient()
  const onSuccess = () => {
    void qc.invalidateQueries({ queryKey: BANK })
    void qc.invalidateQueries({ queryKey: [...KEY, 'budget'] })
  }
  return {
    create: useMutation({
      mutationFn: (body: { name: string; exceptional: boolean; parent: string | null }) =>
        api.post<{ category: string; exceptional: boolean; parent: string | null }>('/finance/bank/categories', body),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (name: string) => api.delete(`/finance/bank/categories?name=${encodeURIComponent(name)}`),
      onSuccess,
    }),
  }
}

/** Rattache une catégorie du foyer à une catégorie parente, ou la détache (null). */
export function useSetParent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { category: string; parent: string | null }) =>
      api.post<{ category: string; parent: string | null }>('/finance/bank/categories/parent', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: BANK })
      void qc.invalidateQueries({ queryKey: [...KEY, 'budget'] })
    },
  })
}

/** Marque une catégorie du foyer exceptionnelle (financée par l'épargne), ou la démarque. */
export function useSetExceptional() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { category: string; exceptional: boolean }) =>
      api.post<{ category: string; exceptional: boolean }>('/finance/bank/categories/exceptional', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: BANK })
      void qc.invalidateQueries({ queryKey: [...KEY, 'budget'] })
    },
  })
}

export type InvoiceState = 'LATER' | 'MISSING' | 'OVERDUE' | 'GAP' | 'WAITING' | 'PAID'
export type InvoiceView = {
  id: number
  number: string
  clientName: string
  /** Statut donné par le service. */
  status: string
  issuedOn: Day
  dueOn: Day
  /** TTC. */
  total: number
  net: number
  work: { year: number; month: number }
  isPaid: boolean
  overdue: boolean
  /** Arrivée sur le compte pro ; null : pas trouvée dans ses opérations. */
  settledOn: Day | null
}
/** Mois travaillés face à leurs factures ; tracked : des factures sont connues (connecteur). */
export type InvoiceYear = {
  year: number
  tracked: boolean
  seenAt: string | null
  months: { month: number; expected: number; invoiced: number; state: InvoiceState; invoices: InvoiceView[] }[]
}

export const useInvoices = (year: number, enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'invoices', year],
    queryFn: () => api.get<InvoiceYear>(`/finance/invoices?year=${year}`),
    enabled,
  })

/** Corrige le mois travaillé d'une facture : la trésorerie suit. */
export function useSetWorkMonth() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number; year: number; month: number }) =>
      api.patch(`/finance/invoices/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/** Modifications des opérations : opérations et budget sont rafraîchis. */
export function useBankMutations(account: Account = 'PERSO') {
  const qc = useQueryClient()
  const onSuccess = () => {
    // Le classement change aussi le budget, l'épargne, les synthèses et la trésorerie.
    void qc.invalidateQueries({ queryKey: KEY })
    // Budget dépassé, relevé à importer.
    void qc.invalidateQueries({ queryKey: ['notifications'] })
  }
  return {
    importStatement: useMutation({
      mutationFn: (content: string) => api.post<ImportResult>(`/finance/bank/import${acc(account, '?')}`, { content }),
      onSuccess,
    }),
    classify: useMutation({
      mutationFn: ({ id, ...body }: { id: number; category: string | null; remember: boolean }) =>
        api.patch<{ updated: number }>(`/finance/bank/transactions/${id}`, body),
      onSuccess,
    }),
    classifyMerchant: useMutation({
      mutationFn: (body: { merchant: string; category: string; remember: boolean; year?: number }) =>
        api.post<{ updated: number }>(`/finance/bank/merchants/classify${acc(account, '?')}`, body),
      onSuccess,
    }),
    addCash: useMutation({
      mutationFn: (body: CashInput) => api.post<BankTransaction>('/finance/bank/cash', body),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api.delete(`/finance/bank/transactions/${id}`),
      onSuccess,
    }),
    updateRule: useMutation({
      mutationFn: ({ id, category }: { id: number; category: string }) =>
        api.put<{ updated: number }>(`/finance/bank/rules/${id}`, { category }),
      onSuccess,
    }),
    removeRule: useMutation({
      mutationFn: (id: number) => api.delete(`/finance/bank/rules/${id}`),
      onSuccess,
    }),
    saveCondition: useMutation({
      mutationFn: ({ id, ...body }: ConditionRuleInput & { id?: number }) =>
        id === undefined
          ? api.post<{ updated: number }>('/finance/bank/conditions', body)
          : api.put<{ updated: number }>(`/finance/bank/conditions/${id}`, body),
      onSuccess,
    }),
    raiseCondition: useMutation({
      mutationFn: (id: number) => api.post<{ updated: number }>(`/finance/bank/conditions/${id}/raise`, {}),
      onSuccess,
    }),
    removeCondition: useMutation({
      mutationFn: (id: number) => api.delete<{ updated: number }>(`/finance/bank/conditions/${id}`),
      onSuccess,
    }),
  }
}
