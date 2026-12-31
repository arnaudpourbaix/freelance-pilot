import { Injectable, NotFoundException } from '@nestjs/common';
import { formatDay, frenchDay, parseDay, today } from '../common/dates.js';
import { NotificationType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FinanceService, type FinanceAlert } from './finance.service.js';
import {
  guessWorkMonth,
  isOverdue,
  isPaid,
  monthState,
  netOf,
  type ExternalInvoice,
  type WorkMonth,
} from './invoices.js';
import { loadInvoices } from './invoices.load.js';

const MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];
const euros = (n: number) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} €`;

/** Factures émises, face au travail du calendrier. */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
  ) {}

  /**
   * Remplace les factures connues par la liste complète d'un service. Le mois travaillé corrigé à
   * la main est gardé ; une facture disparue du service (annulée) est retirée.
   */
  async sync(userId: number, all: ExternalInvoice[], now = new Date()) {
    await this.prisma.$transaction([
      this.prisma.invoice.deleteMany({ where: { userId, externalId: { notIn: all.map((i) => i.externalId) } } }),
      ...all.map(({ externalId, issuedOn, dueOn, ...i }) => {
        const work = guessWorkMonth(issuedOn);
        const data = { ...i, issuedOn: parseDay(issuedOn), dueOn: parseDay(dueOn), seenAt: now };
        return this.prisma.invoice.upsert({
          where: { userId_externalId: { userId, externalId } },
          create: { ...data, externalId, userId, workYear: work.year, workMonth: work.month },
          update: data,
        });
      }),
    ]);
    return all.length;
  }

  /** Corrige le mois travaillé d'une facture. */
  async setWorkMonth(userId: number, id: number, work: WorkMonth) {
    const { count } = await this.prisma.invoice.updateMany({
      where: { id, userId },
      data: { workYear: work.year, workMonth: work.month },
    });
    if (!count) throw new NotFoundException('Facture introuvable');
  }

  /** Mois travaillés d'une année : HT attendu d'après le calendrier, factures et état. */
  async year(userId: number, year: number, now = new Date()) {
    const { invoices, settled, seenAt } = await loadInvoices(this.prisma, userId);
    const day = formatDay(today(now));
    if (!invoices.length) return { year, tracked: false, seenAt: null, months: [] };
    const days = await this.finance.days(userId, new Date(Date.UTC(year, 0, 1)), new Date(Date.UTC(year, 11, 31)));
    const expected = Array<number>(12).fill(0);
    for (const d of days) if (d.presence && d.tjm) expected[Number(d.date.slice(5, 7)) - 1] += d.presence * d.tjm;
    // Avant la première facture connue, le service ne servait pas encore : rien n'y manque.
    const first = Math.min(...invoices.map((i) => i.work.year * 12 + i.work.month));
    const months = expected.flatMap((amount, i) => {
      const work = { year, month: i + 1 };
      if (year * 12 + work.month < first) return [];
      const own = invoices.filter((x) => x.work.year === year && x.work.month === work.month);
      const state = monthState(work, amount, own, settled, day);
      if (!state) return [];
      return [
        {
          month: work.month,
          expected: Math.round(amount * 100) / 100,
          invoiced: Math.round(own.reduce((t, x) => t + netOf(x), 0) * 100) / 100,
          state,
          invoices: own.map((x) => ({
            ...x,
            net: netOf(x),
            isPaid: isPaid(x, settled),
            overdue: isOverdue(x, settled, day),
            /** Arrivée sur le compte pro, d'après ses opérations. */
            settledOn: settled.get(x.id) ?? null,
          })),
        },
      ];
    });
    return { year, tracked: true, seenAt, months };
  }

  /** Alertes : facture en retard, mois sans facture, montant différent du travail du mois. */
  async alerts(userId: number, now = new Date()): Promise<FinanceAlert[]> {
    const current = today(now).getUTCFullYear();
    const years = await Promise.all([this.year(userId, current - 1, now), this.year(userId, current, now)]);
    const alerts: FinanceAlert[] = [];
    for (const { year, seenAt, months } of years)
      for (const m of months) {
        const label = `${MONTHS[m.month - 1]} ${year}`;
        const k = `${userId}:${year}-${m.month}`;
        for (const i of m.invoices.filter((x) => x.overdue))
          alerts.push({
            type: NotificationType.INVOICE_OVERDUE,
            message: `Facture ${i.number} en retard : ${euros(i.total - i.paid)} TTC attendus le ${frenchDay(parseDay(i.dueOn))} (vérifié le ${frenchDay(seenAt!)})`,
            dedupeKey: `INVOICE_OVERDUE:${userId}:${i.id}:${i.dueOn}`,
          });
        if (m.state === 'MISSING')
          alerts.push({
            type: NotificationType.INVOICE_MISSING,
            message: `Pas de facture pour ${label} : ${euros(m.expected)} HT de travail (vérifié le ${frenchDay(seenAt!)})`,
            dedupeKey: `INVOICE_MISSING:${k}`,
          });
        if (m.invoices.length > 0 && Math.abs(m.invoiced - m.expected) >= 1)
          alerts.push({
            type: NotificationType.INVOICE_GAP,
            message: `Factures de ${label} : ${euros(m.invoiced)} HT facturés pour ${euros(m.expected)} de travail au calendrier`,
            dedupeKey: `INVOICE_GAP:${k}:${m.invoiced}:${m.expected}`,
          });
      }
    return alerts;
  }
}
