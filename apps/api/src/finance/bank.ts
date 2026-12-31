/**
 * Relevés bancaires du compte du foyer : lecture d'un fichier OFX, commerce reconnu dans le
 * libellé, et règles de classement de départ. Fonctions pures, sans accès à la base.
 *
 * Formats de libellés pris en compte : ceux de la Société Générale (carte, prélèvement,
 * virements émis et reçus, prêt, frais) ; un autre format garde son libellé court comme
 * commerce, et se classe à la main la première fois.
 */

/** Catégorie des opérations qui ne sont pas des dépenses du budget. */
export const OUTSIDE = 'Hors budget';

export type OfxTransaction = {
  /** Identifiant de l'opération dans le relevé (FITID). */
  fitid: string;
  /** Date de passage au compte, AAAA-MM-JJ. */
  posted: string;
  amount: number;
  name: string;
  memo: string;
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (t: string) => t.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]);

/** Valeur d'un champ d'un bloc OFX, en SGML (sans balise fermante) comme en XML. */
function field(block: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  return m ? decode(m[1].trim()) : null;
}

/** AAAAMMJJ[HHMMSS…] → AAAA-MM-JJ. */
function ofxDay(v: string | null): string | null {
  const m = v && /^(\d{4})(\d{2})(\d{2})/.exec(v);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Opérations d'un relevé OFX (1.x SGML ou 2.x XML). Erreur, en français, si le fichier n'en
 * est pas un ou si une opération est illisible.
 */
export function parseOfx(text: string): OfxTransaction[] {
  if (!/<OFX>/i.test(text)) throw new Error('Ce fichier n’est pas un relevé OFX');
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  return blocks.map((b, i) => {
    const posted = ofxDay(field(b, 'DTPOSTED'));
    const amount = Number((field(b, 'TRNAMT') ?? '').replace(',', '.'));
    const fitid = field(b, 'FITID');
    if (!posted || !Number.isFinite(amount) || !fitid)
      throw new Error(`Opération n° ${i + 1} illisible (date, montant ou identifiant manquant)`);
    return { fitid, posted, amount, name: field(b, 'NAME') ?? '', memo: field(b, 'MEMO') ?? '' };
  });
}

/** Majuscules sans accents ni espaces en trop. */
export const normalize = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Détail de la banque sans les numéros de compte ni les références (8 chiffres ou plus). */
export const maskMemo = (memo: string) => memo.replace(/\d{8,}/g, '…');

/** Premiers mots sans chiffres : « DECATHLON 0072 » → « DECATHLON ». */
const words = (t: string, n: number) =>
  t
    .split(' ')
    .filter((w) => w && !/\d/.test(w))
    .slice(0, n)
    .join(' ');

/** Date d'achat d'un paiement par carte (« CARTE X1234 28/11 »), sinon la date de passage. */
export function purchaseDay(posted: string, memo: string): string {
  const m = /^CARTE X\d{4} (\d{2})\/(\d{2})/.exec(normalize(memo));
  if (!m) return posted;
  const [day, month] = [Number(m[1]), Number(m[2])];
  const postedYear = Number(posted.slice(0, 4));
  // Achat de décembre passé en janvier : l'année d'avant.
  const year = month > Number(posted.slice(5, 7)) ? postedYear - 1 : postedYear;
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return posted;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Commerce ou bénéficiaire d'une opération, clé des règles de classement :
 * « CARREFOUR VILLIERS », « PRLV EDF », « VIR → DUPONT », « VIR ← CPAM 77 »…
 */
export function merchantOf(name: string, memo: string): string {
  const m = normalize(memo || name);
  const n = normalize(name);
  const card = /^CARTE X\d{4} \d{2}\/\d{2} (.*)$/.exec(m);
  if (card) {
    const shop = card[1].split(/ COMMERCE ELECTRONIQUE| \d+,\d{2} EUR| PAIEMENT| RETRAIT/)[0];
    if (card[1].startsWith('RETRAIT')) return 'RETRAIT ESPECES';
    return words(shop, 3) || 'CARTE';
  }
  if (/^(PRELEVEMENT|PRLV)/.test(m)) {
    const who = / DE: ?(.*?)(?: ID:| MOTIF:| REF:|$)/.exec(m);
    return `PRLV ${words(who?.[1] ?? n, 3)}`.trim();
  }
  if (/\bVIR\b.*\b(EMIS|PERM)\b|^\d* ?VIR (EUROPEEN|INSTANTANE|PERM)/.test(m) && / POUR: /.test(m)) {
    const to = / POUR: (.*?)(?: \d{2} \d{2} | REF:| MOTIF:| DATE:|$)/.exec(m);
    return `VIR → ${words(to?.[1] ?? '', 3)}`.trim();
  }
  if (/^VIR (RECU|INST RE)/.test(m)) {
    const from = / DE: (.*?)(?: MOTIF:| DATE:| REF:|$)/.exec(m);
    return `VIR ← ${words(from?.[1] ?? '', 3)}`.trim();
  }
  if (m.startsWith('ECHEANCE PRET')) return 'ECHEANCE PRET';
  if (m.startsWith('CHEQUE')) return 'CHEQUE';
  if (/^(FRAIS |COTISATION |AVANTAGE COMMERCIAL|REGULARISATION DE COMMISSION)/.test(m)) return 'BANQUE';
  return words(n, 3) || words(m, 3) || 'OPERATION';
}

/** Mot-clé de départ : expression du commerce, catégorie, et sa description à l'écran. */
type Keyword = { re: RegExp; category: string; match: string };

/** Un des mots, entier, dans le commerce ; affichés sans leur syntaxe (FROMAG… , EAU(X)). */
const anyOf = (category: string, words: string[]): Keyword => ({
  re: new RegExp(`\\b(${words.join('|')})\\b`),
  category,
  match: words.map((w) => w.replace(/\\w\*/g, '…').replace(/\\\./g, '.').replace(/(\w)\?/g, '($1)')).join(', '),
});

/** Mots-clés de départ, par catégorie : appliqués quand aucune règle mémorisée ne s'applique. */
const KEYWORDS: Keyword[] = [
  {
    re: /^VIR ← (CPAM|AXA|MUTUELLE|HARMONIE|MGEN|MALAKOFF|ALAN)\b/,
    category: 'Santé',
    match: 'Virement reçu de CPAM, AXA, MUTUELLE, HARMONIE, MGEN, MALAKOFF, ALAN',
  },
  { re: /^PRLV D\.?G\.?F\.?I\.?P\.? IMPOT PAS\b/, category: OUTSIDE, match: 'Prélèvement à la source (DGFIP IMPOT PAS)' },
  { re: /^ECHEANCE PRET$/, category: 'Logement', match: 'Échéance de prêt' },
  { re: /^BANQUE$/, category: 'Banque', match: 'Frais et cotisations de la banque' },
  anyOf('Courses', [
    'CARREFOUR', 'LECLERC', 'AUCHAN', 'INTERMARCHE', 'LIDL', 'ALDI', 'MONOPRIX', 'FRANPRIX', 'CASINO', 'PICARD',
    'BIOCOOP', 'NATURALIA', 'SO\\.BIO', 'GRAND FRAIS', 'BOUCHERIE', 'BOULANGERIE', 'PATISSERIE', 'PRIMEUR',
    'FROMAG\\w*', 'PAIN',
  ]),
  anyOf('Transport', ['TOTAL', 'ESSO', 'SHELL', 'AVIA', 'STATION', 'SNCF', 'RATP', 'NAVIGO', 'SANEF', 'APRR', 'VINCI', 'PEAGE', 'UBER']),
  anyOf('Énergie et eau', ['EDF', 'ENGIE', 'VEOLIA', 'SUEZ', 'TOTALENERGIES', 'EAUX?']),
  anyOf('Santé', ['PHARMACIE', 'PHIE', 'DOCTOLIB', 'MEDECIN', 'DENTISTE', 'OPTIC\\w*', 'LABORATOIRE', 'DR']),
  anyOf('Abonnements', [
    'NETFLIX', 'SPOTIFY', 'DISNEY', 'DEEZER', 'CANAL', 'AMAZON PRIME', 'FREE MOBILE', 'FREE TELECOM', 'ORANGE', 'SFR',
    'BOUYGUES', 'LEBARA', 'SOSH',
  ]),
  anyOf('Loisirs', ['DECATHLON', 'CINEMA', 'PATHE', 'UGC', 'FNAC', 'CULTURA']),
];

/**
 * Classement automatique du compte du foyer, dans l'ordre où il s'applique (le premier qui
 * correspond gagne), pour l'afficher : description et catégorie de départ.
 */
export function defaultRules(): { match: string; category: string }[] {
  return [
    ...KEYWORDS.map(({ match, category }) => ({ match, category })),
    { match: 'Autre virement reçu (revenus, déjà dans les rentrées)', category: OUTSIDE },
  ];
}

/**
 * Catégorie de départ d'une opération sans règle mémorisée, ou null (à classer). Une rentrée
 * qui n'est pas un remboursement reconnu est hors budget : revenus, déjà dans les rentrées.
 */
export function defaultCategory(merchant: string, amount: number): string | null {
  for (const { re, category } of KEYWORDS) if (re.test(merchant)) return category;
  if (amount > 0 && merchant.startsWith('VIR ←')) return OUTSIDE;
  return null;
}
