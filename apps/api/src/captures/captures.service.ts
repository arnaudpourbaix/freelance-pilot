import {
  BadRequestException,
  HttpException,
  UnprocessableEntityException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Prisma } from '../generated/prisma/client.js';
import { assertOpportunity } from '../common/ownership.js';
import { OpportunitiesService } from '../opportunities/opportunities.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AiExtractor } from './ai-extractor.js';
import type {
  CaptureEmailDto,
  CapturedPostDto,
  CaptureStatus,
  UpdateCaptureDto,
} from './captures.dto.js';
import { parseAlertEmail } from './email-alerts.js';
import { FreeWorkPages } from './free-work-page.js';
import {
  LinkedInJobPages,
  type LinkedInPageResult,
  linkedInPageResult,
} from './linkedin-job-page.js';
import { mapLimit } from '../common/map-limit.js';
import {
  destinationOf,
  formatMinutes,
  isHomeCity,
  transitByPlace,
  TransitTimes,
} from '../transit/transit.js';
import {
  type Extraction,
  extractRules,
  withoutWords,
  findRequiredWord,
  findWord,
  isIncomplete,
  optionalTechs,
  mergeExtraction,
} from './extraction.js';

/**
 * Écart minimal entre deux lectures de page LinkedIn. Chaque lecture ajoute un délai au
 * hasard (PAGE_JITTER) : de 2 à 6 min entre deux pages, comme une personne qui lit.
 */
const PAGE_INTERVAL = 60_000;
const PAGE_JITTER = [60_000, 5 * 60_000] as const;
/** Heures de Paris où le lecteur local lit des pages (de 8 h à 22 h 59). */
const PAGE_HOURS = [8, 23] as const;

/** Heure de Paris (0 à 23). */
const parisHour = (date: Date) =>
  Number(
    new Intl.DateTimeFormat('fr-FR', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Europe/Paris',
    }).format(date),
  );

const randomBetween = (min: number, max: number) =>
  min + Math.floor(Math.random() * (max - min));
/** Pause après un refus de LinkedIn, multipliée par le nombre de refus. */
const PAGE_BACKOFF = 30 * 60_000;
const PAGE_MAX_ATTEMPTS = 3;
/** Sépare le texte du mail de celui lu sur la page de l'offre. */
/** Nom du cron de lecture des pages (seul gardé par read-pages.ts). */
export const PAGES_CRON = 'linkedin-pages';
const PAGE_TEXT_MARK = '\n\n— Page de l’offre —';

/** Champs d'une offre dont la page est à lire. */
const CLAIM_SELECT = {
  id: true,
  userId: true,
  externalId: true,
  text: true,
  extraction: true,
  pageAttempts: true,
} as const;
type ClaimedPage = Prisma.CapturedPostGetPayload<{
  select: typeof CLAIM_SELECT;
}>;
/** Identifiant LinkedIn de l'offre (« job:4491573374 »). */
const jobIdOf = (post: { externalId: string }) =>
  post.externalId.replace(/^job:/, '');

/** Repérages affichés au plus (les plus récents). */
const LIST_LIMIT = 200;

const statusFilter: Record<CaptureStatus, Prisma.CapturedPostWhereInput> = {
  // Les offres dont la page est en cours de lecture attendent à part (« En attente »).
  inbox: {
    dismissedAt: null,
    opportunityId: null,
    OR: [{ pageStatus: null }, { pageStatus: { not: 'pending' } }],
  },
  pending: { dismissedAt: null, opportunityId: null, pageStatus: 'pending' },
  starred: { dismissedAt: null, opportunityId: null, starred: true },
  dismissed: { dismissedAt: { not: null } },
  linked: { opportunityId: { not: null } },
};

/** Date de réception au-delà de laquelle un repérage est trop vieux. */
const ageCutoff = (days: number) => new Date(Date.now() - days * 86_400_000);

/** Nom de client comparable : la casse et les espaces autour ne comptent pas. */
const clientKey = (name: string) => name.trim().toLowerCase();

/** Client d'une offre ou d'une piste : identifiant LinkedIn s'il est connu, et nom. */
type ClientRef = { slug: string | null; name: string | null };

/**
 * Même client : même identifiant LinkedIn quand les deux l'ont (« Theodo » et « Theodo
 * Extend » peuvent être la même société), sinon même nom.
 */
const sameClient = (a: ClientRef, b: ClientRef) =>
  a.slug && b.slug
    ? a.slug === b.slug
    : !!a.name && !!b.name && clientKey(a.name) === clientKey(b.name);

const uniqueKeywords = (keywords: string[] = []) => [
  ...new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean)),
];

const MISSING_COMPANY =
  "Société de l'offre introuvable : créer la piste à la main.";

type CaptureRow = {
  id: number;
  source: string;
  url: string;
  author: string | null;
  authorTitle: string | null;
  authorUrl: string | null;
  text: string;
  extraction: Prisma.JsonValue;
  extractedBy: string | null;
  opportunityId: number | null;
  clientLinkedIn: string | null;
};

