/**
 * Paiements qui reviennent chaque mois sur le compte du foyer : abonnements, assurances, crédits.
 * Fonctions pures, sans accès à la base.
 *
 * Un même fournisseur peut prélever plusieurs abonnements (deux lignes mobiles, deux assurances) :
 * ses opérations sont reliées de mois en mois, la plus proche en montant et en date d'abord.
 */

/** Dépense : montant positif, date AAAA-MM-JJ. */
export type Payment = { merchant: string; date: string; amount: number; category: string | null };

export type Recurring = {
  supplier: string;
  category: string | null;
  /** Famille où plusieurs abonnements font peut-être double emploi. */
  family: string | null;
  /** Coût mensuel actuel. */
  monthly: number;
  first: string;
  last: string;
  /** Encore prélevé d'après le dernier relevé. */
  active: boolean;
  /** Hausse du dernier montant face au montant habituel d'avant. */
  increase: { from: number; to: number; since: string } | null;
  payments: { date: string; amount: number }[];
};

/** Marques connues, en tête du nom : elles regroupent les variantes d'un même fournisseur. */
const FAMILIES: { family: string; brands: string[] }[] = [
  {
    family: 'Téléphone et internet',
    brands: ['FREE MOBILE', 'FREE TELECOM', 'FREE HAUTDEBIT', 'FREE', 'LEBARA', 'PRIXTEL', 'ORANGE', 'SFR', 'RED BY SFR', 'SOSH', 'BOUYGUES', 'CORIOLIS', 'NRJ MOBILE', 'LA POSTE MOBILE'],
  },
  {
    family: 'Vidéo et musique',
    brands: ['NETFLIX', 'DISNEY', 'SPOTIFY', 'DEEZER', 'CANAL', 'AMZ DIGITAL', 'AMAZON PRIME', 'PARAMOUNT', 'YOUTUBE', 'CRUNCHYROLL', 'MOLOTOV'],
  },
];

/** Virements, retraits, chèques, frais et paiements sans nom : pas des abonnements. */
const IGNORED = /^(VIR |RETRAIT|CARTE( RETRAI.*)?$|CHEQUE|BANQUE|ESPECES|OPERATION$)/;
const LEGAL = /\b(S\.?A\.?S?\.?|SARL|LIMITED|LTD|FRANCE)(?=\s|$)/g;

/** Fournisseur sans « PRLV », ponctuation ni forme juridique ; la marque seule si elle est connue. */
export function supplierOf(merchant: string): { supplier: string; family: string | null } {
  const name = merchant.replace(/^PRLV /, '').replace(/[()*+,]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const { family, brands } of FAMILIES) {
    const brand = brands.find((b) => name === b || (name.startsWith(b) && /[^A-Z]/.test(name[b.length])));
    if (brand) return { supplier: brand, family };
  }
  return { supplier: name.replace(LEGAL, ' ').replace(/\s+/g, ' ').trim() || name, family: null };
}

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Écart entre deux paiements qui se suivent dans un abonnement (0 : idéal), ou null. */
function distance(a: Payment, b: Payment): number | null {
  const gap = daysBetween(a.date, b.date);
  const price = Math.abs(a.amount - b.amount) / Math.max(a.amount, b.amount);
  if (gap >= 24 && gap <= 41) return price + Math.abs(gap - 30.5) / 30;
  // Un mois sans paiement : seulement au même jour du mois, à 3 jours près.
  if (gap >= 57 && gap <= 66) {
    const day = Math.abs(Number(a.date.slice(8)) - Number(b.date.slice(8)));
    if (Math.min(day, 30 - day) <= 3) return 1 + price;
  }
  return null;
}

/** Relie les paiements d'un fournisseur en suites mensuelles, les plus ressemblants d'abord. */
function chains(payments: Payment[]): Payment[][] {
  const pairs: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < payments.length; i++)
    for (let j = i + 1; j < payments.length; j++) {
      const d = distance(payments[i], payments[j]);
      if (d !== null) pairs.push({ i, j, d });
    }
  pairs.sort((a, b) => a.d - b.d);
  const next = new Map<number, number>();
  const linked = new Set<number>();
  for (const { i, j } of pairs)
    if (!next.has(i) && !linked.has(j)) {
      next.set(i, j);
      linked.add(j);
    }
  return payments.flatMap((_, i) => {
    if (linked.has(i)) return [];
    const chain: Payment[] = [];
    for (let k: number | undefined = i; k !== undefined; k = next.get(k)) chain.push(payments[k]);
    return [chain];
  });
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.015;

