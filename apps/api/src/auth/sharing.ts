import { SetMetadata } from '@nestjs/common';

/** Pages des finances qui se partagent. */
export const FEATURES = ['summary', 'caf', 'treasury', 'budget', 'operations'] as const;
export type Feature = (typeof FEATURES)[number];

/** Pages en lecture seule, quoi qu'on demande : elles ne modifient rien. */
export const READ_ONLY_FEATURES: readonly Feature[] = ['summary', 'caf', 'treasury'];

export const ACCESS_LEVELS = ['READ', 'WRITE'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
/** Accès par page ; page absente : aucun accès. */
export type Access = Partial<Record<Feature, AccessLevel>>;

/** En-tête par lequel une personne invitée consulte les données d'un autre (son id). */
export const ACT_AS_HEADER = 'x-act-as';

export const SHARED = 'sharedFeatures';

/**
 * Route ouverte à une personne invitée qui a accès à l'une de ces pages : en lecture pour
 * GET, avec le droit de modifier pour le reste. Une route sans @Shared() lui est refusée.
 */
export const Shared = (...features: Feature[]) => SetMetadata(SHARED, features);

export const GUEST_ALLOWED = 'guestAllowed';

/** Route utile à une personne invitée pour elle-même (son profil, ses partages reçus). */
export const GuestAllowed = () => SetMetadata(GUEST_ALLOWED, true);

/** Accès nettoyé : pages connues, niveaux connus ; les pages de lecture seule restent en lecture. */
export function cleanAccess(raw: unknown): Access {
  const access: Access = {};
  if (!raw || typeof raw !== 'object') return access;
  for (const f of FEATURES) {
    const level = (raw as Record<string, unknown>)[f];
    if (level !== 'READ' && level !== 'WRITE') continue;
    access[f] = READ_ONLY_FEATURES.includes(f) ? 'READ' : level;
  }
  return access;
}

/** La route accepte-t-elle cet accès, pour cette méthode ? */
export function allows(access: Access, features: readonly Feature[], write: boolean) {
  return features.some((f) => access[f] === 'WRITE' || (!write && access[f] === 'READ'));
}