/** Résultat de la création automatique, renvoyé à l'extension. */
export type PromoteResult = {
  externalId: string;
  opportunityId: number | null;
  error: string | null;
};

const linkedinKey = (url: string) => url.replace(/\/+$/, '').toLowerCase();

/** Valeurs de `extra` là où `base` n'a rien ; technos réunies. */
function completeWith<T extends Partial<Extraction>>(
  base: T,
  extra: Partial<Extraction>,
): T {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (value === null || value === undefined) continue;
    if (key === 'techs') {
      const techs = [
        ...((base.techs as string[] | undefined) ?? []),
        ...(value as string[]),
      ];
      merged.techs = [
        ...new Map(techs.map((t) => [t.toLowerCase(), t])).values(),
      ];
    } else if (merged[key] === null || merged[key] === undefined) {
      merged[key] = value;
    }
  }
  return merged as T;
}

@Injectable()
export class CapturesService {
  private readonly logger = new Logger(CapturesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly opportunities: OpportunitiesService,
    private readonly ai: AiExtractor,
    private readonly pages: FreeWorkPages,
    private readonly transit: TransitTimes,
    private readonly jobPages: LinkedInJobPages,
  ) {}

  /**
   * Enregistre les posts reçus de l'extension et en extrait les infos (règles). Un post
   * déjà connu (même plateforme, même identifiant) est mis à jour. Un post ajouté avec
   * le bouton (starred) devient aussitôt une piste, complétée par Claude au besoin.
   */
  async capture(
    userId: number,
    posts: (CapturedPostDto & { extraction?: Partial<Extraction> })[],
  ) {
    const now = new Date();
    const knownTags = await this.tagNames(userId);
    let created = 0;
    const toPromote: { id: number; externalId: string }[] = [];
    /** Repérages nouveaux ou dont l'extraction a changé : tri à refaire. */
    const toScreen: number[] = [];

    await this.prisma.$transaction(async (tx) => {
      for (const post of posts) {
        const key = {
          userId,
          source: post.source,
          externalId: post.externalId,
        };
        const existing = await tx.capturedPost.findUnique({
          where: { userId_source_externalId: key },
          select: {
            id: true,
            text: true,
            extractedBy: true,
            opportunityId: true,
          },
        });
        const fields = {
          url: post.url,
          author: post.author ?? null,
          authorTitle: post.authorTitle ?? null,
          authorUrl: post.authorUrl ?? null,
          text: post.text,
          keywords: uniqueKeywords(post.keywords),
        };
        // Extraction refaite si le texte a changé (une extraction par Claude est gardée).
        const extract =
          !existing ||
          (existing.text !== post.text && existing.extractedBy !== 'ai')
            ? {
                extraction: this.toJson(
                  // Infos déjà structurées (mail d'alerte) : prioritaires sur les règles.
                  mergeExtraction(
                    extractRules(fields, knownTags),
                    post.extraction ?? {},
                  ),
                ),
                extractedBy: 'rules',
              }
            : {};
        let id: number;
        if (existing) {
          id = existing.id;
          await tx.capturedPost.update({
            where: { id },
            data: {
              ...fields,
              ...extract,
              lastSeenAt: now,
              // Jamais « dé-marqué » par un simple passage au défilement.
              ...(post.starred
                ? { starred: true, dismissedAt: null, dismissReason: null }
                : {}),
            },
          });
        } else {
          ({ id } = await tx.capturedPost.create({
            data: {
              ...key,
              ...fields,
              ...extract,
              starred: post.starred ?? false,
              firstSeenAt: now,
              lastSeenAt: now,
            },
            select: { id: true },
          }));
          created++;
        }
        if (!existing || extract.extraction) toScreen.push(id);
        if (post.starred && !existing?.opportunityId) {
          toPromote.push({ id, externalId: post.externalId });
        }
      }
    });

    if (toScreen.length) {
      await this.screen(userId, { id: { in: toScreen } });
    }

    const promoted: PromoteResult[] = [];
    for (const { id, externalId } of toPromote) {
      try {
        const { opportunityId } = await this.promote(userId, id);
        promoted.push({ externalId, opportunityId, error: null });
      } catch (e) {
        promoted.push({
          externalId,
          opportunityId: null,
          error: this.messageOf(e),
        });
      }
    }
    return { created, updated: posts.length - created, promoted };
  }

