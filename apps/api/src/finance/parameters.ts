/**
 * Valeurs annuelles des finances (table FinanceParameter) : forme de chaque clé,
 * validation et date à partir de laquelle la valeur d'une année est attendue.
 */

/** Barème de l'impôt sur le revenu, pour une année de revenus. */
export type TaxValue = {
  /** Tranches : taux appliqué à partir de « from » (euros par part). */
  brackets: { from: number; rate: number }[];
  /** Plafond de l'avantage du quotient familial par demi-part supplémentaire. */
  halfPartCap: number;
  /** Décote : montant pour une personne seule, pour un couple, et taux. */
  decote: { single: number; couple: number; rate: number };
  /** Abattement forfaitaire pour frais professionnels sur les salaires et rémunérations de gérant. */
  allowance: { rate: number; min: number; max: number };
};

/** Allocations familiales d'une année d'application : plafonds de ressources et montant du foyer. */
export type CafValue = {
  /** Plafonds pour 2 enfants : taux plein jusqu'à tier1, divisé par 2 jusqu'à tier2, par 4 au-delà. */
  tier1: number;
  tier2: number;
  /** Majoration des deux plafonds par enfant au-delà du deuxième. */
  perExtraChild: number;
  /** Allocations mensuelles du foyer au taux plein ; null : non renseigné. */
  monthly: number | null;
};

/**
 * Cotisations sociales du gérant, en proportion de sa rémunération nette. debits :
 * prélèvements URSSAF réels ou annoncés, de janvier à décembre (provisionnels, puis
 * régularisation) ; absents : les cotisations de l'année sont lissées. created (AAAA-MM-JJ) et
 * acre : création de la société et aide à la création, pour l'estimation du taux ; absents :
 * ceux de l'année saisie la plus proche.
 */
export type SocialValue = {
  rate: number;
  debits?: number[] | null;
  created?: string | null;
  acre?: boolean;
};

/**
 * Charges annuelles de la société (comptable, assurance, mutuelle…). Montant annuel ;
 * month : mois où elle est payée en une fois (CFE en décembre), absent ou null :
 * payée chaque mois, un douzième du montant. months : montant de chaque mois, de
 * janvier à décembre, pour une charge qui varie (amount en est alors la somme).
 * recurring : reprise d'une année sur l'autre (abonnement, cotisation) ; absent : oui.
 * vat : facturée avec TVA (20 %), donc prélevée TTC sur le compte pro ; absent : non.
 * share : part de la dépense prise en charge par l'EURL, en % ; amount et months sont le montant
 * facturé, prélevé en entier sur le compte pro. Absent : 100.
 * actual : au réel ; les mois couverts par le relevé pro prennent le total des opérations
 * rattachées à la charge, les autres gardent leur prévu. Absent : non.
 */
export type ChargesValue = {
  items: {
    label: string;
    amount: number;
    month?: number | null;
    months?: number[] | null;
    recurring?: boolean;
    vat?: boolean;
    share?: number;
    actual?: boolean;
  }[];
};

export type ParameterValues = {
  TAX: TaxValue;
  CAF: CafValue;
  SOCIAL: SocialValue;
  CHARGES: ChargesValue;
};
export type ParameterKey = keyof ParameterValues;

export const PARAMETER_KEYS: ParameterKey[] = [
  'TAX',
  'CAF',
  'SOCIAL',
  'CHARGES',
];

type KeyInfo = {
  label: string;
  /** L'année désigne les revenus (impôt, cotisations, charges) ou l'application (CAF). */
  yearOf: 'income' | 'application';
  /**
   * Année dont la valeur est attendue à une date : la valeur de l'année Y est
   * publiée au plus tard le jour (mois, jour) de l'année Y + offset.
   */
  due: { offset: number; month: number; day: number };
};

export const PARAMETER_INFO: Record<ParameterKey, KeyInfo> = {
  // Loi de finances promulguée fin décembre à mi-février : barème des revenus de l'année écoulée.
  TAX: {
    label: "Barème de l'impôt sur le revenu",
    yearOf: 'income',
    due: { offset: 1, month: 2, day: 15 },
  },
  // Plafonds revalorisés au 1er janvier ; le montant (1er avril) varie peu : pas d'alerte à part.
  CAF: {
    label: 'Allocations familiales',
    yearOf: 'application',
    due: { offset: 0, month: 1, day: 15 },
  },
  SOCIAL: {
    label: 'Taux de cotisations sociales',
    yearOf: 'income',
    due: { offset: 0, month: 1, day: 31 },
  },
  CHARGES: {
    label: 'Charges de la société',
    yearOf: 'income',
    due: { offset: 0, month: 1, day: 31 },
  },
};

/** Année la plus récente dont la valeur doit être connue à cette date. */
export function expectedYear(key: ParameterKey, day: Date): number {
  const { offset, month, day: d } = PARAMETER_INFO[key].due;
  const y = day.getUTCFullYear();
  const due = Date.UTC(y, month - 1, d);
  // La valeur de l'année Y est attendue le (month, d) de Y + offset.
  return (day.getTime() >= due ? y : y - 1) - offset;
}

const isNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isAmount = (v: unknown) => isNumber(v) && v >= 0 && v < 10_000_000;
const isRate = (v: unknown) => isNumber(v) && v >= 0 && v <= 1;
/** Jour réel au format AAAA-MM-JJ. */
const isDay = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Message d'erreur si la valeur n'a pas la forme attendue pour la clé, sinon null. */
export function invalidValue(key: ParameterKey, v: unknown): string | null {
  if (!isObject(v)) return 'Valeur invalide';
  switch (key) {
    case 'TAX': {
      const b = v.brackets;
      if (
        !Array.isArray(b) ||
        b.length === 0 ||
        b.length > 10 ||
        !b.every((t) => isObject(t) && isAmount(t.from) && isRate(t.rate))
      )
        return 'Tranches invalides';
      const froms = (b as { from: number }[]).map((t) => t.from);
      if (froms[0] !== 0 || froms.some((f, i) => i > 0 && f <= froms[i - 1]))
        return 'Les tranches doivent partir de 0 et croître';
      if (!isAmount(v.halfPartCap)) return 'Plafond du quotient familial invalide';
      const d = v.decote;
      if (!isObject(d) || !isAmount(d.single) || !isAmount(d.couple) || !isRate(d.rate))
        return 'Décote invalide';
      const a = v.allowance;
      if (!isObject(a) || !isRate(a.rate) || !isAmount(a.min) || !isAmount(a.max))
        return 'Abattement invalide';
      if ((a.min as number) > (a.max as number))
        return "Le minimum de l'abattement dépasse son maximum";
      return null;
    }
    case 'CAF':
      if (!isAmount(v.tier1) || !isAmount(v.tier2) || !isAmount(v.perExtraChild))
        return 'Plafonds invalides';
      if ((v.tier1 as number) >= (v.tier2 as number))
        return 'Le premier plafond doit être inférieur au second';
      if (v.monthly !== null && !isAmount(v.monthly)) return 'Montant invalide';
      return null;
    case 'SOCIAL':
      if (!isNumber(v.rate) || v.rate < 0 || v.rate > 2) return 'Taux invalide (entre 0 et 200 %)';
      if (
        v.debits != null &&
        (!Array.isArray(v.debits) || v.debits.length !== 12 || !v.debits.every((d) => isAmount(d)))
      )
        return 'Prélèvements URSSAF invalides (un montant par mois)';
      if (v.created != null && !isDay(v.created)) return 'Date de création invalide (AAAA-MM-JJ)';
      if (v.acre !== undefined && typeof v.acre !== 'boolean') return 'ACRE invalide';
      return null;
    case 'CHARGES': {
      const items = v.items;
      if (
        !Array.isArray(items) ||
        items.length > 50 ||
        !items.every(
          (i) =>
            isObject(i) &&
            typeof i.label === 'string' &&
            i.label.trim() !== '' &&
            i.label.length <= 80 &&
            isAmount(i.amount) &&
            (i.month === undefined ||
              i.month === null ||
              (Number.isInteger(i.month) && (i.month as number) >= 1 && (i.month as number) <= 12)) &&
            (i.months == null ||
              (Array.isArray(i.months) &&
                i.months.length === 12 &&
                i.months.every((m) => isAmount(m)) &&
                Math.abs(i.months.reduce((t: number, m: number) => t + m, 0) - (i.amount as number)) < 0.01)) &&
            (i.recurring === undefined || typeof i.recurring === 'boolean') &&
            (i.vat === undefined || typeof i.vat === 'boolean') &&
            (i.actual === undefined || typeof i.actual === 'boolean') &&
            (i.share === undefined ||
              (Number.isInteger(i.share) && (i.share as number) >= 1 && (i.share as number) <= 100)),
        )
      )
        return 'Charges invalides';
      return null;
    }
  }
}

/**
 * Valeurs de départ, créées au premier accès aux finances. Barème : revenus 2024
 * (loi de finances 2025). Cotisations et charges : simulateur Hiway 2026 (EURL IS,
 * 105 000 € de CA). Allocations familiales : à saisir (caf.fr).
 */
export const DEFAULT_PARAMETERS: {
  [K in ParameterKey]?: { year: number; value: ParameterValues[K] };
} = {
  TAX: {
    year: 2024,
    value: {
      brackets: [
        { from: 0, rate: 0 },
        { from: 11_497, rate: 0.11 },
        { from: 29_315, rate: 0.3 },
        { from: 83_823, rate: 0.41 },
        { from: 180_294, rate: 0.45 },
      ],
      halfPartCap: 1_791,
      decote: { single: 889, couple: 1_470, rate: 0.4525 },
      allowance: { rate: 0.1, min: 504, max: 14_171 },
    },
  },
  SOCIAL: { year: 2026, value: { rate: 0.46 } },
  CHARGES: {
    year: 2026,
    value: {
      items: [
        { label: 'Hiway', amount: 1_788 },
        { label: 'Bilan comptable', amount: 600 },
        { label: 'Assurance RC Pro', amount: 215 },
        { label: 'Mutuelle / prévoyance', amount: 6_100 },
        { label: 'Autres charges professionnelles', amount: 5_000 },
      ],
    },
  },
};

/** Charge de l'EURL d'une dépense : sa part pro du montant facturé (synthèse, IS, rémunération). */
export const chargeCost = (c: { amount: number; share?: number }) => (c.amount * (c.share ?? 100)) / 100;

/** Total des charges de l'EURL : la part pro de chaque dépense. */
export const chargesCost = (items: { amount: number; share?: number }[]) =>
  items.reduce((s, c) => s + chargeCost(c), 0);
