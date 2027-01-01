import type Engine from 'publicodes';

/**
 * Taux de cotisations du gérant d'EURL à l'IS, estimé par le modèle publié par l'URSSAF (paquet
 * modele-social, moteur du simulateur mon-entreprise.urssaf.fr). Le calcul se fait ici : rien
 * n'est envoyé. Ses barèmes changent avec la version du paquet (Dependabot).
 */

/** Écart entre le taux saisi et l'estimation à partir duquel il est signalé : un demi-point. */
export const RATE_GAP = 0.005;
/** Première année connue du modèle. */
export const FIRST_YEAR = 2022;

export type RateInput = {
  year: number;
  /** Ce que la société verse dans l'année : rémunération (PER compris) et cotisations. */
  paid: number;
  /** Date de création de la société (AAAA-MM-JJ) ; null : ouverte toute l'année. */
  created: string | null;
  /** Aide à la création d'entreprise : cotisations réduites pendant 12 mois. */
  acre: boolean;
};

export type RateEstimate = {
  /** Cotisations ÷ rémunération nette. */
  rate: number;
  contributions: number;
  /** Rémunération nette, PER payé par l'EURL compris. */
  pay: number;
  /** Année des barèmes utilisés : avant « year » tant que le modèle n'a pas ceux de l'année. */
  scaleYear: number;
};

const NET = 'dirigeant . rémunération . net';
const TOTAL = 'dirigeant . rémunération . totale';
const CONTRIBUTIONS = 'dirigeant . rémunération . cotisations';

const SITUATION = {
  'entreprise . catégorie juridique': "'SARL'",
  'entreprise . associés': "'unique'",
  'entreprise . imposition': "'IS'",
};

const silent = { log: () => {}, warn: () => {}, error: () => {} };

let engine: Promise<Engine> | undefined;

/** Modèle chargé au premier calcul (un quart de seconde), puis gardé. */
function load() {
  engine ??= (async () => {
    const [{ default: Publicodes }, { default: rules }] = await Promise.all([
      import('publicodes'),
      import('modele-social'),
    ]);
    return new Publicodes(rules, { logger: silent });
  })();
  // Un échec n'est pas gardé : le prochain calcul réessaie.
  engine.catch(() => (engine = undefined));
  return engine;
}

/** Date de création, décalée de quelques années, au format du modèle (JJ/MM/AAAA). */
export function shiftDate(date: string, years: number) {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y - years, m, 0)).getUTCDate();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.min(d, last))}/${two(m)}/${y - years}`;
}

const results = new Map<string, RateEstimate | null>();

/** Estimation du taux ; null si rien n'est versé ou si l'année est hors du modèle. */
export async function estimateRate(input: RateInput): Promise<RateEstimate | null> {
  const { year, acre } = input;
  const paid = Math.round(input.paid);
  // Société créée plus tard : sa date n'a pas de sens pour cette année.
  const created = input.created && Number(input.created.slice(0, 4)) <= year ? input.created : null;
  if (paid <= 0 || year < FIRST_YEAR) return null;
  const key = `${year}:${paid}:${created}:${acre}`;
  const known = results.get(key);
  if (known !== undefined) return known;

  const e = await load();
  const number = (rule: string) => {
    const v = e.evaluate({ valeur: rule, unité: '€/an' }).nodeValue;
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Modèle URSSAF : « ${rule} » sans valeur`);
    return v;
  };
  // Le modèle s'arrête à la dernière année qu'il connaît et y ramène les dates suivantes. La
  // création est décalée d'autant, sinon une société créée en 2026 serait encore, en 2027, en
  // première année.
  e.setSituation({ date: `31/12/${year}` });
  const end = e.evaluate("période . fin d'année").nodeValue;
  const scaleYear = Number(String(end).slice(-4));
  if (!Number.isInteger(scaleYear) || scaleYear < FIRST_YEAR || scaleYear > year)
    throw new Error(`Modèle URSSAF : année ${String(end)} inattendue`);

  e.setSituation({
    ...SITUATION,
    date: `31/12/${scaleYear}`,
    ...(created ? { 'entreprise . date de création': shiftDate(created, year - scaleYear) } : {}),
    ...(created && acre ? { 'dirigeant . exonérations . ACRE': 'oui' } : {}),
    [TOTAL]: `${paid} €/an`,
  });
  const pay = number(NET);
  const contributions = number(CONTRIBUTIONS);
  // Versement trop faible pour couvrir les cotisations minimales : aucun taux n'a de sens.
  const estimate =
    pay > 0 && contributions / pay <= 2
      ? { rate: Math.round((contributions / pay) * 10_000) / 10_000, contributions, pay, scaleYear }
      : null;
  if (results.size > 500) results.clear();
  results.set(key, estimate);
  return estimate;
}

/** Le taux saisi s'écarte-t-il assez de l'estimation ? */
export const rateOff = (entered: number, estimated: number) =>
  Math.abs(entered - estimated) >= RATE_GAP - 1e-9;

/**
 * Clé de l'alerte d'écart. Elle garde l'estimation signalée la première fois : tant que le taux
 * saisi ne change pas et que l'estimation bouge de moins d'un demi-point, c'est la même alerte,
 * qui reste lue.
 */
export function rateAlertKey(prefix: string, entered: number, estimated: number, existing: string[]) {
  const start = `${prefix}:${Math.round(entered * 10_000)}:`;
  const same = existing.find(
    (k) => k.startsWith(start) && !rateOff(Number(k.slice(start.length)) / 10_000, estimated),
  );
  return same ?? `${start}${Math.round(estimated * 10_000)}`;
}