  /**
   * Mail d'alerte (Free-Work…) transmis par le script Gmail : chaque offre devient un
   * repérage. Une offre déjà reçue (autre alerte, autre mail) n'est pas dupliquée.
   */
  async captureEmail(userId: number, mail: CaptureEmailDto) {
    const offers = parseAlertEmail({
      from: mail.from,
      subject: mail.subject ?? '',
      body: mail.body,
      html: mail.html,
    });
    if (!offers) {
      throw new UnprocessableEntityException(
        `Mail non pris en charge (expéditeur : ${mail.from}).`,
      );
    }
    if (!offers.length) return { offers: 0, created: 0, updated: 0 };

    // Offres nouvelles : leur page complète le mail (société, télétravail, description).
    const known = new Set(
      (
        await this.prisma.capturedPost.findMany({
          where: {
            userId,
            OR: offers.map((o) => ({
              source: o.source,
              externalId: o.externalId,
            })),
          },
          select: { source: true, externalId: true },
        })
      ).map((c) => `${c.source}|${c.externalId}`),
    );
    const enriched = await mapLimit(offers, 4, async (o) => {
      if (known.has(`${o.source}|${o.externalId}`)) return o;
      const page = await this.pages.fetch(o.url);
      if (!page) return o;
      return {
        ...o,
        // Le mail prime (montants, contrat) ; la page complète ce qu'il n'a pas.
        extraction: completeWith(o.extraction, page.extraction),
        text: [o.text, page.description]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 6000),
      };
    });

    const { created, updated } = await this.capture(
      userId,
      enriched.map((o) => ({
        source: o.source,
        externalId: o.externalId,
        url: o.url,
        text: o.text,
        keywords: o.keywords,
        extraction: o.extraction,
      })),
    );

