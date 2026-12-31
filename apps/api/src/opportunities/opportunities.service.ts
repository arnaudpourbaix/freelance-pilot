import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import {
  assertContacts,
  contactRef,
  interviewContactsInclude,
  opportunityContactsInclude,
} from '../common/contacts.js';
import { formatDay, parseDay, today } from '../common/dates.js';
import {
  assertCampaign,
  assertCompany,
  assertStage,
} from '../common/ownership.js';
import {
  formatRound,
  interviewProgress,
  isHeld,
  nextInterviewDate,
  interviewSummarySelect,
} from '../common/interviews.js';
import {
  recordStageChange,
  stageChangesInclude,
} from '../common/stage-history.js';
import { CLOSED_KINDS, openStageFilter, stageRef } from '../common/stages.js';
import {
  type Contact,
  contactDates,
  contactsOf,
  followUp,
  type FollowUpSettings,
  followUpSettingsSelect,
  validDates,
} from '../common/follow-up.js';
import type { StageKind } from '../generated/prisma/enums.js';
import { searchIn } from '../common/search.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  destinationOf,
  transitByPlace,
  TransitTimes,
} from '../transit/transit.js';
import type {
  CreateOpportunityDto,
  ListOpportunitiesQuery,
  UpdateOpportunityDto,
} from './dto.js';

const MISSING_PARTY = "Renseigner au moins l'entreprise ou l'intermédiaire.";

/** L'adresse de l'entreprise sert de destination au trajet (voir transitOf). */
const companyRef = {
  select: { id: true, name: true, address: true },
} as const;
/** L'intermédiaire s'affiche avec son type, porté par l'entreprise. */
const intermediaryRef = {
  select: { id: true, name: true, intermediaryType: true },
} as const;
const campaignRef = {
  select: { id: true, name: true, endDate: true },
} as const;

const listInclude = {
  stage: stageRef,
  company: companyRef,
  intermediary: intermediaryRef,
  contacts: opportunityContactsInclude,
  campaign: campaignRef,
  tags: { select: { name: true }, orderBy: { name: 'asc' } },
  interactions: { select: { date: true, answered: true } },
  actions: {
    where: { doneAt: null },
    select: { id: true, label: true, dueDate: true },
  },
  interviews: interviewSummarySelect,
} satisfies Prisma.OpportunityInclude;

const day = (d: Date | null) => (d ? formatDay(d) : null);

/** Date de fin au format jour (AAAA-MM-JJ), comme partout ailleurs. */
const formatCampaign = (c: {
  id: number;
  name: string;
  endDate: Date | null;
}) => ({
  ...c,
  endDate: day(c.endDate),
});

/** Tri des actions ouvertes : échéance la plus proche d'abord, sans date en dernier. */
function sortOpen<T extends { id: number; dueDate: Date | null }>(
  actions: T[],
): T[] {
  return [...actions].sort((a, b) => {
    if (!a.dueDate) return b.dueDate ? 1 : a.id - b.id;
    if (!b.dueDate) return -1;
    return a.dueDate.getTime() - b.dueDate.getTime() || a.id - b.id;
  });
}

/** Action ouverte la plus urgente. */
function nextAction(
  actions: { id: number; label: string; dueDate: Date | null }[],
) {
  const first = sortOpen(actions)[0];
  return first
    ? { id: first.id, label: first.label, dueDate: day(first.dueDate) }
    : null;
}

/** Date de relance ou d'échéance saisie, avec son jour de saisie ; undefined = inchangée. */
function dateWithSetOn(
  field: 'followUp' | 'responseDue',
  value: string | null | undefined,
) {
  if (value === undefined) return {};
  return {
    [`${field}At`]: value ? parseDay(value) : null,
    [`${field}SetOn`]: value ? today() : null,
  };
}

type FollowUpSource = {
  stage: { kind: StageKind };
  interactions: Contact[];
  interviews: Parameters<typeof isHeld>[0][];
  followUpAt: Date | null;
  followUpSetOn: Date | null;
  responseDueAt: Date | null;
  responseDueSetOn: Date | null;
};

/**
 * Premier et dernier contact (échanges du journal et tours ayant eu lieu),
 * dernière réponse, prochain entretien prévu, et relance : dates saisies encore
 * valables et état.
 */
