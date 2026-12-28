/**
 * Relevés du compte pro (EURL, banque Swan) : lecture de l'export CSV, fournisseur reconnu
 * dans le libellé, et poste prévu de départ. Fonctions pures, sans accès à la base.
 *
 * Une opération pro ne se classe pas dans une catégorie : elle correspond à un poste prévu
 * (une charge de la page Charges et cotisations, ou un poste calculé de la trésorerie).
 */
import { createHash } from 'node:crypto';
import { normalize } from './bank.js';

/** Postes de la trésorerie calculés par l'appli (les charges, elles, gardent leur libellé). */
export const PRO_TARGETS = {
  RECEIPTS: 'Encaissements clients',
  PAY: 'Rémunération',
  COMPANY_PER: 'PER pro',
  LIFE_INSURANCE: 'Assurance vie (EURL)',
  CONTRIBUTIONS: 'Cotisations URSSAF',
  CORPORATE_TAX: 'Impôt sur les sociétés',
  VAT: 'TVA',
  INTERNAL: 'Mouvement interne',
  /**
   * Opération refusée (virement rejeté…) : l'export Swan ne le dit pas, elle s'y trouve comme
   * une autre. Rattachée à la main, elle est ignorée du rapprochement ; jamais par une règle.
   */
  REJECTED: 'Refusé',
} as const;

export type SwanTransaction = {
  /** Empreinte de l'opération : Swan n'exporte pas d'identifiant. */
  fitid: string;
  /** AAAA-MM-JJ. */
  posted: string;
  amount: number;
  name: string;
  /** TRANSFER_IN, TRANSFER_OUT, CREDIT_CARD_PAYMENT, DIRECT_DEBIT… */
  type: string;
};

/** Lignes d'un CSV (virgule ou point-virgule), champs entre guillemets acceptés. */
function csvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** JJ/MM/AAAA (ou AAAA-MM-JJ) → AAAA-MM-JJ ; null si la date n'existe pas. */
function swanDay(v: string): string | null {
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim());
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  const [y, m, d] = fr ? [fr[3], fr[2], fr[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y) return null;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCMonth() !== Number(m) - 1) return null;
  return `${y}-${m}-${d}`;
}

/**
 * Opérations d'un export CSV Swan (colonnes Date, Name, Type, Amount). Erreur, en français,
 * si le fichier n'en est pas un ou si une opération est illisible.
 *
 * Sans identifiant dans l'export, chaque opération reçoit une empreinte de sa date, son montant,
 * son libellé et son rang parmi les opérations identiques du même jour : réimporter une période
 * qui chevauche n'ajoute que les nouvelles.
 */
export function parseSwanCsv(text: string): SwanTransaction[] {
  const clean = text.replace(/^\uFEFF/, '');
  const first = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const [header, ...rows] = csvRows(clean, sep);
  const cols = (header ?? []).map((h) => h.trim().toLowerCase());
  const at = { date: cols.indexOf('date'), name: cols.indexOf('name'), type: cols.indexOf('type'), amount: cols.indexOf('amount') };
  if (at.date < 0 || at.name < 0 || at.amount < 0)
    throw new Error('Ce fichier n’est pas un export CSV Swan (colonnes Date, Name, Type, Amount)');
  const seen = new Map<string, number>();
  return rows.map((r, i) => {
    const posted = swanDay(r[at.date] ?? '');
    const raw = (r[at.amount] ?? '').trim().replace(/\s/g, '');
    // 1234.56, -1234,56 ou 1.234,56.
    const amount = Number(/,\d{1,2}$/.test(raw) ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''));
    const name = (r[at.name] ?? '').trim();
    if (!posted || raw === '' || !Number.isFinite(amount))
      throw new Error(`Opération n° ${i + 1} illisible (date ou montant manquant)`);
    const key = `${posted}|${amount.toFixed(2)}|${name}`;
    const rank = (seen.get(key) ?? 0) + 1;
    seen.set(key, rank);
    const fitid = `swan-${createHash('sha1').update(`${key}|${rank}`).digest('hex').slice(0, 32)}`;
    return { fitid, posted, amount, name, type: at.type < 0 ? '' : (r[at.type] ?? '').trim().toUpperCase() };
  });
}

/** Premiers mots sans chiffres. */
const words = (t: string, n: number) =>
  t
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(' ')
    .filter((w) => w && !/\d/.test(w))
    .slice(0, n)
    .join(' ');

/**
 * Fournisseur ou bénéficiaire d'une opération Swan, clé des règles : « HOSTINGER »,
 * « ABEILLE VIE », « SWISSLIFE AR », « URSSAF », « TVA »…
 */
export function swanMerchant(name: string): string {
  let n = normalize(name);
  if (/^UR \d/.test(n)) return 'URSSAF';
  if (/^TVA\d*-/.test(n)) return 'TVA';
  if (/^IS\d*-/.test(n)) return 'IMPOT SOCIETES';
  const from = /^TRANSFER FROM (.*)$/.exec(n);
  if (from) return words(from[1], 3) || 'VIREMENT';
  const prlv = /\bPRLV (.*)$/.exec(n);
  if (prlv) n = prlv[1];
  n = n.replace(/^PRE-/, '').split(' (')[0].split(' - ')[0];
  if (n.includes('!')) n = n.slice(n.lastIndexOf('!') + 1);
  n = n.split('*')[0].trim() || n;
  n = n.replace(/\bWWW\./g, '').replace(/\.(COM|FR|NET|IO|EU)\b/g, '');
  return words(n, 3) || words(n.replace(/\d+/g, ' '), 3) || 'OPERATION';
}

