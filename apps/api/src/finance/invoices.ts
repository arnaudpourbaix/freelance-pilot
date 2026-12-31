/**
 * Factures émises face au travail prévu par le calendrier, et mois où elles sont encaissées.
 * Fonctions pures. Sans facture connue, rien ne change : la trésorerie garde ses estimations.
 */
export type WorkMonth = { year: number; month: number };

export type Invoice = {
  id: number;
  number: string;
  clientName: string;
  /** Statut donné par le service (PAID, NOT_SENT…), pour l'affichage. */
  status: string;
  /** AAAA-MM-JJ. */
  issuedOn: string;
  dueOn: string;
  /** TTC ; négatif pour un avoir. */
  total: number;
  vat: number;
  paid: number;
  work: WorkMonth;
};

/** Facture d'un service externe, avant enregistrement. */
export type ExternalInvoice = Omit<Invoice, 'id' | 'work'> & { externalId: string };

/** Jour du mois suivant jusqu'auquel une facture peut encore être émise sans alerte. */
export const INVOICE_GRACE_DAY = 10;
/** À partir de ce jour, une facture est celle du mois en cours, pas du précédent. */
const SAME_MONTH_FROM = 25;
/** Retard au-delà duquel une rentrée du même montant n'est plus rapprochée de la facture. */
const MAX_LATE_DAYS = 120;

const round2 = (x: number) => Math.round(x * 100) / 100;
const cents = (x: number) => Math.round(x * 100);
const key = (w: WorkMonth) => w.year * 12 + w.month;
const monthOf = (day: string): WorkMonth => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

export const netOf = (i: Pick<Invoice, 'total' | 'vat'>) => round2(i.total - i.vat);

/** Mois travaillé d'une facture : le précédent, ou celui de la facture si elle part à la fin du mois. */
export function guessWorkMonth(issuedOn: string): WorkMonth {
  const { year, month } = monthOf(issuedOn);
  if (Number(issuedOn.slice(8, 10)) >= SAME_MONTH_FROM) return { year, month };
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

/**
 * Jour où chaque facture est arrivée sur le compte pro : première rentrée du même montant TTC
 * depuis son émission, les factures étant servies dans l'ordre. Absente : pas trouvée.
 */
export function settledDays(invoices: Invoice[], receipts: { date: string; amount: number }[]): Map<number, string> {
  const free = [...receipts].sort((a, b) => a.date.localeCompare(b.date));
  const out = new Map<number, string>();
  for (const inv of [...invoices].sort((a, b) => a.issuedOn.localeCompare(b.issuedOn))) {
    if (inv.total <= 0) continue;
    const limit = Date.parse(inv.dueOn) + MAX_LATE_DAYS * 86_400_000;
    const i = free.findIndex(
      (r) => r.date >= inv.issuedOn && Date.parse(r.date) <= limit && cents(r.amount) === cents(inv.total),
    );
    if (i < 0) continue;
    out.set(inv.id, free[i].date);
    free.splice(i, 1);
  }
  return out;
}

/** Payée, d'après le service ou d'après le compte pro. */
export const isPaid = (inv: Invoice, settled: Map<number, string>) =>
  settled.has(inv.id) || cents(inv.paid) >= cents(inv.total);

export const isOverdue = (inv: Invoice, settled: Map<number, string>, today: string) =>
  inv.total > 0 && !isPaid(inv, settled) && inv.dueOn < today;

/**
 * Mois d'encaissement : le réel du compte pro ; sinon l'échéance, qui ne peut être ni à venir
 * pour une facture payée, ni passée pour une facture qui ne l'est pas.
 */
export function cashMonthOf(inv: Invoice, settled: Map<number, string>, today: string): WorkMonth {
  const real = settled.get(inv.id);
  if (real) return monthOf(real);
  return monthOf(isPaid(inv, settled) ? earlier(inv.dueOn, today) : later(inv.dueOn, today));
}

export type PlannedInvoice = WorkMonth & {
  amount: number;
  paymentDays: number;
  /** Mois d'encaissement connu ; absent : estimé d'après le délai de paiement. */
  cash?: WorkMonth;
};

/**
 * Remplace l'estimation de chaque mois travaillé par ses factures (montant HT, encaissement).
 * planned : une ligne par mission et par mois. Un mois à plusieurs missions pas entièrement
 * facturé garde l'estimation de ce qui reste : la facture d'un autre client peut encore venir.
 */
export function withInvoices(
  planned: PlannedInvoice[],
  invoices: Invoice[],
  settled: Map<number, string>,
  today: string,
): PlannedInvoice[] {
  const billed = new Map<number, number>();
  for (const i of invoices) billed.set(key(i.work), (billed.get(key(i.work)) ?? 0) + netOf(i));
  const kept = planned.filter((p) => !billed.has(key(p)));
  const rest = [...billed].flatMap(([k, done]) => {
    const lines = planned.filter((p) => key(p) === k);
    const left = round2(lines.reduce((t, p) => t + p.amount, 0) - done);
    if (lines.length < 2 || left < 1) return [];
    const longest = lines.reduce((a, b) => (b.paymentDays > a.paymentDays ? b : a));
    return [{ ...longest, amount: left }];
  });
  const real = invoices.map((i) => ({
    ...i.work,
    amount: netOf(i),
    paymentDays: 0,
    cash: cashMonthOf(i, settled, today),
  }));
  return [...kept, ...rest, ...real];
}

export type InvoiceState = 'LATER' | 'MISSING' | 'OVERDUE' | 'GAP' | 'WAITING' | 'PAID';

/** État d'un mois travaillé, le plus urgent d'abord ; null : ni travail ni facture. */
export function monthState(
  work: WorkMonth,
  expected: number,
  invoices: Invoice[],
  settled: Map<number, string>,
  today: string,
): InvoiceState | null {
  if (!invoices.length) {
    if (expected < 1) return null;
    const next = work.month === 12 ? { year: work.year + 1, month: 1 } : { ...work, month: work.month + 1 };
    const limit = `${next.year}-${String(next.month).padStart(2, '0')}-${INVOICE_GRACE_DAY}`;
    return today > limit ? 'MISSING' : 'LATER';
  }
  if (invoices.some((i) => isOverdue(i, settled, today))) return 'OVERDUE';
  // Un euro près : arrondis d'une demi-journée ou d'un TJM.
  if (Math.abs(invoices.reduce((t, i) => t + netOf(i), 0) - expected) >= 1) return 'GAP';
  return invoices.every((i) => isPaid(i, settled)) ? 'PAID' : 'WAITING';
}