    // Offres d'emploi LinkedIn : leur page sera lue (une toutes les 2 à 6 min), même déjà lue, pour
    // remettre à jour le nombre de candidats.
    const jobs = offers
      .filter((o) => o.source === 'LinkedIn' && o.externalId.startsWith('job:'))
      .map((o) => o.externalId);
    if (jobs.length) {
      await this.prisma.capturedPost.updateMany({
        where: { userId, source: 'LinkedIn', externalId: { in: jobs } },
        data: { pageStatus: 'pending', pageAttempts: 0 },
      });
    }
    return { offers: offers.length, created, updated };
  }

  /**
   * Réserve la prochaine offre LinkedIn dont la page est à lire : une page toutes les 2 à 6 min au
   * plus, toutes offres et tous utilisateurs confondus (même adresse IP) ; un appel trop
   * tôt ne réserve rien. Un refus de LinkedIn suspend toute lecture (30 min, puis 1 h) ;
   * au troisième refus de suite, toutes les offres en attente passent à trier avec les
   * infos du mail. Une offre écartée (d'office avec les infos du mail, ou à la main) n'est
   * pas lue : sa page le sera si elle est remise à trier.
   */
  private async claimNextPage(userId?: number): Promise<ClaimedPage | null> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      // Un seul lecteur à la fois, même si le script et le cron tombent ensemble.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7314001)`;
      const { _max } = await tx.capturedPost.aggregate({
        _max: { pageCheckedAt: true },
      });
      const last = _max.pageCheckedAt;
      if (last && now.getTime() - last.getTime() < PAGE_INTERVAL) return null;
      const post = await tx.capturedPost.findFirst({
        where: { pageStatus: 'pending', dismissedAt: null, userId },
        // Les offres les plus récentes d'abord.
        orderBy: { firstSeenAt: 'desc' },
        select: CLAIM_SELECT,
      });
      if (!post) return null;
      // Date décalée au hasard : la lecture suivante attend PAGE_INTERVAL après elle.
      const delay = randomBetween(...PAGE_JITTER);
      await tx.capturedPost.update({
        where: { id: post.id },
        data: {
          pageCheckedAt: new Date(now.getTime() + delay),
          pageAttempts: { increment: 1 },
        },
      });
      // Tentatives, celle-ci comprise.
      return { ...post, pageAttempts: post.pageAttempts + 1 };
    });
  }

  /** Lit la page de la prochaine offre réservée depuis l'API (cron local). */
  async readNextPage(): Promise<{ id: number; status: string } | null> {
    const next = await this.claimNextPage();
    if (!next) return null;
    const result = await this.jobPages.fetch(jobIdOf(next));
    return this.applyPage(next, result);
  }

  /**
   * Script Gmail : réserve la prochaine offre à lire (mêmes règles que readNextPage) ;
   * le script télécharge la page lui-même (adresse IP de Google, LinkedIn refusant
   * celles de Vercel) et l'envoie à receivePage.
   */
  async claimPage(userId: number) {
    const next = await this.claimNextPage(userId);
    return next ? { captureId: next.id, jobId: jobIdOf(next) } : null;
  }

  /** Page téléchargée par le script Gmail (code HTTP de LinkedIn et HTML). */
  async receivePage(
    userId: number,
    captureId: number,
    httpStatus: number,
    html: string | undefined,
  ) {
    const post = await this.prisma.capturedPost.findFirst({
      where: { id: captureId, userId, pageStatus: 'pending' },
      select: CLAIM_SELECT,
    });
    if (!post) throw new NotFoundException(`Repérage ${captureId} introuvable`);
    return this.applyPage(post, linkedInPageResult(httpStatus, html));
  }

  /** Enregistre le résultat de la lecture de la page d'une offre réservée. */
  private async applyPage(
    next: ClaimedPage,
    result: LinkedInPageResult,
  ): Promise<{ id: number; status: string }> {
    const now = new Date();
    if (result.status === 'gone') {
      await this.prisma.capturedPost.update({
        where: { id: next.id },
        data: { pageStatus: 'failed' },
      });
      return { id: next.id, status: 'gone' };
    }
    if (result.status === 'blocked') {
      const attempts = next.pageAttempts;
      this.logger.warn(
        `Page LinkedIn ${jobIdOf(next)} refusée (${result.reason}), tentative ${attempts}`,
      );
      await this.prisma.capturedPost.update({
        where: { id: next.id },
        // Date future : aucune lecture avant (voir l'intervalle ci-dessus).
        data: {
          pageCheckedAt: new Date(now.getTime() + attempts * PAGE_BACKOFF),
        },
      });
      if (attempts >= PAGE_MAX_ATTEMPTS) {
        // LinkedIn refuse de façon répétée : toutes les offres en attente passent à trier
        // avec les infos du mail, au lieu d'attendre des heures. Les suivantes seront
        // retentées à leur arrivée. Les offres écartées restent en attente : remises à
        // trier, elles seront lues.
        const { count } = await this.prisma.capturedPost.updateMany({
          where: { pageStatus: 'pending', dismissedAt: null },
          data: { pageStatus: 'failed' },
        });
        this.logger.warn(
          `LinkedIn refuse les lectures : ${count} offre(s) passée(s) à trier sans leur page`,
        );
      }
      return { id: next.id, status: 'blocked' };
    }

    const { page } = result;
    const previous = (next.extraction ?? {}) as Partial<Extraction>;
    // La page prime sur le mail pour l'intitulé, la société, le lieu et la fourchette de
    // rémunération ; elle complète le reste.
    const pay = page.extraction.salaryMin
      ? {
          salaryMin: page.extraction.salaryMin,
          salaryMax: page.extraction.salaryMax,
        }
      : page.extraction.tjmMin
        ? { tjmMin: page.extraction.tjmMin, tjmMax: page.extraction.tjmMax }
        : {};
    const extraction = {
      ...completeWith(previous, page.extraction),
      ...pay,
      title: page.extraction.title ?? previous.title ?? null,
      client: page.extraction.client ?? previous.client ?? null,
      location: page.extraction.location ?? previous.location ?? null,
      applicants: page.applicants,
    };
    // Texte du mail (avant toute lecture précédente), puis ce que dit la page.
    const mailText = next.text.split(PAGE_TEXT_MARK)[0].trimEnd();
    const text = [
      mailText,
      PAGE_TEXT_MARK.trim(),
      [page.applicants, page.posted && `Publiée ${page.posted}`]
        .filter(Boolean)
        .join(' · '),
      page.description,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 6000);
    await this.prisma.capturedPost.update({
      where: { id: next.id },
      data: {
        extraction: extraction as Prisma.InputJsonValue,
        text,
        pageStatus: 'done',
        pageAttempts: 0,
        clientLinkedIn: page.companySlug ?? undefined,
      },
    });
    // Lieu ou télétravail connus maintenant : le tri d'office peut changer.
    await this.screen(next.userId, { id: next.id });
    return { id: next.id, status: 'done' };
  }

  /**
   * Lecture des pages en attente, hors Vercel : par `npm run pages:prod` sur un poste
   * personnel (voir read-pages.ts), ou par l'API lancée en local.
   */
  @Cron(CronExpression.EVERY_MINUTE, { name: PAGES_CRON })
  async readPagesOnSchedule() {
    // Sur Vercel, l'instance est gelée dès la réponse envoyée : une lecture lancée par le
    // cron y reste suspendue et expire. Et LinkedIn y refuse souvent les lectures.
    if (process.env.VERCEL) return;
    // Pas de lecture la nuit.
    const hour = parisHour(new Date());
    if (hour < PAGE_HOURS[0] || hour >= PAGE_HOURS[1]) return;
    // Pas à la seconde près : le cron tombe toujours à la seconde 00.
    await new Promise((resolve) =>
      setTimeout(resolve, randomBetween(0, 45_000)),
    );
    try {
      const read = await this.readNextPage();
      if (read) this.logger.log(`Page de l'offre ${read.id} : ${read.status}`);
    } catch (e) {
      this.logger.error('Lecture de page LinkedIn impossible', e as Error);
    }
  }

  async list(userId: number, status: CaptureStatus = 'inbox') {
    await this.screenExpired(userId);
    await this.fillTransit(userId);
    const posts = await this.prisma.capturedPost.findMany({
      where: { userId, ...statusFilter[status] },
      include: { opportunity: { select: { id: true, title: true } } },
      orderBy: [{ starred: 'desc' }, { lastSeenAt: 'desc' }],
      take: LIST_LIMIT,
    });
    const refs = posts.map((p) => ({
      slug: p.clientLinkedIn,
      name: (p.extraction as Extraction | null)?.client ?? null,
    }));
    const others = await this.sameClientCandidates(userId, refs);
    // Ce que l'offre exige ou cite comme optionnel, visible d'un coup d'œil.
    return posts.map((p, i) => {
      const e = p.extraction as Extraction | null;
      const ref = refs[i];
      return {
        ...p,
        optionalTechs: e ? optionalTechs(e.techs ?? [], e.title, p.text) : [],
        // Le client revient souvent d'une offre à l'autre : ses autres repérages et pistes.
        sameClient: !(ref.slug || ref.name)
          ? undefined
          : {
              captures: others.captures
                .filter((c) => c.id !== p.id && sameClient(ref, c))
                .map(({ id, title }) => ({ id, title })),
              opportunities: others.opportunities
                .filter((o) => o.id !== p.opportunityId && sameClient(ref, o))
                .map(({ id, title, stage, color }) => ({
                  id,
                  title,
                  stage,
                  color,
                })),
            },
      };
    });
  }

  /**
   * Repérages encore à trier et pistes qui peuvent avoir le même client que l'un de
   * `refs` (même identifiant LinkedIn ou même nom) ; sameClient fait le tri.
   */
  private async sameClientCandidates(userId: number, refs: ClientRef[]) {
    const slugs = [
      ...new Set(refs.map((r) => r.slug).filter((s): s is string => !!s)),
    ];
    const names = [
      ...new Set(
        refs.map((r) => r.name && clientKey(r.name)).filter((n) => !!n),
      ),
    ] as string[];
    if (!slugs.length && !names.length)
      return { captures: [], opportunities: [] };
    const [captures, opportunities] = await Promise.all([
      this.prisma.$queryRaw<
        (ClientRef & { id: number; title: string | null })[]
      >`
        SELECT id, extraction->>'title' AS title, extraction->>'client' AS name,
          "clientLinkedIn" AS slug
        FROM "CapturedPost"
        WHERE "userId" = ${userId} AND "dismissedAt" IS NULL AND "opportunityId" IS NULL
          AND ("clientLinkedIn" = ANY(${slugs})
            OR lower(trim(extraction->>'client')) = ANY(${names}))
        ORDER BY "lastSeenAt" DESC`,
      this.prisma.opportunity.findMany({
        where: {
          userId,
          company: {
            OR: [
              { linkedin: { in: slugs } },
              ...names.map((n) => ({
                name: { equals: n, mode: 'insensitive' as const },
              })),
            ],
          },
        },
        select: {
          id: true,
          title: true,
          company: { select: { name: true, linkedin: true } },
          stage: { select: { label: true, color: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    return {
      captures,
      opportunities: opportunities.map((o) => ({
        id: o.id,
        title: o.title,
        stage: o.stage.label,
        color: o.stage.color,
        slug: o.company!.linkedin,
        name: o.company!.name,
      })),
    };
  }

  /**
   * Calcule le trajet des repérages qui ont un lieu mais pas encore de trajet (reçus
   * avant la clé Google Maps ou l'adresse de départ, calcul alors impossible…), et
   * efface celui calculé vers le centre de la ville de départ (isHomeCity).
   */
  private async fillTransit(userId: number) {
    if (!this.transit.enabled) return;
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { homeAddress: true },
    });
    const home = user.homeAddress;
    if (!home) return;
    const posts = await this.prisma.capturedPost.findMany({
      where: { userId },
      select: { id: true, extraction: true, transitMinutes: true },
    });
    const ids = posts
      .filter((p) => {
        const place = destinationOf(
          (p.extraction as Extraction | null)?.location,
        );
        if (!place) return false;
        // Sans trajet, ou trajet vers le centre de la ville de départ (sans valeur).
        return p.transitMinutes === null ? true : isHomeCity(home, place);
      })
      .map((p) => p.id);
    if (ids.length) await this.screen(userId, { id: { in: ids } });
  }

  /**
   * Un repérage vieillit sans que rien ne le relise : ceux à trier qui ont dépassé l'âge
   * maximum sont écartés au prochain affichage (page, pastille du menu). Pas de cron : sur
   * Vercel, l'instance ne tourne qu'à la demande.
   */
  private async screenExpired(userId: number) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { maxCaptureAgeDays: true },
    });
    if (user.maxCaptureAgeDays === null) return;
    const expired = await this.prisma.capturedPost.findMany({
      where: {
        userId,
        dismissedAt: null,
        opportunityId: null,
        starred: false,
        firstSeenAt: { lt: ageCutoff(user.maxCaptureAgeDays) },
      },
      select: { id: true },
    });
    if (expired.length) {
      await this.screen(userId, { id: { in: expired.map((p) => p.id) } });
    }
  }

  /** Nombre de repérages à traiter (pastille du menu) et disponibilité de Claude. */
  async counts(userId: number) {
    await this.screenExpired(userId);
    const [inbox, pending, starred] = await Promise.all([
      this.prisma.capturedPost.count({
        where: { userId, ...statusFilter.inbox },
      }),
      this.prisma.capturedPost.count({
        where: { userId, ...statusFilter.pending },
      }),
      this.prisma.capturedPost.count({
        where: { userId, ...statusFilter.starred },
      }),
    ]);
    return {
      inbox,
      pending,
      starred,
      ai: this.ai.enabled,
      transit: this.transit.enabled,
    };
  }

  /** Refait l'extraction du post, complétée par Claude s'il est configuré. */
  async extract(userId: number, id: number) {
    const capture = await this.find(userId, id);
    await this.analyse(userId, capture, true);
    await this.screen(userId, { id });
    return this.prisma.capturedPost.findUniqueOrThrow({
      where: { id },
      include: { opportunity: { select: { id: true, title: true } } },
    });
  }

  /**
   * Crée la piste du repérage : intermédiaire (société de l'auteur), client s'il est
   * nommé, contact (l'auteur, ou ses coordonnées citées), et les infos extraites.
   * L'extraction est complétée par Claude si des champs clés manquent.
   */
  async promote(userId: number, id: number) {
    const capture = await this.find(userId, id);
    if (capture.opportunityId) return { opportunityId: capture.opportunityId };
    const e = await this.analyse(userId, capture, false);

    // Mission : société qui publie (intermédiaire). Offre d'emploi : société qui recrute.
    const intermediary = e.intermediary;
    if (!intermediary && !e.client) {
      await this.prisma.capturedPost.update({
        where: { id },
        data: { promoteError: MISSING_COMPANY },
      });
      throw new BadRequestException(MISSING_COMPANY);
    }

    try {
      const intermediaryId = intermediary
        ? await this.companyId(userId, intermediary)
        : null;
      const companyId =
        e.client && e.client.toLowerCase() !== intermediary?.toLowerCase()
          ? await this.companyId(userId, e.client, capture.clientLinkedIn)
          : null;
      const contactId = await this.contactId(
        userId,
        e,
        (intermediaryId ?? companyId)!,
      );

      const opportunity = await this.opportunities.create(userId, {
        title: e.title,
        platform: capture.source,
        contractType: e.contractType,
        location: e.location,
        remoteDays: e.remoteDays,
        duration: e.duration,
        tjmMin: e.tjmMin,
        tjmMax: e.tjmMax,
        salaryMin: e.salaryMin ?? null,
        salaryMax: e.salaryMax ?? null,
        url: capture.url,
        notes: this.notesOf(capture, e),
        intermediaryId,
        companyId,
        contactIds: contactId ? [contactId] : [],
        tags: e.techs.map((t) => t.slice(0, 50)).slice(0, 50),
      });
      await this.prisma.capturedPost.update({
        where: { id },
        data: { opportunityId: opportunity.id, promoteError: null },
      });
      return { opportunityId: opportunity.id };
    } catch (err) {
      const message = this.messageOf(err);
      await this.prisma.capturedPost.update({
        where: { id },
        data: { promoteError: message },
      });
      throw err;
    }
  }

  async update(userId: number, id: number, dto: UpdateCaptureDto) {
    await this.find(userId, id);
    if (dto.opportunityId) {
      await assertOpportunity(this.prisma, userId, dto.opportunityId);
    }
    await this.prisma.capturedPost.update({
      where: { id },
      data: {
        starred: dto.starred,
        opportunityId: dto.opportunityId,
        promoteError: dto.opportunityId ? null : undefined,
        dismissedAt:
          dto.dismissed === undefined
            ? undefined
            : dto.dismissed
              ? new Date()
              : null,
        // Écarté ou remis à trier à la main : ce n'est plus un écart automatique.
        dismissReason: dto.dismissed === undefined ? undefined : null,
      },
    });
  }

  /**
   * Tri d'office des repérages à trier : un repérage est écarté quand il a été reçu il y a
   * plus de l'âge maximum (firstSeenAt, voir screenExpired), quand son intitulé,
   * son intermédiaire, son client ou son texte contient un mot exclu (hors passages
   * qui le disent optionnel, findRequiredWord), quand l'offre exclut le
   * télétravail (0 jour, si réglé), quand sa seule techno exigée est une techno exclue seule (« Java » sans « Angular »), ou quand son lieu dépasse le temps de trajet maximum
   * (transports en commun depuis l'adresse de départ, sauf full remote). Jamais un post
   * ajouté avec le bouton. Un repérage écarté d'office revient à trier quand plus rien ne
   * l'écarte (réglage changé, nouvelle analyse). Le trajet est calculé pour tous, même
   * en piste ou écartés à la main (ceux-là ne sont pas triés). Sans `where` : tous les
   * repérages, après un changement des paramètres.
   */
  async screen(userId: number, where: Prisma.CapturedPostWhereInput = {}) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        homeAddress: true,
        maxTransitMinutes: true,
        requireRemote: true,
        maxCaptureAgeDays: true,
        soloExcludedTechs: true,
        excludedKeywords: true,
        keptKeywords: true,
      },
    });
    const posts = await this.prisma.capturedPost.findMany({
      where: {
        ...where,
        userId,
      },
      select: {
        id: true,
        opportunityId: true,
        extraction: true,
        starred: true,
        dismissedAt: true,
        dismissReason: true,
        transitMinutes: true,
        text: true,
        firstSeenAt: true,
      },
    });
    const home = user.homeAddress;
    const maxAge = user.maxCaptureAgeDays;
    const oldest = maxAge === null ? null : ageCutoff(maxAge);
    const destination = (p: (typeof posts)[number]) =>
      destinationOf((p.extraction as Extraction | null)?.location);

    const minutesOf = await transitByPlace(
      this.transit,
      userId,
      home,
      posts.map(destination).filter((d): d is string => !!d),
    );

    const max = user.maxTransitMinutes;
    for (const p of posts) {
      const place = destination(p);
      // Calcul impossible pour l'instant (lieu absent de la table) : trajet connu gardé.
      const minutes =
        home && place && this.transit.enabled
          ? minutesOf.has(place)
            ? minutesOf.get(place)!
            : p.transitMinutes
          : null;
      const extraction = p.extraction as Extraction | null;
      const remoteDays = extraction?.remoteDays;
      // Exceptions (« Chef de projet technique ») retirées avant de chercher les mots exclus.
      const keywords = user.excludedKeywords;
      const kept = user.keptKeywords;
      const excluded = keywords.length
        ? (findWord(
            withoutWords(
              [extraction?.title, extraction?.intermediary, extraction?.client]
                .filter(Boolean)
                .join('\n'),
              kept,
            ),
            keywords,
          ) ?? findRequiredWord(withoutWords(p.text, kept), keywords))
        : null;

      // Seule techno exigée parmi les technos exclues seules : « Java » seul est écarté,
      // « Java » avec « Angular » est gardé.
      const optional = extraction
        ? optionalTechs(extraction.techs ?? [], extraction.title, p.text)
        : [];
      const required = (extraction?.techs ?? []).filter(
        (t) => !optional.includes(t),
      );
      const soloExcluded =
        required.length === 1 && findWord(required[0], user.soloExcludedTechs)
          ? required[0]
          : null;

      // En piste ou écarté à la main : trajet seulement, pas de tri.
      const sortable =
        !p.opportunityId && (!p.dismissedAt || !!p.dismissReason);
      let reason: string | null = null;
      if (sortable && !p.starred) {
        if (oldest && p.firstSeenAt < oldest) {
          reason = `Reçu il y a plus de ${maxAge} jours`;
        } else if (excluded) {
          reason = `Mot exclu : « ${excluded} »`;
        } else if (user.requireRemote && remoteDays === 0) {
          reason = 'Pas de télétravail';
        } else if (soloExcluded) {
          reason = `Seule exigence : « ${soloExcluded} »`;
        } else if (
          max !== null &&
          minutes !== null &&
          minutes > max &&
          remoteDays !== 5
        ) {
          reason = `Trajet de ${formatMinutes(minutes)} (maximum ${formatMinutes(max)})`;
        }
      }

      const data: Prisma.CapturedPostUpdateInput = {};
      if (minutes !== p.transitMinutes) data.transitMinutes = minutes;
      if (reason) {
        if (!p.dismissedAt) data.dismissedAt = new Date();
        if (p.dismissReason !== reason) data.dismissReason = reason;
      } else if (sortable && p.dismissReason) {
        data.dismissedAt = null;
        data.dismissReason = null;
      }
      if (Object.keys(data).length) {
        await this.prisma.capturedPost.update({ where: { id: p.id }, data });
      }
    }
  }

  async remove(userId: number, id: number) {
    const { count } = await this.prisma.capturedPost.deleteMany({
      where: { id, userId },
    });
    if (!count) throw new NotFoundException(`Repérage ${id} introuvable`);
  }

  /**
   * Supprime tous les repérages écartés. Un post revu ensuite (fil LinkedIn, alerte)
   * redevient un repérage à trier.
   */
  async removeDismissed(userId: number) {
    const { count } = await this.prisma.capturedPost.deleteMany({
      where: { userId, ...statusFilter.dismissed },
    });
    return { deleted: count };
  }

  /* ---------------------------------------------------------------- */

  private async find(userId: number, id: number): Promise<CaptureRow> {
    const capture = await this.prisma.capturedPost.findFirst({
      where: { id, userId },
      select: {
        id: true,
        source: true,
        url: true,
        author: true,
        authorTitle: true,
        authorUrl: true,
        text: true,
        extraction: true,
        extractedBy: true,
        opportunityId: true,
        clientLinkedIn: true,
      },
    });
    if (!capture) throw new NotFoundException(`Repérage ${id} introuvable`);
    return capture;
  }

  /**
   * Extraction à jour du repérage : règles, complétées par Claude si `force` ou si des
   * champs clés manquent (et qu'il n'a pas déjà été consulté). Enregistrée au passage.
   */
  private async analyse(
    userId: number,
    capture: CaptureRow,
    force: boolean,
  ): Promise<Extraction> {
    let e =
      (capture.extraction as Extraction | null) ??
      extractRules(capture, await this.tagNames(userId));
    let extractedBy = capture.extractedBy ?? 'rules';
    // Offre Free-Work sans société (page pas encore lue, ou illisible à l'arrivée).
    if (!e.intermediary && capture.source === 'Free-Work') {
      const page = await this.pages.fetch(capture.url);
      if (page) {
        e = completeWith(e, page.extraction) as Extraction;
        if (
          page.description &&
          !capture.text.includes(page.description.slice(0, 50))
        ) {
          capture.text = [capture.text, page.description]
            .join('\n\n')
            .slice(0, 6000);
          await this.prisma.capturedPost.update({
            where: { id: capture.id },
            data: { text: capture.text },
          });
        }
      }
    }
    if (this.ai.enabled && extractedBy !== 'ai' && (force || isIncomplete(e))) {
      const rules = extractRules(capture, await this.tagNames(userId));
      const ai = await this.ai.extract(capture);
      if (ai) {
        e = mergeExtraction(rules, ai);
        extractedBy = 'ai';
      }
    } else if (force && extractedBy !== 'ai') {
      e = extractRules(capture, await this.tagNames(userId));
    }
    await this.prisma.capturedPost.update({
      where: { id: capture.id },
      data: { extraction: this.toJson(e), extractedBy },
    });
    return e;
  }

  private async tagNames(userId: number) {
    const tags = await this.prisma.tag.findMany({
      where: { userId },
      select: { name: true },
    });
    return tags.map((t) => t.name);
  }

  /**
   * Entreprise d'identifiant LinkedIn `linkedin`, sinon de ce nom (sans tenir compte de
   * la casse), créée au besoin. L'identifiant est noté sur l'entreprise trouvée par son nom.
   */
  private async companyId(
    userId: number,
    name: string,
    linkedin: string | null = null,
  ) {
    const clean = name.trim().slice(0, 200);
    const bySlug =
      linkedin &&
      (await this.prisma.company.findFirst({
        where: { userId, linkedin },
        select: { id: true },
      }));
    if (bySlug) return bySlug.id;
    const found = await this.prisma.company.findFirst({
      where: { userId, name: { equals: clean, mode: 'insensitive' } },
      select: { id: true, linkedin: true },
    });
    if (found) {
      if (linkedin && !found.linkedin)
        await this.prisma.company.update({
          where: { id: found.id },
          data: { linkedin },
        });
      return found.id;
    }
    const created = await this.prisma.company.create({
      data: {
        userId,
        name: clean,
        linkedin,
        notes: 'Créée depuis un repérage LinkedIn.',
      },
      select: { id: true },
    });
    return created.id;
  }

  /** Contact de l'offre : retrouvé par LinkedIn ou email, sinon créé (nom, email ou téléphone requis). */
  private async contactId(userId: number, e: Extraction, companyId: number) {
    if (!e.contactName && !e.contactEmail && !e.contactPhone) return null;
    const candidates = await this.prisma.contact.findMany({
      where: {
        userId,
        OR: [
          ...(e.contactLinkedin
            ? [
                {
                  linkedin: {
                    startsWith: linkedinKey(e.contactLinkedin),
                    mode: 'insensitive' as const,
                  },
                },
              ]
            : []),
          ...(e.contactEmail
            ? [
                {
                  email: {
                    equals: e.contactEmail,
                    mode: 'insensitive' as const,
                  },
                },
              ]
            : []),
        ],
      },
      select: { id: true },
      take: 1,
    });
    if (candidates.length && (e.contactLinkedin || e.contactEmail))
      return candidates[0].id;
    const created = await this.prisma.contact.create({
      data: {
        userId,
        companyId,
        name: e.contactName?.slice(0, 200),
        title: e.contactTitle?.slice(0, 200),
        email: e.contactEmail,
        phone: e.contactPhone,
        linkedin: e.contactLinkedin,
        notes: 'Créé depuis un repérage LinkedIn.',
      },
      select: { id: true },
    });
    return created.id;
  }

  /** Notes de la piste : infos sans champ dédié, puis le post d'origine. */
  private notesOf(capture: CaptureRow, e: Extraction) {
    const author = [capture.author, capture.authorTitle]
      .filter(Boolean)
      .join(' — ');
    const facts = [
      e.start && `Démarrage : ${e.start}`,
      e.remote && `Télétravail : ${e.remote}`,
      e.client && `Client : ${e.client}`,
    ].filter(Boolean);
    return [
      ...facts,
      facts.length ? '' : null,
      author && `Post LinkedIn de ${author}`,
      capture.authorUrl,
      '',
      capture.text,
    ]
      .filter((l) => l !== null && l !== undefined)
      .join('\n')
      .trim()
      .slice(0, 10000);
  }

  private toJson(e: Extraction) {
    return e as unknown as Prisma.InputJsonValue;
  }

  private messageOf(e: unknown) {
    if (e instanceof HttpException) {
      const body = e.getResponse() as { message?: string | string[] } | string;
      const message = typeof body === 'string' ? body : body.message;
      return Array.isArray(message)
        ? message.join(' ')
        : (message ?? e.message);
    }
    this.logger.error('Création de piste impossible', e as Error);
    return 'Création de la piste impossible.';
  }
}
