import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { Request } from 'express';

/** Utilisateur connecté, posé sur la requête par AuthGuard. */
export type AuthUser = {
  id: number;
  email: string;
  name: string | null;
  picture: string | null;
  /** Délai de relance (jours sans contact). */
  staleDays: number;
  /** Jours sans réponse, malgré des relances, avant de proposer la clôture. */
  silenceDays: number;
  /** Adresse de départ des itinéraires (null : non renseignée). */
  homeAddress: string | null;
  /** Nom court de l'adresse de départ (« Domicile »). */
  homeLabel: string | null;
  /** Temps de trajet maximum des repérages, en minutes (null : aucun tri). */
  maxTransitMinutes: number | null;
  /** Écarte d'office les repérages sans télétravail. */
  requireRemote: boolean;
  /** Âge maximum d'un repérage à trier, en jours (null : aucun tri). */
  maxCaptureAgeDays: number | null;
  /** Technos qui écartent d'office un repérage quand elles sont sa seule exigence. */
  soloExcludedTechs: string[];
  /** Mots qui écartent d'office un repérage. */
  excludedKeywords: string[];
  /** Exceptions aux mots exclus (« Chef de projet technique »). */
  keptKeywords: string[];
};

export type AuthedRequest = Request & {
  user?: AuthUser;
  /** Personne invitée : id de celui dont elle consulte les données (route @Shared). */
  actingAs?: number;
};

export const IS_PUBLIC = 'isPublic';

/** Route accessible sans connexion (toutes les autres l'exigent). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const TOKEN_ACCESS = 'tokenAccess';

/**
 * Route accessible aussi avec un jeton d'accès (en-tête « Authorization: Bearer … »),
 * en plus de la session. Les autres routes refusent les jetons : un jeton volé ne sert
 * qu'à envoyer des posts repérés.
 */
export const TokenAccess = () => SetMetadata(TOKEN_ACCESS, true);

const userOf = (ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  // Impossible derrière AuthGuard ; protège d'une route @Public() qui l'utiliserait.
  if (!user) throw new Error('Route sans utilisateur connecté');
  return user;
};

/** Utilisateur connecté. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => userOf(ctx),
);

/**
 * Identifiant dont les données sont lues ou modifiées : toutes les données sont filtrées
 * dessus. C'est l'utilisateur connecté, ou, pour une personne invitée sur une route
 * partagée, celui qui partage.
 */
export const UserId = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return req.actingAs ?? userOf(ctx).id;
});
