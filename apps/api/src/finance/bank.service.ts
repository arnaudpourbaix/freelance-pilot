import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { addDays, formatDay, frenchDay, parseDay, today } from '../common/dates.js';
import { NotificationType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { INCREASE_DAYS, euros, importDue, type FinanceAlert } from './alerts.js';
import { OUTSIDE, defaultCategory, defaultRules, maskMemo, merchantOf, parseOfx, purchaseDay } from './bank.js';
import { PRO_TARGETS, SWAN_TYPES, defaultProTarget, parseSwanCsv, swanMerchant, swanType } from './pro.js';
import { TO_CLASSIFY, cents } from './budget.js';
import { monthlyTotal, overlaps, recurringPayments } from './recurring.js';
import { SAVINGS_GROUP, SAVINGS_NAMES } from './savings.js';
import { conditionFor, type Condition } from './conditions.js';
import { matchOperations, type ExternalOperation } from './external.js';
import { FinanceService } from './finance.service.js';

/** Qui a classé une opération. */
export const CLASSIFIED_BY = ['RULE', 'CONDITION', 'DEFAULT', 'MANUAL'] as const;
export type ClassifiedBy = (typeof CLASSIFIED_BY)[number];

/** Commerce des dépenses en espèces saisies à la main. */
export const CASH = 'ESPECES';

export type CashInput = { date: string; amount: number; label: string; category: string };

/** Catégories du foyer que l'appli traite à part : elles ne se renomment pas. */
const FIXED_CATEGORIES = [OUTSIDE, 'Inconnu', ...SAVINGS_NAMES];
const GROUP_RESERVED = `« ${SAVINGS_GROUP} » regroupe les trois épargnes : choisis un autre nom`;

/** Nom actuel de chaque catégorie renommée (ancien nom → nouveau). */
type Renames = Map<string, string>;

/** PERSO : compte du foyer (relevé OFX) ; PRO : compte de l'EURL (export CSV Swan). */
export const ACCOUNTS = ['PERSO', 'PRO'] as const;
export type Account = (typeof ACCOUNTS)[number];

/** Opération lue d'un relevé, prête à enregistrer (sans le classement). */
type Parsed = { fitid: string; posted: string; date: string; amount: number; label: string; memo: string; merchant: string };

/** Début de l'identifiant d'une opération venue d'un connecteur, absente de tout relevé importé. */
const EXTERNAL = 'ext-';

/** Opérations qu'une règle peut classer : toutes sauf celles classées à la main. */
const notManual: Prisma.BankTransactionWhereInput = {
  OR: [{ classifiedBy: null }, { classifiedBy: { not: 'MANUAL' } }],
};

/** Opérations que la règle d'un commerce peut classer : une règle avec conditions passe devant. */
const forMerchantRule: Prisma.BankTransactionWhereInput = {
  OR: [{ classifiedBy: null }, { classifiedBy: { notIn: ['MANUAL', 'CONDITION'] } }],
};

/** Dates d'une année civile. */
const yearRange = (year: number) => ({ gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) });

const view = (t: {
  id: number;
  fitid: string | null;
  date: Date;
  amount: number;
  label: string;
  memo: string;
  merchant: string;
  category: string | null;
  classifiedBy: string | null;
}) => ({
  id: t.id,
  date: formatDay(t.date),
  amount: t.amount,
  label: t.label,
  memo: t.memo,
  merchant: t.merchant,
  category: t.category,
  classifiedBy: t.classifiedBy as ClassifiedBy | null,
  /** Saisie à la main (espèces) : seule une telle opération se supprime. */
  cash: t.fitid === null,
});

/**
 * Opérations du compte du foyer, importées d'un relevé OFX, et leur classement par catégorie.
 * Un commerce inconnu reste « à classer » ; le classer peut créer une règle pour les suivantes.
 * Compte pro (export CSV Swan) : même fonctionnement, la catégorie étant le poste prévu
 * (charge, rémunération, cotisations…) auquel l'opération correspond.
 */
