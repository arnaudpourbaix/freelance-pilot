/** Opérations bancaires lues chez Hiway, traduites pour le compte pro. Fonctions pures. */
import { maskMemo } from '../../finance/bank.js';
import type { ExternalOperation } from '../../finance/external.js';
import type { ExternalInvoice } from '../../finance/invoices.js';
import { PRO_TARGETS, SWAN_TYPES, swanMerchant } from '../../finance/pro.js';

export type HiwayTransaction = {
  id: string;
  /** Date et heure UTC. */
  date: string;
  label: string;
  /** En euros, sans signe : le sens est dans side. */
  amount: string | number;
  currency: string;
  side: 'DEBIT' | 'CREDIT';
  status: string;
  category: string | null;
};

/** L'argent n'a pas bougé : virement rejeté, autorisation de carte annulée. */
const VOID = ['REJECTED', 'CANCELED', 'RELEASED'];

const INTERNAL = [
  'CAPITAL_DEPOSIT',
  'CONTRIBUTION_TO_THE_SHAREHOLDER_ACCOUNT',
  'OWNER_ACCOUNT',
  'TRANSFERS_BETWEEN_ACCOUNTS',
];

const parisDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Type d'opération et poste prévu d'après la catégorie Hiway (Hiway ne donne pas le type). Une
 * rentrée d'une autre catégorie (remboursement d'un achat) n'est pas un encaissement client.
 */
function kind(t: HiwayTransaction): { label: string; target?: string } {
  const c = t.category ?? '';
  const other = 'Opération';
  if (INTERNAL.includes(c)) return { label: other, target: PRO_TARGETS.INTERNAL };
  if (t.side === 'CREDIT') {
    if (c === 'INVOICE' || /^CLIENTS(_|$)/.test(c)) return { label: SWAN_TYPES.TRANSFER_IN, target: PRO_TARGETS.RECEIPTS };
    return { label: c ? other : SWAN_TYPES.TRANSFER_IN };
  }
  // BNC_N : la même rémunération, selon la façon dont Hiway a classé le virement.
  if (/^(MANAGERS_INCOME|BNC)(_|$)/.test(c)) return { label: SWAN_TYPES.TRANSFER_OUT, target: PRO_TARGETS.PAY };
  if (/^URSSAF(_|$)/.test(c)) return { label: SWAN_TYPES.DIRECT_DEBIT, target: PRO_TARGETS.CONTRIBUTIONS };
  if (c === 'VAT_PAYMENT') return { label: SWAN_TYPES.DIRECT_DEBIT, target: PRO_TARGETS.VAT };
  if (c === 'CORPORATE_TAX') return { label: SWAN_TYPES.DIRECT_DEBIT, target: PRO_TARGETS.CORPORATE_TAX };
  // Pas encore classée chez Hiway : un virement au nom du gérant reste reconnu par l'appli.
  return { label: c ? other : SWAN_TYPES.TRANSFER_OUT };
}

/** Opération du compte pro ; null si elle n'est pas encore passée (en attente, à venir). */
export function toOperation(t: HiwayTransaction): ExternalOperation | null {
  const isVoid = VOID.includes(t.status);
  if (t.status !== 'BOOKED' && !isVoid) return null;
  const amount = Number(t.amount);
  const at = new Date(t.date);
  if (!t.id || t.amount === '' || !Number.isFinite(amount) || Number.isNaN(at.getTime()) || !['DEBIT', 'CREDIT'].includes(t.side))
    throw new Error('Opération Hiway illisible');
  if (t.currency !== 'EUR') throw new Error(`Devise non gérée : ${t.currency}`);
  const name = t.label ?? '';
  return {
    id: t.id,
    date: parisDay.format(at),
    amount: t.side === 'DEBIT' ? -Math.abs(amount) : Math.abs(amount),
    memo: maskMemo(name).trim().replace(/\s+/g, ' ').slice(0, 500),
    merchant: swanMerchant(name),
    void: isVoid,
    ...kind(t),
  };
}

export type HiwayInvoice = {
  id: string;
  number: string;
  /** INVOICE, ou un avoir. */
  type: string;
  status: string;
  clientName: string;
  date: string;
  dueDate: string;
  totalAmount: string | number;
  vatAmount: string | number;
  paidAmount: string | number;
  currency: string;
};

/** Facture émise ; null pour un brouillon, une facture annulée ou en erreur. */
export function toInvoice(i: HiwayInvoice): ExternalInvoice | null {
  if (['DRAFT', 'CANCELLED', 'ERROR'].includes(i.status)) return null;
  const amounts = [i.totalAmount, i.vatAmount, i.paidAmount].map((a) => Math.abs(a === '' || a === null ? NaN : Number(a)));
  const dates = [i.date, i.dueDate].map((d) => new Date(d));
  if (!i.id || !i.number || amounts.some((a) => !Number.isFinite(a)) || dates.some((d) => Number.isNaN(d.getTime())))
    throw new Error('Facture Hiway illisible');
  if (i.currency !== 'EUR') throw new Error(`Devise non gérée : ${i.currency}`);
  // Un avoir réduit ce qui est facturé.
  const sign = i.type.includes('CREDIT') ? -1 : 1;
  const [total, vat, paid] = amounts.map((a) => (a === 0 ? 0 : sign * a));
  return {
    externalId: i.id,
    number: i.number,
    clientName: i.clientName ?? '',
    status: i.status,
    issuedOn: parisDay.format(dates[0]),
    dueOn: parisDay.format(dates[1]),
    total,
    vat,
    paid,
  };
}
