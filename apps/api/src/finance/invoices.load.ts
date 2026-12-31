import { formatDay } from '../common/dates.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { settledDays, type Invoice } from './invoices.js';
import { PRO_TARGETS } from './pro.js';

/** Factures connues d'un utilisateur et jour où elles sont arrivées sur le compte pro. */
export async function loadInvoices(prisma: PrismaService, userId: number) {
  const rows = await prisma.invoice.findMany({ where: { userId }, orderBy: [{ issuedOn: 'asc' }, { id: 'asc' }] });
  const invoices: Invoice[] = rows.map((r) => ({
    id: r.id,
    number: r.number,
    clientName: r.clientName,
    status: r.status,
    issuedOn: formatDay(r.issuedOn),
    dueOn: formatDay(r.dueOn),
    total: r.total,
    vat: r.vat,
    paid: r.paid,
    work: { year: r.workYear, month: r.workMonth },
  }));
  const receipts = rows.length
    ? await prisma.bankTransaction.findMany({
        where: { userId, account: 'PRO', category: PRO_TARGETS.RECEIPTS, amount: { gt: 0 }, date: { gte: rows[0].issuedOn } },
        select: { date: true, amount: true },
      })
    : [];
  return {
    invoices,
    settled: settledDays(invoices, receipts.map((r) => ({ date: formatDay(r.date), amount: r.amount }))),
    /** Dernière lecture chez le service. */
    seenAt: rows.length ? new Date(Math.max(...rows.map((r) => r.seenAt.getTime()))) : null,
  };
}