@Injectable()
export class BankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
  ) {}

  /** Après un changement du compte pro, les charges au réel reprennent ses opérations. */
  private async synced<T>(userId: number, account: Account, result: T): Promise<T> {
    if (account === 'PRO') await this.finance.syncActualCharges(userId);
    return result;
  }

  /**
   * Importe un relevé : OFX pour le compte du foyer, CSV Swan pour le compte pro. Les opérations
   * déjà connues (même identifiant) sont ignorées.
   */
  async import(userId: number, content: string, account: Account = 'PERSO') {
    let parsed: Parsed[];
    try {
      parsed = account === 'PRO' ? this.parsePro(content) : this.parsePerso(content);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (!parsed.length) throw new BadRequestException('Aucune opération dans ce relevé');
    const unique = [...new Map(parsed.map((o) => [o.fitid, o])).values()];
    const [rules, known, owner, renames, conditions] = await Promise.all([
      this.prisma.categoryRule.findMany({ where: { userId, account } }),
      this.prisma.bankTransaction.findMany({
        where: { userId, account, fitid: { in: unique.map((o) => o.fitid) } },
        select: { fitid: true },
      }),
      account === 'PRO' ? this.owner(userId) : null,
      this.renames(userId),
      account === 'PERSO' ? this.conditionRules(userId) : [],
    ]);
    const ruleOf = new Map(rules.map((r) => [r.merchant, r.category]));
    const seen = new Set(known.map((k) => k.fitid));
    let fresh = unique.filter((o) => !seen.has(o.fitid));
    if (account === 'PRO') fresh = await this.adoptExternal(userId, fresh);
    const data = fresh.map((o) => {
      const date = parseDay(o.date);
      const condition = conditionFor(conditions, { ...o, date });
      const rule = condition?.category ?? ruleOf.get(o.merchant);
      const byDefault = rule ? null : this.byDefault(account, o, owner, renames);
      return {
        userId,
        account,
        fitid: o.fitid,
        date,
        amount: Math.round(o.amount * 100) / 100,
        label: o.label,
        memo: o.memo,
        merchant: o.merchant,
        category: rule ?? byDefault,
        classifiedBy: condition ? 'CONDITION' : rule ? 'RULE' : byDefault ? 'DEFAULT' : null,
      };
    });
    const { count } = await this.prisma.bankTransaction.createMany({ data, skipDuplicates: true });
    const days = fresh.map((o) => o.posted).sort();
    return this.synced(userId, account, {
      added: count,
      known: parsed.length - count,
      toClassify: await this.prisma.bankTransaction.count({ where: { userId, account, category: null } }),
      from: days[0] ?? null,
      to: days.at(-1) ?? null,
    });
  }

  /**
   * Opérations d'un relevé déjà venues d'un connecteur : elles prennent l'identifiant du relevé
   * au lieu d'être ajoutées une seconde fois. Renvoie celles qui restent à ajouter.
   */
  private async adoptExternal(userId: number, ops: Parsed[]): Promise<Parsed[]> {
    const rows = await this.prisma.bankTransaction.findMany({
      where: { userId, account: 'PRO', fitid: { startsWith: EXTERNAL } },
    });
    if (!rows.length) return ops;
    const matched = matchOperations(ops, rows.map(view));
    const links = [...matched];
    if (links.length)
      await this.prisma.$executeRaw`
        UPDATE "BankTransaction" t SET "fitid" = v.fitid
        FROM unnest(${links.map(([, id]) => id)}::int[], ${links.map(([i]) => ops[i].fitid)}::text[]) AS v(id, fitid)
        WHERE t.id = v.id AND t."userId" = ${userId}`;
    return ops.filter((_, i) => !matched.has(i));
  }

  /**
   * Met le compte pro à jour avec toutes les opérations lues chez un service externe
   * (connecteur). Celles déjà importées d'un relevé sont reliées et gardent leur rattachement ;
   * les autres sont ajoutées. Une opération refusée n'est jamais ajoutée ; déjà importée, elle
   * passe en « Refusé », sauf si elle a été classée à la main.
   */
  async syncExternal(userId: number, all: ExternalOperation[]) {
    const account = 'PRO' as const;
    const [rules, rows, owner] = await Promise.all([
      this.prisma.categoryRule.findMany({ where: { userId, account } }),
      this.prisma.bankTransaction.findMany({ where: { userId, account, fitid: { not: null } } }),
      this.owner(userId),
    ]);
    const idOf = new Map(rows.flatMap((r) => (r.externalId ? [[r.externalId, r.id] as const] : [])));
    const fresh = all.filter((o) => !idOf.has(o.id));
    const unlinked = rows.filter((r) => !r.externalId).map(view);
    const matched = matchOperations(fresh, unlinked);
    const links = [...matched].map(([i, id]) => ({ id, externalId: fresh[i].id }));
    for (const l of links) idOf.set(l.externalId, l.id);

    const ruleOf = new Map(rules.map((r) => [r.merchant, r.category]));
    const data = fresh
      .filter((o, i) => !o.void && !matched.has(i))
      .map((o) => {
        const rule = ruleOf.get(o.merchant);
        const byDefault = rule ? null : (o.target ?? this.byDefault(account, o, owner, new Map()));
        return {
          userId,
          account,
          fitid: `${EXTERNAL}${o.id}`,
          externalId: o.id,
          date: parseDay(o.date),
          amount: Math.round(o.amount * 100) / 100,
          label: o.label,
          memo: o.memo,
          merchant: o.merchant,
          category: rule ?? byDefault,
          classifiedBy: rule ? 'RULE' : byDefault ? 'DEFAULT' : null,
        };
      });
    const voidIds = all.filter((o) => o.void).flatMap((o) => idOf.get(o.id) ?? []);

    const [, created, rejected] = await this.prisma.$transaction([
      this.prisma.$executeRaw`
        UPDATE "BankTransaction" t SET "externalId" = v.external
        FROM unnest(${links.map((l) => l.id)}::int[], ${links.map((l) => l.externalId)}::text[]) AS v(id, external)
        WHERE t.id = v.id AND t."userId" = ${userId}`,
      this.prisma.bankTransaction.createMany({ data, skipDuplicates: true }),
      // Fait établi par la banque : aucune règle ne doit le changer ensuite (MANUAL).
      this.prisma.bankTransaction.updateMany({
        where: { userId, id: { in: voidIds }, ...notManual },
        data: { category: PRO_TARGETS.REJECTED, classifiedBy: 'MANUAL' },
      }),
    ]);

    // Importées d'un relevé mais inconnues du service, sur la période qu'il couvre.
    const linked = new Set(links.map((l) => l.id));
    const days = all.filter((o) => !o.void).map((o) => o.date).sort();
    const unknown = unlinked
      .filter((r) => !linked.has(r.id) && r.category !== PRO_TARGETS.REJECTED)
      .filter((r) => days.length > 0 && r.date >= days[0] && r.date <= days.at(-1)!)
      .sort((a, b) => b.date.localeCompare(a.date));
    return this.synced(userId, account, {
      added: created.count,
      linked: links.length,
      rejected: rejected.count,
      toClassify: await this.prisma.bankTransaction.count({ where: { userId, account, category: null } }),
      unknown,
    });
  }

  private parsePerso(content: string): Parsed[] {
    return parseOfx(content).map((o) => ({
      fitid: o.fitid,
      posted: o.posted,
      date: purchaseDay(o.posted, o.memo),
      amount: o.amount,
      label: o.name.trim().replace(/\s+/g, ' ').slice(0, 200),
      memo: maskMemo(o.memo).trim().replace(/\s+/g, ' ').slice(0, 500),
      merchant: merchantOf(o.name, o.memo),
    }));
  }

  /** Swan : le libellé court est le type d'opération, le détail le libellé de la banque. */
  private parsePro(content: string): Parsed[] {
    return parseSwanCsv(content).map((o) => ({
      fitid: o.fitid,
      posted: o.posted,
      date: o.posted,
      amount: o.amount,
      label: SWAN_TYPES[o.type] ?? (o.type || 'Opération'),
      memo: maskMemo(o.name).trim().replace(/\s+/g, ' ').slice(0, 500),
      merchant: swanMerchant(o.name),
    }));
  }

  /**
   * Classement de départ : catégorie du budget (sous son nouveau nom si elle a été renommée),
   * ou poste prévu du compte pro.
   */
  private byDefault(
    account: Account,
    o: { merchant: string; amount: number; label: string; memo: string },
    owner: string | null,
    renames: Renames,
  ) {
    if (account === 'PRO')
      return defaultProTarget({ merchant: o.merchant, name: o.memo, type: swanType(o.label), amount: o.amount }, owner);
    const c = defaultCategory(o.merchant, o.amount);
    return c === null ? null : (renames.get(c) ?? c);
  }

  /** Catégories du foyer renommées : ancien nom → nouveau. */
  private async renames(userId: number): Promise<Renames> {
    const rows = await this.prisma.categoryRename.findMany({ where: { userId } });
    return new Map(rows.map((r) => [r.from, r.to]));
  }

  /**
   * Catégories du compte du foyer, toutes années : ce qui les utilise (opérations, règles,
   * lignes du budget), et les renommages, que les catégories proposées appliquent aussi.
   */
  async categories(userId: number) {
    const [txs, rules, conditions, lines, renames, created] = await Promise.all([
      this.prisma.bankTransaction.groupBy({
        by: ['category'],
        where: { userId, account: 'PERSO', category: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.categoryRule.groupBy({ by: ['category'], where: { userId, account: 'PERSO' }, _count: { _all: true } }),
      this.conditionRules(userId),
      this.prisma.budgetLine.groupBy({ by: ['category', 'year'], where: { userId }, _count: { _all: true } }),
      this.renames(userId),
      this.prisma.householdCategory.findMany({ where: { userId } }),
    ]);
    const exceptional = created.filter((c) => c.exceptional).map((c) => c.category);
    const parents = new Map(created.filter((c) => c.parent).map((c) => [c.category, c.parent!]));
    const use = new Map<string, { transactions: number; rules: number; lines: number; lineYears: number[] }>();
    const of = (name: string) => {
      if (!use.has(name)) use.set(name, { transactions: 0, rules: 0, lines: 0, lineYears: [] });
      return use.get(name)!;
    };
    for (const t of txs) of(t.category!).transactions = t._count._all;
    for (const r of rules) of(r.category).rules = r._count._all;
    for (const c of conditions) of(c.category).rules++;
    for (const l of lines) {
      const u = of(l.category);
      u.lines += l._count._all;
      u.lineYears.push(l.year);
    }
    for (const u of use.values()) u.lineYears.sort((a, b) => a - b);
    // Une catégorie créée ou marquée reste listée sans usage, comme celle qui a des
    // sous-catégories (sinon elles paraîtraient rangées sous une autre).
    for (const c of created) {
      of(c.category);
      if (c.parent) of(c.parent);
    }
    return {
      categories: [...use]
        .map(([name, u]) => ({
          name,
          ...u,
          fixed: FIXED_CATEGORIES.includes(name),
          exceptional: exceptional.includes(name),
          parent: parents.get(name) ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })),
      renames: Object.fromEntries(renames),
    };
  }

  /** Opérations du compte du foyer classées dans une catégorie, toutes années, les plus récentes d'abord. */
  async categoryTransactions(userId: number, category: string) {
    const rows = await this.prisma.bankTransaction.findMany({
      where: { userId, account: 'PERSO', category },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    return { category, transactions: rows.map(view) };
  }

  /** Marque une catégorie du foyer exceptionnelle, ou la démarque. */
  async setExceptional(userId: number, category: string, exceptional: boolean) {
    if (FIXED_CATEGORIES.includes(category))
      throw new BadRequestException(`« ${category} » est traitée à part : elle ne se marque pas`);
    await this.prisma.householdCategory.upsert({
      where: { userId_category: { userId, category } },
      create: { userId, category, exceptional },
      update: { exceptional },
    });
    return { category, exceptional };
  }

  /**
   * Rattache une catégorie du foyer à une catégorie parente (null : la détache). Un seul
   * niveau : le parent n'a pas lui-même de parent, et une catégorie qui a des sous-catégories
   * ne se rattache pas.
   */
  async setParent(userId: number, category: string, parent: string | null) {
    const special = [...FIXED_CATEGORIES, TO_CLASSIFY];
    if (special.includes(category) || (parent !== null && special.includes(parent)))
      throw new BadRequestException(
        `« ${special.includes(category) ? category : parent} » est traitée à part : elle n'a ni parent ni sous-catégorie`,
      );
    if (parent === category) throw new BadRequestException('Une catégorie ne se rattache pas à elle-même');
    if (parent !== null) {
      const [children] = await Promise.all([
        this.prisma.householdCategory.count({ where: { userId, parent: category } }),
        this.checkParent(userId, parent),
      ]);
      if (children > 0)
        throw new BadRequestException(`« ${category} » a des sous-catégories : elle ne se rattache pas à une autre`);
    }
    await this.prisma.householdCategory.upsert({
      where: { userId_category: { userId, category } },
      create: { userId, category, parent },
      update: { parent },
    });
    return { category, parent };
  }

  /** Parent possible : une catégorie connue, de premier niveau, pas traitée à part. */
  private async checkParent(userId: number, parent: string) {
    if ([...FIXED_CATEGORIES, TO_CLASSIFY].includes(parent))
      throw new BadRequestException(`« ${parent} » est traitée à part : elle n'a pas de sous-catégorie`);
    const [used, rows, children] = await Promise.all([
      this.uses(userId, parent),
      this.prisma.householdCategory.findMany({ where: { userId, category: parent } }),
      this.prisma.householdCategory.count({ where: { userId, parent } }),
    ]);
    if (rows.length === 0 && children === 0 && used.every((n) => n === 0))
      throw new NotFoundException(`« ${parent} » introuvable`);
    if (rows[0]?.parent)
      throw new BadRequestException(`« ${parent} » est déjà une sous-catégorie de « ${rows[0].parent} »`);
  }

  /** Usages d'une catégorie du foyer : opérations, règles, lignes du budget. */
  private uses(userId: number, category: string) {
    const p = this.prisma;
    return Promise.all([
      p.bankTransaction.count({ where: { userId, account: 'PERSO', category } }),
      p.categoryRule.count({ where: { userId, account: 'PERSO', category } }),
      p.conditionRule.count({ where: { userId, category } }),
      p.budgetLine.count({ where: { userId, category } }),
    ]);
  }

  /**
   * Crée une catégorie du foyer, sans usage pour l'instant ; exceptionnelle si demandé, et
   * rattachée à une catégorie parente si elle est donnée.
   */
  async createCategory(userId: number, category: string, exceptional: boolean, parent: string | null = null) {
    if (FIXED_CATEGORIES.includes(category) || category === TO_CLASSIFY)
      throw new BadRequestException(`« ${category} » est traitée à part : choisis un autre nom`);
    if (category === SAVINGS_GROUP) throw new BadRequestException(GROUP_RESERVED);
    const [used, existing] = await Promise.all([
      this.uses(userId, category),
      this.prisma.householdCategory.count({ where: { userId, category } }),
    ]);
    if (existing > 0 || used.some((n) => n > 0)) throw new ConflictException(`« ${category} » existe déjà`);
    if (parent !== null) await this.checkParent(userId, parent);
    await this.prisma.householdCategory.create({ data: { userId, category, exceptional, parent } });
    return { category, exceptional, parent };
  }

  /** Supprime une catégorie du foyer inutilisée (créée ou marquée, sans opération, règle ni ligne). */
  async removeCategory(userId: number, category: string) {
    const used = await this.uses(userId, category);
    if (used.some((n) => n > 0))
      throw new ConflictException(`« ${category} » est utilisée : renomme-la vers une autre pour la fusionner`);
    const [deleted, detached] = await this.prisma.$transaction([
      this.prisma.householdCategory.deleteMany({ where: { userId, category } }),
      // Ses sous-catégories redeviennent de premier niveau.
      this.prisma.householdCategory.updateMany({ where: { userId, parent: category }, data: { parent: null } }),
    ]);
    if (deleted.count === 0 && detached.count === 0) throw new NotFoundException('Catégorie introuvable');
  }

  /**
   * Renomme une catégorie du foyer partout : opérations, règles, lignes du budget de toutes les
   * années. Vers une catégorie existante : les deux sont fusionnées. Le renommage est gardé pour
   * que le classement de départ des prochains relevés prenne le nouveau nom.
   */
  async renameCategory(userId: number, from: string, to: string) {
    if (from === to) throw new BadRequestException('Le nouveau nom est le même');
    if (FIXED_CATEGORIES.includes(from) || FIXED_CATEGORIES.includes(to))
      throw new BadRequestException(`« ${FIXED_CATEGORIES.includes(from) ? from : to} » est traitée à part : elle ne se renomme pas, et rien ne se renomme vers elle`);
    if (to === SAVINGS_GROUP) throw new BadRequestException(GROUP_RESERVED);
    const p = this.prisma;
    const used = await Promise.all([
      p.bankTransaction.count({ where: { userId, account: 'PERSO', category: from } }),
      p.categoryRule.count({ where: { userId, account: 'PERSO', category: from } }),
      p.conditionRule.count({ where: { userId, category: from } }),
      p.budgetLine.count({ where: { userId, category: from } }),
      // Créée dans les Paramètres, sans usage encore.
      p.householdCategory.count({ where: { userId, category: from } }),
    ]);
    if (used.every((n) => n === 0)) throw new NotFoundException('Catégorie introuvable');
    // Fusion dans une catégorie existante : elle garde sa marque d'exceptionnelle ; un nouveau
    // nom reprend celle de l'ancien.
    const target = await Promise.all([
      p.bankTransaction.count({ where: { userId, account: 'PERSO', category: to } }),
      p.categoryRule.count({ where: { userId, account: 'PERSO', category: to } }),
      p.conditionRule.count({ where: { userId, category: to } }),
      p.budgetLine.count({ where: { userId, category: to } }),
      p.householdCategory.count({ where: { userId, category: to } }),
    ]);
    const merge = target.some((n) => n > 0);
    // « from » n'existe que par un renommage (X → from) : ces renommages mènent maintenant à
    // « to », inutile d'en garder un pour « from » (revenir à X n'en laisse aucun).
    const renamed = (await p.categoryRename.count({ where: { userId, to: from } })) > 0;
    // Fusion dans une sous-catégorie d'une autre : les sous-catégories de « from » passent sous
    // son parent (un seul niveau).
    const toParent = (await p.householdCategory.findFirst({ where: { userId, category: to } }))?.parent ?? null;
    const childrenParent = toParent !== null && toParent !== from ? toParent : to;
    const [transactions, rules, conditions, lines] = await p.$transaction([
      p.bankTransaction.updateMany({ where: { userId, account: 'PERSO', category: from }, data: { category: to } }),
      p.categoryRule.updateMany({ where: { userId, account: 'PERSO', category: from }, data: { category: to } }),
      p.conditionRule.updateMany({ where: { userId, category: from }, data: { category: to } }),
      p.budgetLine.updateMany({ where: { userId, category: from }, data: { category: to } }),
      // Les anciens noms qui menaient à « from » mènent maintenant à « to » ; revenir à un
      // ancien nom efface son renommage.
      p.categoryRename.updateMany({ where: { userId, to: from }, data: { to } }),
      p.categoryRename.deleteMany({ where: { userId, from: to } }),
      renamed
        ? p.categoryRename.deleteMany({ where: { userId, from } })
        : p.categoryRename.upsert({
            where: { userId_from: { userId, from } },
            create: { userId, from, to },
            update: { to },
          }),
      merge
        ? p.householdCategory.deleteMany({ where: { userId, category: from } })
        : p.householdCategory.updateMany({ where: { userId, category: from }, data: { category: to } }),
      // Ses sous-catégories suivent le nouveau nom ; fusionnée dans une de ses sous-catégories,
      // celle-ci redevient de premier niveau (elle ne peut pas être son propre parent).
      p.householdCategory.updateMany({ where: { userId, parent: from }, data: { parent: childrenParent } }),
      p.householdCategory.updateMany({ where: { userId, category: to, parent: to }, data: { parent: null } }),
    ]);
    return { transactions: transactions.count, rules: rules.count + conditions.count, lines: lines.count };
  }

  /** Nom du gérant, pour reconnaître sa rémunération sur le compte pro. */
  private async owner(userId: number) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  }

  /** Opérations d'un mois, les plus récentes d'abord, avec l'état du classement. */
  async list(userId: number, year: number, month: number, account: Account = 'PERSO') {
    const from = new Date(Date.UTC(year, month - 1, 1));
    const to = new Date(Date.UTC(year, month, 1));
    const [rows, toClassify, bounds] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { userId, account, date: { gte: from, lt: to } },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.bankTransaction.count({ where: { userId, account, category: null, date: yearRange(year) } }),
      this.bounds(userId, account),
    ]);
    return { year, month, transactions: rows.map(view), toClassify, ...bounds };
  }

  /** Première et dernière opération importée (les espèces ne comptent pas). */
  async bounds(userId: number, account: Account = 'PERSO') {
    const b = await this.prisma.bankTransaction.aggregate({
      where: { userId, account, fitid: { not: null } },
      _min: { date: true },
      _max: { date: true },
    });
    return {
      firstDay: b._min.date ? formatDay(b._min.date) : null,
      lastDay: b._max.date ? formatDay(b._max.date) : null,
    };
  }

  /**
   * Paiements mensuels du compte du foyer, sur les douze mois avant la dernière opération
   * importée : leur coût, leurs hausses, et ceux qui font peut-être double emploi.
   */
  async recurring(userId: number) {
    const { lastDay } = await this.bounds(userId);
    if (!lastDay) return { lastDay, monthly: 0, items: [], overlaps: [] };
    const rows = await this.prisma.bankTransaction.findMany({
      where: {
        userId,
        account: 'PERSO',
        fitid: { not: null },
        amount: { lt: 0 },
        date: { gte: addDays(parseDay(lastDay), -366) },
      },
      select: { merchant: true, date: true, amount: true, category: true },
    });
    const items = recurringPayments(
      rows.map((r) => ({ ...r, date: formatDay(r.date), amount: -r.amount })),
      lastDay,
    );
    return { lastDay, monthly: monthlyTotal(items), items, overlaps: overlaps(items) };
  }

  /** Hausses récentes des paiements récurrents en cours. */
  private async increaseAlerts(userId: number, day: Date): Promise<FinanceAlert[]> {
    const since = formatDay(addDays(day, -INCREASE_DAYS));
    const { items } = await this.recurring(userId);
    return items.flatMap(({ supplier, active, increase }) =>
      active && increase && increase.since >= since
        ? {
            type: NotificationType.RECURRING_INCREASE,
            message: `${supplier} : ${euros(increase.to)} prélevés le ${frenchDay(parseDay(increase.since))} au lieu de ${euros(increase.from)}`,
            dedupeKey: `RECURRING_INCREASE:${userId}:${supplier}:${increase.since}:${increase.to}`,
          }
        : [],
    );
  }

  /** Alertes du compte : relevés à importer, paiements récurrents en hausse. */
  async alerts(userId: number, now = new Date()): Promise<FinanceAlert[]> {
    const day = today(now);
    return [...(await this.importAlerts(userId, day)), ...(await this.increaseAlerts(userId, day))];
  }

  /**
   * Comptes sans relevé importé depuis plus de 30 jours. Compte pro : une synchronisation d'un
   * connecteur vaut un import. La clé suit le mois : l'alerte lue revient le mois suivant.
   */
  private async importAlerts(userId: number, day: Date): Promise<FinanceAlert[]> {
    const [imports, connection] = await Promise.all([
      this.prisma.bankTransaction.groupBy({
        by: ['account'],
        where: { userId, fitid: { not: null } },
        _max: { createdAt: true },
      }),
      this.prisma.connection.findFirst({ where: { userId }, select: { lastSyncAt: true } }),
    ]);
    return imports.flatMap(({ account, _max }) => {
      const pro = account === 'PRO';
      const dates = [_max.createdAt, pro ? connection?.lastSyncAt : null].filter((d) => d != null);
      const last = dates.length ? today(new Date(Math.max(...dates.map((d) => d.getTime())))) : null;
      if (!importDue(last, day)) return [];
      const what = pro && connection ? 'synchronise Hiway ou importe un relevé' : 'importe un relevé';
      return {
        type: NotificationType.IMPORT_REMINDER,
        message: `${pro ? 'Compte pro' : 'Compte du foyer'} pas à jour depuis le ${frenchDay(last!)} : ${what}`,
        dedupeKey: `IMPORT_REMINDER:${userId}:${account}:${day.getUTCFullYear()}-${day.getUTCMonth() + 1}`,
      };
    });
  }

  /**
   * Opérations à classer de l'année, regroupées par commerce (le plus d'opérations d'abord), et
   * combien il en reste à classer les autres années.
   */
  async toClassify(userId: number, year: number, account: Account = 'PERSO') {
    const [rows, all] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { userId, account, category: null, date: yearRange(year) },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.bankTransaction.findMany({ where: { userId, account, category: null }, select: { date: true } }),
    ]);
    const others = new Map<number, number>();
    for (const { date } of all) {
      const y = date.getUTCFullYear();
      if (y !== year) others.set(y, (others.get(y) ?? 0) + 1);
    }
    return {
      groups: groupByMerchant(rows),
      otherYears: [...others.entries()].map(([y, count]) => ({ year: y, count })).sort((a, b) => b.year - a.year),
    };
  }

  /** Opérations d'une année, pour rapprocher celles du compte pro des postes prévus. */
  async year(userId: number, year: number, account: Account = 'PERSO') {
    const [rows, bounds] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { userId, account, date: yearRange(year) },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      }),
      this.bounds(userId, account),
    ]);
    return { year, transactions: rows.map(view), ...bounds };
  }

  /**
   * Classe une opération. remember : crée (ou change) la règle de son commerce, qui reclasse
   * aussi ses autres opérations sauf celles classées à la main. Sinon, seule cette opération
   * change, et aucune règle ne la reclassera. null : la remet à classer.
   */
  async classify(userId: number, id: number, category: string | null, remember: boolean) {
    const t = await this.prisma.bankTransaction.findFirst({ where: { id, userId } });
    if (!t) throw new NotFoundException('Opération introuvable');
    if (category !== null && remember && t.fitid !== null) {
      await this.prisma.bankTransaction.update({ where: { id }, data: { classifiedBy: null } });
      return this.applyRule(userId, t.account as Account, t.merchant, category);
    }
    await this.prisma.bankTransaction.update({
      where: { id },
      data: { category, classifiedBy: category === null ? null : 'MANUAL' },
    });
    return this.synced(userId, t.account as Account, { updated: 1 });
  }

  /**
   * Classe les opérations à classer d'un commerce, avec ou sans règle pour les suivantes. Sans
   * règle et avec year : seulement celles de l'année (les opérations affichées).
   */
  async classifyMerchant(
    userId: number,
    merchant: string,
    category: string,
    remember: boolean,
    year?: number,
    account: Account = 'PERSO',
  ) {
    if (remember) return this.applyRule(userId, account, merchant, category);
    const { count } = await this.prisma.bankTransaction.updateMany({
      where: { userId, account, merchant, category: null, ...(year ? { date: yearRange(year) } : {}) },
      data: { category, classifiedBy: 'MANUAL' },
    });
    return this.synced(userId, account, { updated: count });
  }

  /** Crée ou change la règle d'un commerce et l'applique à ses opérations non classées à la main. */
  private async applyRule(userId: number, account: Account, merchant: string, category: string) {
    if (account === 'PRO' && category === PRO_TARGETS.REJECTED)
      throw new BadRequestException('Un refus vaut pour une opération seulement : il ne se mémorise pas');
    const [, { count }] = await this.prisma.$transaction([
      this.prisma.categoryRule.upsert({
        where: { userId_account_merchant: { userId, account, merchant } },
        create: { userId, account, merchant, category },
        update: { category },
      }),
      this.prisma.bankTransaction.updateMany({
        where: { userId, account, merchant, fitid: { not: null }, ...forMerchantRule },
        data: { category, classifiedBy: 'RULE' },
      }),
    ]);
    return this.synced(userId, account, { updated: count });
  }

  /** Dépense en espèces : opération saisie à la main, déjà classée. */
  async addCash(userId: number, input: CashInput) {
    const date = parseDay(input.date);
    if (Number.isNaN(date.getTime()) || formatDay(date) !== input.date)
      throw new BadRequestException('Date invalide');
    const t = await this.prisma.bankTransaction.create({
      data: {
        userId,
        date,
        amount: -cents(input.amount),
        label: input.label,
        merchant: CASH,
        category: input.category,
        classifiedBy: 'MANUAL',
      },
    });
    return view(t);
  }

  /** Supprime une dépense en espèces ; une opération importée ne se supprime pas. */
  async remove(userId: number, id: number) {
    const t = await this.prisma.bankTransaction.findFirst({ where: { id, userId } });
    if (!t) throw new NotFoundException('Opération introuvable');
    if (t.fitid !== null)
      throw new BadRequestException('Une opération importée du relevé ne se supprime pas : change sa catégorie');
    await this.prisma.bankTransaction.delete({ where: { id } });
  }

  /**
   * Classement automatique du compte du foyer (sans règle mémorisée), catégories sous leur
   * nouveau nom si elles ont été renommées.
   */
  async defaultRules(userId: number) {
    const renames = await this.renames(userId);
    return defaultRules().map((r) => ({ ...r, category: renames.get(r.category) ?? r.category }));
  }

  /** Règles de classement, avec le nombre d'opérations qu'elles classent. */
  async rules(userId: number, account: Account = 'PERSO') {
    const [rules, counts] = await Promise.all([
      this.prisma.categoryRule.findMany({ where: { userId, account }, orderBy: { merchant: 'asc' } }),
      this.prisma.bankTransaction.groupBy({
        by: ['merchant'],
        where: { userId, account, classifiedBy: 'RULE' },
        _count: { _all: true },
      }),
    ]);
    const countOf = new Map(counts.map((c) => [c.merchant, c._count._all]));
    return rules.map((r) => ({
      id: r.id,
      merchant: r.merchant,
      category: r.category,
      count: countOf.get(r.merchant) ?? 0,
    }));
  }

  /** Opérations que classe une règle de commerce : celles que compte la liste des règles. */
  async ruleTransactions(userId: number, id: number) {
    const rule = await this.prisma.categoryRule.findFirst({ where: { id, userId } });
    if (!rule) throw new NotFoundException('Règle introuvable');
    const rows = await this.prisma.bankTransaction.findMany({
      where: { userId, account: rule.account, merchant: rule.merchant, classifiedBy: 'RULE' },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    return rows.map(view);
  }

  async updateRule(userId: number, id: number, category: string) {
    const rule = await this.prisma.categoryRule.findFirst({ where: { id, userId } });
    if (!rule) throw new NotFoundException('Règle introuvable');
    return this.applyRule(userId, rule.account as Account, rule.merchant, category);
  }

  /**
   * Supprime une règle : ses opérations reprennent le classement de départ (ou redeviennent
   * à classer) ; celles classées à la main ne changent pas.
   */
  async removeRule(userId: number, id: number) {
    const rule = await this.prisma.categoryRule.findFirst({ where: { id, userId } });
    if (!rule) throw new NotFoundException('Règle introuvable');
    const account = rule.account as Account;
    const [ops, owner, renames] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { userId, account, merchant: rule.merchant, classifiedBy: 'RULE' },
        select: { id: true, amount: true, label: true, memo: true },
      }),
      account === 'PRO' ? this.owner(userId) : null,
      this.renames(userId),
    ]);
    // Le classement de départ dépend surtout du commerce et du signe : quelques groupes.
    const byCategory = new Map<string | null, number[]>();
    for (const o of ops) {
      const c = this.byDefault(account, { merchant: rule.merchant, ...o }, owner, renames);
      byCategory.set(c, [...(byCategory.get(c) ?? []), o.id]);
    }
    await this.prisma.$transaction([
      this.prisma.categoryRule.delete({ where: { id } }),
      ...[...byCategory].map(([category, ids]) =>
        this.prisma.bankTransaction.updateMany({
          where: { id: { in: ids } },
          data: { category, classifiedBy: category ? 'DEFAULT' : null },
        }),
      ),
    ]);
    await this.synced(userId, account, null);
  }

  /** Règles avec conditions du compte du foyer, dans l'ordre où elles s'appliquent. */
  private conditionRules(userId: number) {
    return this.prisma.conditionRule.findMany({ where: { userId }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  }

  /** Les mêmes, avec le nombre d'opérations que chacune classe. */
  async conditions(userId: number) {
    const [rules, ops] = await Promise.all([
      this.conditionRules(userId),
      this.prisma.bankTransaction.findMany({
        where: { userId, account: 'PERSO', classifiedBy: 'CONDITION' },
        select: { merchant: true, amount: true, date: true },
      }),
    ]);
    const counts = new Map<number, number>();
    for (const o of ops) {
      const c = conditionFor(rules, o);
      if (c) counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
    }
    return rules.map(({ id, text, minAmount, maxAmount, days, category }) => ({
      id,
      text,
      minAmount,
      maxAmount,
      days,
      category,
      count: counts.get(id) ?? 0,
    }));
  }

  /** Opérations que classe une règle avec conditions : la première remplie l'emporte. */
  async conditionTransactions(userId: number, id: number) {
    const [rules, rows] = await Promise.all([
      this.conditionRules(userId),
      this.prisma.bankTransaction.findMany({
        where: { userId, account: 'PERSO', classifiedBy: 'CONDITION' },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      }),
    ]);
    if (!rules.some((r) => r.id === id)) throw new NotFoundException('Règle introuvable');
    return rows.filter((o) => conditionFor(rules, o)?.id === id).map(view);
  }

  /** Ajoute une règle avec conditions, à la suite des autres. */
  async addCondition(userId: number, input: Condition) {
    this.checkCondition(input);
    const rules = await this.conditionRules(userId);
    const position = (rules.at(-1)?.position ?? 0) + 1;
    return this.changeConditions(userId, rules, [...rules, input], [
      this.prisma.conditionRule.create({ data: { ...input, position, userId } }),
    ]);
  }

  async updateCondition(userId: number, id: number, input: Condition) {
    this.checkCondition(input);
    const { rules, index } = await this.findCondition(userId, id);
    return this.changeConditions(userId, rules, rules.with(index, { ...rules[index], ...input }), [
      this.prisma.conditionRule.update({ where: { id }, data: input }),
    ]);
  }

  async removeCondition(userId: number, id: number) {
    const { rules, index } = await this.findCondition(userId, id);
    return this.changeConditions(userId, rules, rules.toSpliced(index, 1), [
      this.prisma.conditionRule.delete({ where: { id } }),
    ]);
  }

  /** Fait passer une règle avant la précédente ; la première ne bouge pas. */
  async raiseCondition(userId: number, id: number) {
    const { rules, index } = await this.findCondition(userId, id);
    if (index === 0) return { updated: 0 };
    const after = rules.toSpliced(index - 1, 2, rules[index], rules[index - 1]);
    return this.changeConditions(
      userId,
      rules,
      after,
      after.map((r, i) => this.prisma.conditionRule.update({ where: { id: r.id }, data: { position: i + 1 } })),
    );
  }

  private async findCondition(userId: number, id: number) {
    const rules = await this.conditionRules(userId);
    const index = rules.findIndex((r) => r.id === id);
    if (index < 0) throw new NotFoundException('Règle introuvable');
    return { rules, index };
  }

  private checkCondition({ minAmount, maxAmount, days }: Condition) {
    if (minAmount === null && maxAmount === null && days === null)
      throw new BadRequestException('Ajoute une condition de montant ou de jour');
    if (minAmount !== null && maxAmount !== null && minAmount >= maxAmount)
      throw new BadRequestException('Le montant minimum doit être inférieur au maximum');
  }

  /**
   * Enregistre un changement des règles avec conditions, et reclasse les seules opérations dont
   * il change le résultat. Celles classées à la main ne changent pas ; celles qui ne remplissent
   * plus aucune règle reprennent la règle de leur commerce, sinon le classement de départ.
   */
  private async changeConditions(
    userId: number,
    before: Condition[],
    after: Condition[],
    writes: Prisma.PrismaPromise<unknown>[],
  ) {
    const account = 'PERSO' as const;
    const [ops, rules, renames] = await Promise.all([
      this.prisma.bankTransaction.findMany({
        where: { userId, account, fitid: { not: null }, amount: { lt: 0 }, ...notManual },
      }),
      this.prisma.categoryRule.findMany({ where: { userId, account } }),
      this.renames(userId),
    ]);
    const ruleOf = new Map(rules.map((r) => [r.merchant, r.category]));
    const groups = new Map<string, { data: { category: string | null; classifiedBy: ClassifiedBy | null }; ids: number[] }>();
    for (const o of ops) {
      const was = conditionFor(before, o)?.category ?? null;
      const now = conditionFor(after, o)?.category ?? null;
      if (was === now || (now === null && o.classifiedBy !== 'CONDITION')) continue;
      const rule = ruleOf.get(o.merchant);
      const category = now ?? rule ?? this.byDefault(account, o, null, renames);
      const classifiedBy = now ? 'CONDITION' : rule ? 'RULE' : category ? 'DEFAULT' : null;
      const key = JSON.stringify([category, classifiedBy]);
      if (!groups.has(key)) groups.set(key, { data: { category, classifiedBy }, ids: [] });
      groups.get(key)!.ids.push(o.id);
    }
    await this.prisma.$transaction([
      ...writes,
      ...[...groups.values()].map(({ data, ids }) =>
        this.prisma.bankTransaction.updateMany({ where: { userId, id: { in: ids } }, data }),
      ),
    ]);
    return { updated: [...groups.values()].reduce((n, g) => n + g.ids.length, 0) };
  }
}

/** Opérations regroupées par commerce, le plus d'opérations d'abord. */
function groupByMerchant(rows: Parameters<typeof view>[0][]) {
  const groups = new Map<string, ReturnType<typeof view>[]>();
  for (const r of rows) {
    if (!groups.has(r.merchant)) groups.set(r.merchant, []);
    groups.get(r.merchant)!.push(view(r));
  }
  return [...groups.entries()]
    .map(([merchant, transactions]) => ({
      merchant,
      count: transactions.length,
      total: Math.round(transactions.reduce((s, t) => s + t.amount, 0) * 100) / 100,
      transactions,
    }))
    .sort((a, b) => b.count - a.count || Math.abs(b.total) - Math.abs(a.total));
}