function contactSummary(o: FollowUpSource, settings: FollowUpSettings) {
  const now = today();
  const next = nextInterviewDate(o.interviews, now);
  const input = {
    closed: CLOSED_KINDS.includes(o.stage.kind),
    contacts: contactsOf(o.interactions, o.interviews.filter(isHeld)),
    upcomingInterview: next !== null,
    followUpAt: o.followUpAt,
    followUpSetOn: o.followUpSetOn,
    responseDueAt: o.responseDueAt,
    responseDueSetOn: o.responseDueSetOn,
  };
  const { first, last, lastReply } = contactDates(input.contacts);
  const valid = validDates(input);
  const f = followUp(input, now, settings);
  return {
    firstContactAt: day(first),
    lastContactAt: day(last),
    /** Dernière réponse obtenue (échange répondu ou entretien ayant eu lieu). */
    lastReplyAt: day(lastReply),
    nextInterviewAt: day(next),
    /** Relance prévue saisie sur la piste (null : calculée). */
    followUpAt: day(valid.followUpAt),
    /** Date au-delà de laquelle, sans réponse, la candidature est non retenue. */
    responseDueAt: day(valid.responseDueAt),
    followUp: {
      status: f.status,
      date: day(f.date),
      planned: f.planned,
      reason: f.reason,
    },
  };
}

type TransitSource = {
  location: string | null;
  company: { address: string | null } | null;
};

/** Adresse saisie de l'entreprise (lieu exact), ou null. */
const companyAddress = (o: TransitSource) =>
  o.company?.address?.trim().replace(/\s+/g, ' ') || null;

/** Destination du trajet d'une piste : adresse de l'entreprise, sinon lieu de l'annonce. */
const destination = (o: TransitSource) =>
  companyAddress(o) ?? destinationOf(o.location);

