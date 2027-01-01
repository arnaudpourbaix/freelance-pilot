import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationType } from '../generated/prisma/enums.js';
import { addDays, formatDay, frenchDay, today } from '../common/dates.js';
import {
  heldInterviewWhere,
  lastHeldInterviewSelect,
  latestDate,
  upcomingInterviewWhere,
} from '../common/interviews.js';
import {
  contactsOf,
  followUp,
  followUpFields,
  followUpSettingsSelect,
} from '../common/follow-up.js';
import { openStageFilter, stageRef } from '../common/stages.js';
import { BankService } from '../finance/bank.service.js';
import { BudgetService } from '../finance/budget.service.js';
import { FinanceService } from '../finance/finance.service.js';
import { InvoicesService } from '../finance/invoices.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Horizon des actions « à venir ». */
export const UPCOMING_DAYS = 7;

type Alert = {
  type: NotificationType;
  message: string;
  dedupeKey: string;
  userId: number;
  /** null : alerte des finances. */
  opportunityId: number | null;
  actionId: number | null;
};

/** Alertes dont le message évolue d'un jour à l'autre (durées, montants). */
const EVOLVING: NotificationType[] = [
  NotificationType.STALE_OPPORTUNITY,
  NotificationType.CAF_CEILING_NEAR,
  NotificationType.CAF_CEILING_EXCEEDED,
  NotificationType.OPTIMIZATION_OUTDATED,
  NotificationType.INVOICE_OVERDUE,
  NotificationType.INVOICE_MISSING,
  NotificationType.BUDGET_EXCEEDED,
  NotificationType.IMPORT_REMINDER,
  NotificationType.SOCIAL_RATE_GAP,
];

