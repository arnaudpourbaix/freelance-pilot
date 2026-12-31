import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { formatDay, parseDay, today } from '../common/dates.js';
import { NotificationType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MONTHS, euros, overruns, type FinanceAlert } from './alerts.js';
import { OUTSIDE } from './bank.js';
import { SAVINGS_NAMES } from './savings.js';
import {
  actualDateError,
  categoryTotals,
  categoryYear,
  cents,
  sumCategories,
  lineYear,
  sameLine,
  type Rhythm,
} from './budget.js';

export type BudgetLineInput = {
  /** Absent : nouvelle ligne. */
  id?: number;
  label: string;
  category: string;
  rhythm: Rhythm;
  recurring: boolean;
  amounts: number[];
};

export type OneOffInput = {
  label: string;
  category: string;
  /** Mois (1 à 12) de la dépense ponctuelle. */
  month: number;
  amount: number;
  /** Déjà payée : le montant est aussi saisi comme réel. */
  paid: boolean;
};

const checkYear = (year: number) => {
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new BadRequestException('Année invalide');
};

const RHYTHM_LOCKED =
  'Le rythme d’une dépense qui a déjà des montants réels ne change pas : crée une autre ligne.';

/** Budget du foyer : dépenses prévues par ligne, et réelles par mois ou par semaine. */
@Injectable()
export class BudgetService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lignes de l'année avec leurs réels, et prévu / réel / estimé mois par mois. */
  async get(userId: number, year: number) {
    checkYear(year);
    const [rows, categories, years, transactions, last, toClassify, settings] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { userId, year },
        include: { actuals: true },
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.budgetLine.findMany({
        where: { userId },
        distinct: ['category'],
        select: { category: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.budgetLine.findMany({
        where: { userId, year: { not: year }, recurring: true },
        distinct: ['year'],
        select: { year: true },
        orderBy: { year: 'desc' },
      }),
      this.prisma.bankTransaction.findMany({
        where: { userId, account: 'PERSO', date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
        select: { date: true, amount: true, category: true },
      }),
      this.prisma.bankTransaction.aggregate({
        where: { userId, account: 'PERSO', fitid: { not: null } },
        _max: { date: true },
      }),
      this.prisma.bankTransaction.count({
        where: { userId, account: 'PERSO', category: null, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
      }),
      this.prisma.householdCategory.findMany({
        where: { userId },
        select: { category: true, exceptional: true, parent: true },
      }),
    ]);
    const exceptional = settings.filter((r) => r.exceptional).map((r) => r.category);
    const flag = (c: string) => exceptional.includes(c);
    const parents = new Map(settings.filter((r) => r.parent).map((r) => [r.category, r.parent!]));
    const topOf = (c: string) => parents.get(c) ?? c;
    // Unité d'estimation : la catégorie parente, avec celles de ses sous-catégories qui ont la
    // même marque « hors train de vie » ; une sous-catégorie marquée autrement est estimée seule.
    // Le prévu peut être au parent et le réel dans une sous-catégorie : l'estimé du mois en
    // cours (le plus grand des deux) se prend alors sur l'ensemble, pas sur chacune.
    const unitOf = (c: string) => {
      const p = parents.get(c);
      return p !== undefined && flag(p) === flag(c) ? p : c;
    };
    const lines = rows.map(({ actuals, userId: _u, ...l }) => {
      const amounts = l.amounts as number[];
      const map = new Map(actuals.map((a) => [formatDay(a.date), a.amount]));
      return {
        ...l,
        rhythm: l.rhythm as Rhythm,
        amounts,
        hasActuals: actuals.length > 0,
        months: lineYear({ rhythm: l.rhythm as Rhythm, amounts }, map, year),
      };
    });
    const lastDay = last._max.date ? formatDay(last._max.date) : null;
    const txs = transactions.map((t) => ({ ...t, date: formatDay(t.date) }));
    const outside = [OUTSIDE, ...SAVINGS_NAMES];
    const byCategory = categoryYear(lines, txs, year, lastDay, outside);
    const units = categoryYear(
      lines.map((l) => ({ ...l, category: unitOf(l.category) })),
      txs.map((t) => ({ ...t, category: t.category === null ? null : unitOf(t.category) })),
      year,
      lastDay,
      outside,
    );
    return {
      year,
      lines,
      /** Prévu des lignes ; réel des opérations du compte ; estimé selon la dernière importée. */
      totals: categoryTotals(units),
      /**
       * Catégories exceptionnelles (vacances, gros achats) : financées par l'épargne, hors du
       * revenu nécessaire pour vivre ; et leurs totaux, compris dans totals.
       */
      exceptional,
      exceptionalTotals: categoryTotals(units.filter((c) => flag(c.category))),
      /** Par catégorie (sous-catégories à part), pour le détail. */
      byCategory,
      /** Par catégorie de premier niveau : ses sous-catégories additionnées, estimé compris. */
      byGroup: sumCategories(units, topOf),
      /** Sous-catégorie → catégorie parente. */
      parents: Object.fromEntries(parents),
      /** Dernière opération importée : les mois suivants sont estimés au prévu. */
      lastDay,
      /** Opérations pas encore classées (toutes années). */
      toClassify,
      categories: categories.map((c) => c.category),
      /** Autres années qui ont des dépenses récurrentes à reprendre. */
      copyYears: years.map((y) => y.year),
    };
  }

  /**
   * Catégories au-dessus de leur budget, ce mois-ci et le mois dernier : un relevé s'importe
   * souvent une fois le mois fini.
   */
  async alerts(userId: number, now = new Date()): Promise<FinanceAlert[]> {
    const day = today(now);
    const [year, month] = [day.getUTCFullYear(), day.getUTCMonth() + 1];
    const months = [{ year, month }, month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }];
    // Sans prévu, rien à dépasser : inutile de lire les opérations.
    const years = [...new Set(months.map((m) => m.year))];
    if (!(await this.prisma.budgetLine.count({ where: { userId, year: { in: years } } }))) return [];
    const budgets = new Map(await Promise.all(years.map(async (y) => [y, await this.get(userId, y)] as const)));
    return months.flatMap((m) =>
      overruns(budgets.get(m.year)!.byCategory, m.month).map((o) => ({
        type: NotificationType.BUDGET_EXCEEDED,
        message: `${o.category} : ${euros(o.actual)} dépensés en ${MONTHS[m.month - 1]} pour ${euros(o.planned)} prévus (+${euros(o.over)})`,
        dedupeKey: `BUDGET_EXCEEDED:${userId}:${m.year}-${m.month}:${o.category}`,
      })),
    );
  }

  /**
   * Enregistre la grille de l'année. Une ligne absente n'est pas supprimée : seules
   * celles de removedIds le sont (une dépense ajoutée ailleurs entre-temps est gardée).
   */
  async save(userId: number, year: number, lines: BudgetLineInput[], removedIds: number[]) {
    checkYear(year);
    await this.prisma.$transaction(async (tx) => {
      const ids = lines.flatMap((l) => (l.id ? [l.id] : []));
      const existing = await tx.budgetLine.findMany({
        where: { userId, year, id: { in: ids } },
        select: { id: true, rhythm: true, _count: { select: { actuals: true } } },
      });
      const byId = new Map(existing.map((e) => [e.id, e]));
      for (const [order, l] of lines.entries()) {
        const data = {
          label: l.label,
          category: l.category,
          rhythm: l.rhythm,
          recurring: l.recurring,
          amounts: l.amounts.map(cents),
          order,
        };
        if (!l.id) {
          await tx.budgetLine.create({ data: { ...data, userId, year } });
          continue;
        }
        const e = byId.get(l.id);
        // Retirée ailleurs entre-temps, ou pas à cet utilisateur : rien à enregistrer.
        if (!e) continue;
        if (e.rhythm !== l.rhythm && e._count.actuals > 0)
          throw new BadRequestException(`${l.label} : ${RHYTHM_LOCKED}`);
        await tx.budgetLine.update({ where: { id: l.id }, data });
      }
      if (removedIds.length)
        await tx.budgetLine.deleteMany({ where: { userId, year, id: { in: removedIds } } });
    });
    return this.get(userId, year);
  }

  /** Dépense ponctuelle : ligne non récurrente sur un seul mois, réglée ou seulement prévue. */
  async addOneOff(userId: number, year: number, input: OneOffInput) {
    checkYear(year);
    const amount = cents(input.amount);
    const last = await this.prisma.budgetLine.aggregate({
      where: { userId, year },
      _max: { order: true },
    });
    await this.prisma.budgetLine.create({
      data: {
        userId,
        year,
        label: input.label,
        category: input.category,
        rhythm: 'MONTH',
        recurring: false,
        amounts: Array.from({ length: 12 }, (_, i) => (i + 1 === input.month ? amount : 0)),
        order: (last._max.order ?? -1) + 1,
        actuals: input.paid
          ? { create: { date: parseDay(`${year}-${String(input.month).padStart(2, '0')}-01`), amount } }
          : undefined,
      },
    });
    return this.get(userId, year);
  }

  /** Reprend les dépenses récurrentes d'une autre année, sans leurs réels ni doublon. */
  async copy(userId: number, year: number, from: number) {
    checkYear(year);
    checkYear(from);
    if (from === year) throw new BadRequestException('Choisis une autre année à reprendre');
    const [source, current] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { userId, year: from, recurring: true },
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.budgetLine.findMany({ where: { userId, year } }),
    ]);
    if (!source.length) throw new NotFoundException(`Aucune dépense récurrente en ${from}`);
    const seen = new Set(current.map(sameLine));
    const next = Math.max(-1, ...current.map((l) => l.order)) + 1;
    const added = source.filter((l) => !seen.has(sameLine(l)));
    await this.prisma.budgetLine.createMany({
      data: added.map((l, i) => ({
        userId,
        year,
        label: l.label,
        category: l.category,
        rhythm: l.rhythm,
        recurring: true,
        amounts: l.amounts as number[],
        order: next + i,
      })),
    });
    return { ...(await this.get(userId, year)), copied: added.length };
  }

  /** Réel d'une ligne à une date (1er du mois ou lundi) ; null efface la saisie. */
  async setActual(userId: number, lineId: number, date: string, amount: number | null) {
    const line = await this.prisma.budgetLine.findFirst({ where: { id: lineId, userId } });
    if (!line) throw new NotFoundException('Dépense introuvable');
    const error = actualDateError(line.rhythm as Rhythm, line.year, date);
    if (error) throw new BadRequestException(error);
    const day = parseDay(date);
    if (amount === null)
      await this.prisma.budgetActual.deleteMany({ where: { lineId, date: day } });
    else
      await this.prisma.budgetActual.upsert({
        where: { lineId_date: { lineId, date: day } },
        create: { lineId, date: day, amount: cents(amount) },
        update: { amount: cents(amount) },
      });
    return this.get(userId, line.year);
  }
}