/**
 * Hausse : le dernier montant dépasse (de 2 % et 0,50 € au moins) le dernier montant d'avant
 * prélevé au moins deux fois de suite. Une facture qui change chaque mois n'en a pas.
 */
export function increaseOf(payments: { date: string; amount: number }[]): Recurring['increase'] {
  const runs: { amount: number; since: string; count: number }[] = [];
  for (const p of payments) {
    const run = runs.at(-1);
    if (run && same(run.amount, p.amount)) run.count++;
    else runs.push({ amount: p.amount, since: p.date, count: 1 });
  }
  const now = runs.pop();
  const usual = runs.findLast((r) => r.count >= 2);
  if (!now || !usual) return null;
  if (now.amount < usual.amount * 1.02 || now.amount - usual.amount < 0.5) return null;
  return { from: usual.amount, to: now.amount, since: now.since };
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

/** Jours après le dernier relevé au-delà desquels un paiement mensuel est considéré arrêté. */
const STOPPED_DAYS = 41;

/**
 * Paiements récurrents, les plus chers d'abord. Un prélèvement compte dès trois mois ; une marque
 * connue (téléphone, vidéo) dès deux. Par carte, il faut aussi un montant stable et un commerce
 * où l'on paie rarement : des courses régulières ne sont pas un abonnement.
 */
export function recurringPayments(all: Payment[], lastDay: string): Recurring[] {
  const groups = new Map<string, { family: string | null; payments: Payment[] }>();
  for (const p of all) {
    if (IGNORED.test(p.merchant)) continue;
    const { supplier, family } = supplierOf(p.merchant);
    if (!groups.has(supplier)) groups.set(supplier, { family, payments: [] });
    groups.get(supplier)!.payments.push(p);
  }
  const found: Recurring[] = [];
  for (const [supplier, { family, payments }] of groups) {
    payments.sort((a, b) => a.date.localeCompare(b.date));
    const months = new Set(payments.map((p) => p.date.slice(0, 7))).size;
    for (const chain of chains(payments)) {
      const debit = chain.every((p) => /^(PRLV |ECHEANCE PRET)/.test(p.merchant));
      const equal = chain.filter((p, i) => i > 0 && same(p.amount, chain[i - 1].amount)).length;
      const steady = equal >= 2 && equal * 2 >= chain.length - 1 && payments.length <= months * 3;
      if (family ? chain.length < 2 : chain.length < 3 || !(debit || steady)) continue;
      const last = chain.at(-1)!;
      const increase = increaseOf(chain);
      found.push({
        supplier,
        category: last.category,
        family,
        monthly: increase ? increase.to : median(chain.slice(-3).map((p) => p.amount)),
        first: chain[0].date,
        last: last.date,
        active: daysBetween(last.date, lastDay) <= STOPPED_DAYS,
        increase,
        payments: chain.map(({ date, amount }) => ({ date, amount })),
      });
    }
  }
  return found.sort((a, b) => b.monthly - a.monthly || a.supplier.localeCompare(b.supplier));
}

/** Coût mensuel des paiements en cours. */
export const monthlyTotal = (items: Recurring[]) =>
  Math.round(items.reduce((s, r) => s + (r.active ? r.monthly : 0), 0) * 100) / 100;

export type Overlap = { label: string; suppliers: string[]; count: number; monthly: number };

/** Abonnements en cours à comparer : même famille, ou même fournisseur et même montant. */
export function overlaps(items: Recurring[]): Overlap[] {
  const groups = new Map<string, { label: string; items: Recurring[] }>();
  for (const r of items) {
    if (!r.active) continue;
    const key = r.family ?? `${r.supplier} ${r.monthly}`;
    if (!groups.has(key)) groups.set(key, { label: r.family ?? r.supplier, items: [] });
    groups.get(key)!.items.push(r);
  }
  return [...groups.values()]
    .filter((g) => g.items.length > 1)
    .map((g) => ({
      label: g.label,
      suppliers: [...new Set(g.items.map((r) => r.supplier))].sort(),
      count: g.items.length,
      monthly: monthlyTotal(g.items),
    }));
}
