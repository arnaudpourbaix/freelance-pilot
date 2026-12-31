/** Opérations bancaires lues chez Hiway, traduites pour le compte pro. Fonctions pures. */
import { maskMemo } from '../../finance/bank.js';
import type { ExternalOperation } from '../../finance/external.js';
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
  if (/^MANAGERS_INCOME(_|$)/.test(c)) return { label: SWAN_TYPES.TRANSFER_OUT, target: PRO_TARGETS.PAY };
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