const companyRef = { select: { id: true, name: true } } as const;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
    private readonly invoices: InvoicesService,
    private readonly budget: BudgetService,
    private readonly bank: BankService,
  ) {}

  /**
   * Calcule les alertes du jour à partir des actions et du journal.
   *
   * La clé d'unicité contient l'échéance (ou la date du dernier échange) : une
   * alerte lue reste lue tant que la situation ne change pas, et une nouvelle
   * alerte apparaît si l'échéance est déplacée ou si la piste repasse en retard.
   */
  async compute(userId?: number, now = new Date()): Promise<Alert[]> {
    const day = today(now);
    const horizon = addDays(day, UPCOMING_DAYS);
    // Pistes non clôturées des campagnes en cours (d'un utilisateur, ou de tous).
    const active = {
      ...(userId === undefined ? {} : { userId }),
      ...openStageFilter,
      campaign: { endDate: null },
    };

    const [actions, opportunities] = await Promise.all([
      this.prisma.action.findMany({
        where: {
          doneAt: null,
          dueDate: { not: null, lte: horizon },
          opportunity: active,
        },
        select: {
          id: true,
          label: true,
          dueDate: true,
          opportunityId: true,
          opportunity: { select: { userId: true } },
        },
      }),
      this.prisma.opportunity.findMany({
        where: {
          ...active,
          OR: [
            { interactions: { some: {} } },
            { interviews: { some: heldInterviewWhere } },
            { followUpAt: { not: null } },
            { responseDueAt: { not: null } },
          ],
        },
        select: {
          id: true,
          userId: true,
          ...followUpFields,
          // Délai de relance propre à chaque utilisateur.
          user: { select: followUpSettingsSelect },
          interactions: { select: { date: true, answered: true } },
          interviews: lastHeldInterviewSelect,
          _count: {
            select: { interviews: { where: upcomingInterviewWhere(day) } },
          },
        },
      }),
    ]);

    const alerts: Alert[] = actions.map((a) => {
      const due = a.dueDate!;
      const type =
        due < day
          ? NotificationType.ACTION_OVERDUE
          : due.getTime() === day.getTime()
            ? NotificationType.ACTION_DUE_TODAY
            : NotificationType.ACTION_UPCOMING;
      return {
        type,
        message: a.label,
        dedupeKey: `${type}:${a.id}:${formatDay(due)}`,
        userId: a.opportunity.userId,
        opportunityId: a.opportunityId,
        actionId: a.id,
      };
    });

    for (const o of opportunities) {
      // Dernier contact : échange du journal ou entretien ayant eu lieu.
      const contacts = contactsOf(o.interactions, o.interviews);
      const last = latestDate(contacts);
      const f = followUp(
        {
          ...o,
          closed: false,
          contacts,
          upcomingInterview: o._count.interviews > 0,
        },
        day,
        o.user,
      );
      if (f.status === 'NO_RESPONSE') {
        alerts.push({
          type: NotificationType.NO_RESPONSE,
          message:
            f.reason === 'DEADLINE'
              ? `Sans réponse au ${frenchDay(f.date!)}, fin du délai annoncé : à clôturer ?`
              : `Aucune réponse depuis le ${frenchDay(f.date!)} malgré les relances : à clôturer ?`,
          dedupeKey: `NO_RESPONSE:${o.id}:${f.reason}:${formatDay(f.date!)}`,
          userId: o.userId,
          opportunityId: o.id,
          actionId: null,
        });
        continue;
      }
      if (f.status !== 'DUE') continue;
      // Relance prévue à une date précise, ou délai écoulé depuis le dernier contact.
      if (f.planned) {
        alerts.push({
          type: NotificationType.STALE_OPPORTUNITY,
          message: `Relance prévue le ${frenchDay(f.date!)}`,
          dedupeKey: `STALE_OPPORTUNITY:${o.id}:prevue:${formatDay(f.date!)}`,
          userId: o.userId,
          opportunityId: o.id,
          actionId: null,
        });
        continue;
      }
      const days = Math.round((day.getTime() - last!.getTime()) / 86_400_000);
      alerts.push({
        type: NotificationType.STALE_OPPORTUNITY,
        message: `Aucun échange depuis ${days} jours`,
        dedupeKey: `STALE_OPPORTUNITY:${o.id}:${formatDay(last!)}`,
        userId: o.userId,
        opportunityId: o.id,
        actionId: null,
      });
    }

    // Finances : valeurs annuelles à saisir, plafond CAF, optimisation à revoir, factures, budget,
    // relevés.
    const users =
      userId === undefined
        ? (
            await this.prisma.user.findMany({
              where: { OR: [{ financeParameters: { some: {} } }, { bankTransactions: { some: {} } }] },
              select: { id: true },
            })
          ).map((u) => u.id)
        : [userId];
    for (const id of users) {
      const found = [
        ...(await this.finance.alerts(id, now)),
        ...(await this.invoices.alerts(id, now)),
        ...(await this.budget.alerts(id, now)),
        ...(await this.bank.alerts(id, now)),
      ];
      for (const a of found) {
        alerts.push({ ...a, userId: id, opportunityId: null, actionId: null });
      }
    }
    return alerts;
  }

  /**
   * Synchronise la table avec les alertes du jour : crée les nouvelles (en gardant
   * l'état « lu » des existantes) et supprime celles qui ne sont plus d'actualité
   * (action faite ou déplacée, piste clôturée ou relancée).
   */
  async refresh(userId?: number, now = new Date()) {
    const alerts = await this.compute(userId, now);
    const keys = alerts.map((a) => a.dedupeKey);
    // Les messages évoluent (« depuis 15 jours » → « 16 jours »), d'où l'update.
    const stale = alerts.filter((a) => EVOLVING.includes(a.type));
    await this.prisma.$transaction([
      this.prisma.notification.deleteMany({
        where: {
          dedupeKey: { notIn: keys },
          ...(userId === undefined ? {} : { userId }),
        },
      }),
      this.prisma.notification.createMany({
        data: alerts,
        skipDuplicates: true,
      }),
      ...stale.map((a) =>
        this.prisma.notification.update({
          where: { dedupeKey: a.dedupeKey },
          data: { message: a.message },
        }),
      ),
    ]);
  }

  /** Calcul quotidien, en plus du recalcul à chaque consultation. */
  @Cron('0 6 * * *')
  async daily() {
    try {
      await this.refresh();
    } catch (e) {
      this.logger.error('Calcul des notifications impossible', e as Error);
    }
  }

  async list(userId: number) {
    await this.refresh(userId);
    const items = await this.prisma.notification.findMany({
      where: { userId },
      include: {
        opportunity: {
          select: {
            id: true,
            reference: true,
            title: true,
            stage: stageRef,
            company: companyRef,
            intermediary: companyRef,
          },
        },
        action: { select: { id: true, label: true, dueDate: true } },
      },
    });
    // Non lues d'abord, puis par urgence : retard, aujourd'hui, à relancer, à venir.
    const rank: Record<NotificationType, number> = {
      ACTION_OVERDUE: 0,
      INVOICE_OVERDUE: 1,
      INVOICE_MISSING: 2,
      CAF_CEILING_EXCEEDED: 3,
      ACTION_DUE_TODAY: 4,
      INVOICE_GAP: 5,
      BUDGET_EXCEEDED: 6,
      RECURRING_INCREASE: 7,
      STALE_OPPORTUNITY: 8,
      NO_RESPONSE: 9,
      CAF_CEILING_NEAR: 10,
      IMPORT_REMINDER: 11,
      OPTIMIZATION_OUTDATED: 12,
      ACTION_UPCOMING: 13,
      SOCIAL_RATE_GAP: 14,
      FINANCE_PARAMETER_MISSING: 15,
    };
    const due = (n: (typeof items)[number]) =>
      n.action?.dueDate?.getTime() ?? 0;
    items.sort(
      (a, b) =>
        Number(!!a.readAt) - Number(!!b.readAt) ||
        rank[a.type] - rank[b.type] ||
        due(a) - due(b) ||
        a.id - b.id,
    );
    return {
      unread: items.filter((n) => !n.readAt).length,
      items: items.map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        read: !!n.readAt,
        opportunity: n.opportunity,
        action: n.action && {
          id: n.action.id,
          label: n.action.label,
          dueDate: n.action.dueDate && formatDay(n.action.dueDate),
        },
      })),
    };
  }

  async markRead(userId: number, id: number, read: boolean) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { readAt: read ? new Date() : null },
    });
    if (!count) throw new NotFoundException(`Notification ${id} introuvable`);
  }

  async markAllRead(userId: number) {
    await this.prisma.notification.updateMany({
      where: { readAt: null, userId },
      data: { readAt: new Date() },
    });
  }
}