/** Libellé de chaque type d'opération Swan, gardé comme libellé court de l'opération. */
export const SWAN_TYPES: Record<string, string> = {
  TRANSFER_IN: 'Virement reçu',
  TRANSFER_OUT: 'Virement émis',
  CREDIT_CARD_PAYMENT: 'Carte',
  DIRECT_DEBIT: 'Prélèvement',
};

/** Type Swan d'un libellé court (inverse de SWAN_TYPES) ; '' s'il est inconnu. */
export const swanType = (label: string) => Object.entries(SWAN_TYPES).find(([, l]) => l === label)?.[0] ?? '';

const wordSet = (t: string) => new Set(words(normalize(t), 8).split(' ').filter(Boolean));

/** Tous les mots du nom du gérant se retrouvent dans le texte. */
const hasPerson = (text: string, owner: string | null) => {
  const o = owner ? wordSet(owner) : new Set<string>();
  const t = wordSet(text);
  return o.size > 0 && [...o].every((w) => t.has(w));
};

/** Le texte ne contient que le nom du gérant, dans n'importe quel ordre (« POURBAIX ARNAUD »). */
const isPerson = (text: string, owner: string | null) => hasPerson(text, owner) && wordSet(text).size === wordSet(owner ?? '').size;

/**
 * Poste prévu de départ d'une opération sans règle mémorisée, ou null (sans correspondance).
 * owner : nom du gérant, pour reconnaître sa rémunération et ses apports.
 */
export function defaultProTarget(
  o: { merchant: string; name: string; type: string; amount: number },
  owner: string | null,
): string | null {
  const name = normalize(o.name);
  if (o.merchant === 'URSSAF') return PRO_TARGETS.CONTRIBUTIONS;
  if (o.merchant === 'TVA') return PRO_TARGETS.VAT;
  if (o.merchant === 'IMPOT SOCIETES') return PRO_TARGETS.CORPORATE_TAX;
  if (o.type === 'TRANSFER_OUT' && isPerson(o.merchant, owner)) return PRO_TARGETS.PAY;
  if (o.type === 'TRANSFER_IN' && o.amount > 0) {
    // Capital, apport ou virement du gérant (« Transfer from » sans référence) : pas une facture.
    // Une facture peut porter son nom dans la référence (« DUPONT-PROD 07 ») : elle reste un encaissement.
    if (/\b(CAPITAL|APPORT)\b/.test(name)) return PRO_TARGETS.INTERNAL;
    if (name.startsWith('TRANSFER FROM') && hasPerson(name, owner)) return PRO_TARGETS.INTERNAL;
    return PRO_TARGETS.RECEIPTS;
  }
  return null;
}

/** Les charges sont saisies HT ; celles facturées avec TVA sont prélevées TTC (taux normal). */
export const VAT_RATE = 0.2;

type ChargeItem = {
  label: string;
  amount: number;
  month?: number | null;
  months?: number[] | null;
  vat?: boolean;
  actual?: boolean;
};

const round2 = (x: number) => Math.round(x * 100) / 100 + 0;

/**
 * Montants d'une charge mois par mois, comme la trésorerie : douze montants, un mois, ou par
 * parts égales sur les mois où le compte est ouvert (avant l'ouverture : payé à l'ouverture).
 */
export function chargeMonths(c: ChargeItem, startMonth: number | null): number[] {
  const start = Math.min(12, Math.max(1, startMonth ?? 1));
  const out = Array(12).fill(0) as number[];
  if (c.months) c.months.forEach((a, i) => (out[Math.max(i + 1, start) - 1] += a));
  else if (c.month) out[Math.max(c.month, start) - 1] += c.amount;
  else for (let m = start; m <= 12; m++) out[m - 1] += c.amount / (13 - start);
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Charge « au réel » : chaque mois que le relevé pro couvre en entier prend le total des
 * opérations rattachées (0 sans opération) ; un mois couvert en partie le prend s'il a des
 * opérations, sinon garde son prévu, comme les mois hors relevé. Montants HT si la charge est
 * facturée avec TVA. paid : payé de chaque mois, en positif ; null : aucune opération.
 * cover : premier et dernier jour du relevé (AAAA-MM-JJ). Sans relevé, la charge ne change pas.
 */
export function withActualMonths<C extends ChargeItem>(
  c: C,
  startMonth: number | null,
  year: number,
  paid: (number | null)[],
  cover: { first: string; last: string } | null,
): C {
  if (!c.actual || !cover) return c;
  const months = chargeMonths(c, startMonth).map((planned, i) => {
    const first = `${year}-${pad(i + 1)}-01`;
    const last = `${year}-${pad(i + 1)}-${pad(new Date(Date.UTC(year, i + 1, 0)).getUTCDate())}`;
    if (cover.last < first || cover.first > last) return planned;
    const full = cover.first <= first && cover.last >= last;
    const sum = paid[i];
    if (sum === null && !full) return planned;
    const value = Math.max(0, sum ?? 0);
    return c.vat ? value / (1 + VAT_RATE) : value;
  });
  const rounded = months.map(round2);
  return { ...c, month: null, months: rounded, amount: round2(rounded.reduce((t, a) => t + a, 0)) };
}