@Injectable()
export class OpportunitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transit: TransitTimes,
  ) {}

  /**
   * Trajet en transports en commun depuis l'adresse de départ, par piste. Destination :
   * l'adresse saisie de l'entreprise, toujours calculée ; sinon le lieu de l'annonce,
   * sans trajet s'il ne précise rien de plus que la ville de départ (isHomeCity).
   * `transitTo` : l'adresse de l'entreprise quand c'est elle la destination.
   */
  private async transitOf(userId: number, pistes: TransitSource[]) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { homeAddress: true },
    });
    const exact = new Set(
      pistes.map(companyAddress).filter((a): a is string => !!a),
    );
    const minutesOf = await transitByPlace(
      this.transit,
      userId,
      user.homeAddress,
      pistes.map(destination).filter((d): d is string => !!d),
      exact,
    );
    return (o: TransitSource) => {
      const place = destination(o);
      return {
        transitMinutes: place ? (minutesOf.get(place) ?? null) : null,
        transitTo: companyAddress(o),
      };
    };
  }

  async list(userId: number, query: ListOpportunitiesQuery) {
    const where: Prisma.OpportunityWhereInput = { userId };
    if (query.campaignId) where.campaignId = query.campaignId;
    const stageFilters: Prisma.OpportunityWhereInput[] = [];
    if (query.stageIds?.length)
      stageFilters.push({ stageId: { in: query.stageIds } });
    if (query.active) stageFilters.push(openStageFilter);
    if (stageFilters.length) where.AND = stageFilters;

    const [all, companyCounts, settings] = await Promise.all([
      this.prisma.opportunity.findMany({
        where,
        include: listInclude,
        orderBy: { updatedAt: 'desc' },
      }),
      // Doublons cherchés au sein d'une même campagne.
      this.prisma.opportunity.groupBy({
        by: ['campaignId', 'companyId'],
        where: { userId, companyId: { not: null } },
        _count: { _all: true },
      }),
      this.settings(userId),
    ]);
    // Recherche sans accents ni casse : faite ici, Postgres distingue les accents.
    const { q } = query;
    const rows = !q
      ? all
      : all.filter((o) =>
          searchIn(q, [
            o.reference,
            o.title,
            o.location,
            o.company?.name,
            o.intermediary?.name,
            ...o.contacts.map((c) => c.contact.name),
            ...o.tags.map((t) => t.name),
          ]),
        );
    const transitOf = await this.transitOf(userId, rows);
    const duplicated = new Set(
      companyCounts
        .filter((c) => c._count._all > 1)
        .map((c) => `${c.campaignId}:${c.companyId}`),
    );

    return rows.map((o) => ({
      id: o.id,
      reference: o.reference,
      title: o.title,
      stage: o.stage,
      platform: o.platform,
      contractType: o.contractType,
      location: o.location,
      ...transitOf(o),
      remoteDays: o.remoteDays,
      salaryMin: o.salaryMin,
      salaryMax: o.salaryMax,
      tjmMin: o.tjmMin,
      tjmMax: o.tjmMax,
      company: o.company,
      intermediary: o.intermediary,
      contacts: o.contacts.map((c) => c.contact),
      tags: o.tags.map((t) => t.name),
      ...contactSummary(o, settings),
      nextAction: nextAction(o.actions),
      openActions: o.actions.length,
      interviews: interviewProgress(o.interviews),
      campaign: formatCampaign(o.campaign),
      duplicateCompany:
        o.companyId !== null &&
        duplicated.has(`${o.campaignId}:${o.companyId}`),
      updatedAt: o.updatedAt,
    }));
  }

  async get(userId: number, id: number) {
    const o = await this.prisma.opportunity.findFirst({
      where: { id, userId },
      include: {
        company: companyRef,
        intermediary: intermediaryRef,
        contacts: opportunityContactsInclude,
        campaign: campaignRef,
        stage: stageRef,
        tags: { select: { name: true }, orderBy: { name: 'asc' } },
        interactions: {
          orderBy: [{ date: 'desc' }, { id: 'desc' }],
          include: { contact: contactRef },
        },
        actions: { orderBy: { id: 'asc' } },
        interviews: {
          orderBy: [{ order: 'asc' }, { id: 'asc' }],
          include: { contacts: interviewContactsInclude },
        },
        stageChanges: stageChangesInclude,
      },
    });
    if (!o) throw new NotFoundException(`Piste ${id} introuvable`);
    const [settings, transitOf] = await Promise.all([
      this.settings(userId),
      this.transitOf(userId, [o]),
    ]);

    // Même entreprise proposée sur plusieurs pistes (ex. par deux intermédiaires).
    const duplicateCompany =
      o.companyId !== null &&
      (await this.prisma.opportunity.count({
        where: { userId, companyId: o.companyId, campaignId: o.campaignId },
      })) > 1;

    const openActions = o.actions.filter((a) => !a.doneAt);
    return {
      ...o,
      ...transitOf(o),
      contacts: o.contacts.map((c) => c.contact),
      campaign: formatCampaign(o.campaign),
      tags: o.tags.map((t) => t.name),
      followUpSetOn: undefined,
      responseDueSetOn: undefined,
      ...contactSummary(o, settings),
      nextAction: nextAction(openActions),
      duplicateCompany,
      interviewProgress: interviewProgress(o.interviews),
      interviews: o.interviews.map((r) =>
        formatRound({
          id: r.id,
          type: r.type,
          label: r.label,
          date: r.date,
          time: r.time,
          status: r.status,
          notes: r.notes,
          contacts: r.contacts.map((c) => c.contact),
        }),
      ),
      stageChanges: o.stageChanges.map((c) => ({
        id: c.id,
        fromLabel: c.fromLabel,
        toLabel: c.toLabel,
        auto: c.auto,
        at: c.createdAt,
      })),
      interactions: o.interactions.map((i) => ({
        id: i.id,
        date: formatDay(i.date),
        channel: i.channel,
        summary: i.summary,
        answered: i.answered,
        contact: i.contact,
      })),
      // Ouvertes d'abord (par échéance, sans date en dernier), puis faites.
      actions: [
        ...sortOpen(openActions),
        ...o.actions.filter((a) => a.doneAt),
      ].map((a) => ({
        id: a.id,
        label: a.label,
        dueDate: day(a.dueDate),
        doneAt: a.doneAt,
      })),
    };
  }

  async create(userId: number, dto: CreateOpportunityDto) {
    if (!dto.companyId && !dto.intermediaryId) {
      throw new BadRequestException(MISSING_PARTY);
    }
    const campaignId = dto.campaignId ?? (await this.currentCampaignId(userId));
    const stageId = dto.stageId ?? (await this.firstStageId(userId));
    const { id } = await this.prisma.$transaction(async (tx) => {
      await assertCampaign(tx, userId, campaignId);
      await assertStage(tx, userId, stageId);
      const rel = await this.resolveRelations(tx, userId, dto);
      const created = await tx.opportunity.create({
        data: {
          ...this.scalarFields(dto),
          userId,
          campaignId,
          stageId,
          contacts: rel.contactIds && {
            create: rel.contactIds.map((contactId) => ({ contactId })),
          },
          tags: rel.tags && { connectOrCreate: rel.tags },
        },
        select: { id: true },
      });
      await recordStageChange(tx, created.id, null, stageId);
      return created;
    });
    return this.get(userId, id);
  }

  async update(userId: number, id: number, dto: UpdateOpportunityDto) {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.opportunity.findFirst({
        where: { id, userId },
        select: { companyId: true, intermediaryId: true, stageId: true },
      });
      if (!current) throw new NotFoundException(`Piste ${id} introuvable`);
      if (dto.campaignId) await assertCampaign(tx, userId, dto.campaignId);
      if (dto.stageId) await assertStage(tx, userId, dto.stageId);
      const rel = await this.resolveRelations(tx, userId, dto);

      const companyId =
        dto.companyId === undefined ? current.companyId : dto.companyId;
      const intermediaryId =
        dto.intermediaryId === undefined
          ? current.intermediaryId
          : dto.intermediaryId;
      if (companyId === null && intermediaryId === null) {
        throw new BadRequestException(MISSING_PARTY);
      }

      await tx.opportunity.update({
        where: { id },
        data: {
          ...this.scalarFields(dto),
          // Liste complète : les contacts déjà présents gardent leur ordre.
          contacts: rel.contactIds && {
            deleteMany: { contactId: { notIn: rel.contactIds } },
            createMany: {
              data: rel.contactIds.map((contactId) => ({ contactId })),
              skipDuplicates: true,
            },
          },
          tags: rel.tags && { set: [], connectOrCreate: rel.tags },
        },
      });
      if (dto.stageId) {
        await recordStageChange(tx, id, current.stageId, dto.stageId);
      }
    });
    return this.get(userId, id);
  }

  /** Première étape du pipeline : étape par défaut d'une nouvelle piste. */
  private async firstStageId(userId: number): Promise<number> {
    const stage = await this.prisma.pipelineStage.findFirst({
      where: { userId },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!stage) {
      throw new BadRequestException(
        'Aucune étape définie : en créer une dans les paramètres.',
      );
    }
    return stage.id;
  }

  /** Campagne en cours la plus récente : destination par défaut d'une nouvelle piste. */
  private async currentCampaignId(userId: number): Promise<number> {
    const campaign = await this.prisma.campaign.findFirst({
      where: { userId, endDate: null },
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!campaign) {
      throw new BadRequestException(
        "Aucune campagne en cours : créer d'abord une campagne.",
      );
    }
    return campaign.id;
  }

  /** Réglages de relance de l'utilisateur. */
  private settings(userId: number): Promise<FollowUpSettings> {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: followUpSettingsSelect,
    });
  }

  async remove(userId: number, id: number) {
    const { count } = await this.prisma.opportunity.deleteMany({
      where: { id, userId },
    });
    if (!count) throw new NotFoundException(`Piste ${id} introuvable`);
  }

  /** Champs simples ; undefined = inchangé, null = effacé. */
  private scalarFields(dto: UpdateOpportunityDto) {
    return {
      reference: dto.reference,
      title: dto.title,
      platform: dto.platform,
      contractType: dto.contractType,
      location: dto.location,
      remoteDays: dto.remoteDays,
      duration: dto.duration,
      salaryMin: dto.salaryMin,
      salaryMax: dto.salaryMax,
      tjmMin: dto.tjmMin,
      tjmMax: dto.tjmMax,
      companyId: dto.companyId,
      intermediaryId: dto.intermediaryId,
      stageId: dto.stageId,
      campaignId: dto.campaignId,
      url: dto.url,
      notes: dto.notes,
      // Date saisie : on retient le jour de saisie (un contact ultérieur l'annule).
      ...dateWithSetOn('followUp', dto.followUpAt),
      ...dateWithSetOn('responseDue', dto.responseDueAt),
    };
  }

  /**
   * Vérifie l'entreprise et l'intermédiaire ; contacts du carnet et tags désignés
   * par leur nom. undefined = inchangé.
   */
  private async resolveRelations(
    tx: Prisma.TransactionClient,
    userId: number,
    dto: UpdateOpportunityDto,
  ) {
    for (const id of [dto.companyId, dto.intermediaryId]) {
      if (id !== undefined && id !== null) await assertCompany(tx, userId, id);
    }

    const contactIds =
      dto.contactIds && (await assertContacts(tx, userId, dto.contactIds));

    const tags = dto.tags
      ? [...new Set(dto.tags.map((t) => t.trim()).filter(Boolean))].map(
          (name) => ({
            where: { userId_name: { userId, name } },
            create: { userId, name },
          }),
        )
      : undefined;

    return { contactIds, tags };
  }
}
