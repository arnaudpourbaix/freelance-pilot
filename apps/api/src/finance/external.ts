/**
 * Opérations du compte pro lues chez un service externe (connecteur), et leur rapprochement avec
 * celles déjà importées d'un relevé. Fonctions pures : aucun service particulier ici.
 */
import { normalize } from './bank.js';
import { PRO_TARGETS } from './pro.js';

export type ExternalOperation = {
  /** Identifiant chez le service. */
  id: string;
  /** AAAA-MM-JJ. */
  date: string;
  /** Négatif : sortie. */
  amount: number;
  /** Type d'opération, comme pour un relevé (« Virement émis »…). */
  label: string;
  memo: string;
  merchant: string;
  /** Poste prévu donné par le service ; undefined : classement de départ de l'appli. */
  target?: string;
  /** Refusée ou annulée : l'argent n'a pas bougé. */
  void: boolean;
};

type Comparable = { date: string; amount: number; memo: string; merchant: string };
type Row = Comparable & { id: number; category: string | null };

/** Écart de date accepté entre deux sources pour le même libellé ou le même fournisseur. */
const MAX_DAYS = 5;

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const sameAmount = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

/**
 * Relie chaque opération à celle déjà enregistrée, une pour une (index de l'opération → id).
 * Même montant, et : même libellé, sinon même fournisseur, sinon seule possible à un jour près.
 * Une opération refusée n'est reliée que sur le même libellé, après toutes les autres.
 */
export function matchOperations(ops: (Comparable & { void?: boolean })[], rows: Row[]): Map<number, number> {
  const matched = new Map<number, number>();
  const taken = new Set<number>();
  const near = (o: Comparable, max: number) =>
    rows.filter((r) => !taken.has(r.id) && sameAmount(r.amount, o.amount) && days(r.date, o.date) <= max);
  const link = (i: number, id: number) => {
    matched.set(i, id);
    taken.add(id);
  };

  const pass = (isVoid: boolean, same: (o: Comparable, r: Row) => boolean) => {
    const pairs = ops.flatMap((o, i) =>
      matched.has(i) || !!o.void !== isVoid
        ? []
        : near(o, MAX_DAYS)
            .filter((r) => same(o, r))
            // Une opération déjà marquée refusée à la main correspond d'abord à un refus.
            .map((r) => ({ i, id: r.id, off: (r.category === PRO_TARGETS.REJECTED) !== isVoid, gap: days(r.date, o.date) })),
    );
    pairs.sort((a, b) => Number(a.off) - Number(b.off) || a.gap - b.gap);
    for (const p of pairs) if (!matched.has(p.i) && !taken.has(p.id)) link(p.i, p.id);
  };
  const sameMemo = (o: Comparable, r: Row) => normalize(o.memo) === normalize(r.memo);
  pass(false, sameMemo);
  pass(false, (o, r) => o.merchant === r.merchant);

  // Libellés différents : seulement si aucune autre opération ne peut correspondre, des deux côtés.
  const left = ops.map((o, i) => ({ o, i })).filter(({ o, i }) => !o.void && !matched.has(i));
  const sole = left.flatMap(({ o, i }) => {
    const candidates = near(o, 1).filter((r) => r.category !== PRO_TARGETS.REJECTED);
    if (candidates.length !== 1) return [];
    const [r] = candidates;
    const rivals = left.filter((x) => sameAmount(x.o.amount, r.amount) && days(x.o.date, r.date) <= 1);
    return rivals.length === 1 ? [{ i, id: r.id }] : [];
  });
  for (const s of sole) link(s.i, s.id);

  pass(true, sameMemo);
  return matched;
}
