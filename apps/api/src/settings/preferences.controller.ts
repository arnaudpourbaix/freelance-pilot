import { Body, Controller, HttpCode, Patch } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { CapturesService } from '../captures/captures.service.js';
import {
  MAX_SILENCE_DAYS,
  MAX_STALE_DAYS,
  MIN_SILENCE_DAYS,
  MIN_STALE_DAYS,
} from '../common/follow-up.js';
import { PrismaService } from '../prisma/prisma.service.js';

const MIN_TRANSIT_MINUTES = 10;
const MAX_TRANSIT_MINUTES = 600;
const MIN_CAPTURE_AGE_DAYS = 1;
const MAX_CAPTURE_AGE_DAYS = 365;

/**
 * Mots nettoyés (espaces), sans vides ni doublons : la première graphie est gardée
 * (« React », « REACT » → « React »). Un élément qui n'est pas un texte est laissé à
 * la validation.
 */
function uniqueWords(values: unknown[]) {
  const seen = new Set<string>();
  const words: unknown[] = [];
  for (const v of values) {
    const word = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v;
    if (word === '') continue;
    const key = typeof word === 'string' ? word.toLowerCase() : null;
    if (key !== null) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    words.push(word);
  }
  return words;
}

/** Réglages modifiés ; un champ absent reste inchangé. */
class UpdatePreferencesBody {
  @IsOptional()
  @IsInt({ message: 'Le délai de relance doit être un nombre entier de jours' })
  @Min(MIN_STALE_DAYS, {
    message: `Le délai de relance est d'au moins ${MIN_STALE_DAYS} jour`,
  })
  @Max(MAX_STALE_DAYS, {
    message: `Le délai de relance est d'au plus ${MAX_STALE_DAYS} jours`,
  })
  staleDays?: number;

  @IsOptional()
  @IsInt({ message: 'Le délai de silence doit être un nombre entier de jours' })
  @Min(MIN_SILENCE_DAYS, {
    message: `Le délai de silence est d'au moins ${MIN_SILENCE_DAYS} jours`,
  })
  @Max(MAX_SILENCE_DAYS, {
    message: `Le délai de silence est d'au plus ${MAX_SILENCE_DAYS} jours`,
  })
  silenceDays?: number;

  /** Chaîne vide ou null : adresse effacée. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.trim().replace(/\s+/g, ' ') || null
      : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(300)
  homeAddress?: string | null;

  /** Nom court de l'adresse de départ ; chaîne vide ou null : effacé. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.trim().replace(/\s+/g, ' ') || null
      : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(40, {
    message: "Le nom de l'adresse de départ fait au plus 40 caractères",
  })
  homeLabel?: string | null;

  /** Temps de trajet maximum des repérages, en minutes ; null : aucun tri. */
  @IsOptional()
  @IsInt({
    message: 'Le temps de trajet doit être un nombre entier de minutes',
  })
  @Min(MIN_TRANSIT_MINUTES, {
    message: `Le temps de trajet est d'au moins ${MIN_TRANSIT_MINUTES} minutes`,
  })
  @Max(MAX_TRANSIT_MINUTES, {
    message: `Le temps de trajet est d'au plus ${MAX_TRANSIT_MINUTES} minutes`,
  })
  maxTransitMinutes?: number | null;

  /** Âge maximum d'un repérage à trier, en jours ; null : aucun tri. */
  @IsOptional()
  @IsInt({ message: "L'âge maximum doit être un nombre entier de jours" })
  @Min(MIN_CAPTURE_AGE_DAYS, {
    message: `L'âge maximum est d'au moins ${MIN_CAPTURE_AGE_DAYS} jour`,
  })
  @Max(MAX_CAPTURE_AGE_DAYS, {
    message: `L'âge maximum est d'au plus ${MAX_CAPTURE_AGE_DAYS} jours`,
  })
  maxCaptureAgeDays?: number | null;

  /** Écarte d'office les repérages dont l'offre exclut le télétravail. */
  @IsOptional()
  @IsBoolean({ message: 'requireRemote doit être vrai ou faux' })
  requireRemote?: boolean;

  /** Mots ou expressions qui écartent d'office un repérage ; doublons et vides retirés. */
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? uniqueWords(value) : value,
  )
  @IsOptional()
  @IsArray({ message: 'Les mots exclus doivent être une liste' })
  @ArrayMaxSize(200, { message: 'Au plus 200 mots exclus' })
  @IsString({ each: true, message: 'Chaque mot exclu doit être un texte' })
  @MaxLength(80, {
    each: true,
    message: 'Un mot exclu fait au plus 80 caractères',
  })
  excludedKeywords?: string[];

  /** Exceptions aux mots exclus (« Chef de projet technique » malgré « Chef de projet »). */
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? uniqueWords(value) : value,
  )
  @IsOptional()
  @IsArray({ message: 'Les exceptions doivent être une liste' })
  @ArrayMaxSize(200, { message: 'Au plus 200 exceptions' })
  @IsString({ each: true, message: 'Chaque exception doit être un texte' })
  @MaxLength(80, {
    each: true,
    message: 'Une exception fait au plus 80 caractères',
  })
  keptKeywords?: string[];

  /** Technos qui écartent un repérage quand elles sont sa seule exigence (« Java » seul). */
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? uniqueWords(value) : value,
  )
  @IsOptional()
  @IsArray({ message: 'Les technos exclues seules doivent être une liste' })
  @ArrayMaxSize(200, { message: 'Au plus 200 technos exclues seules' })
  @IsString({
    each: true,
    message: 'Chaque techno exclue seule doit être un texte',
  })
  @MaxLength(80, {
    each: true,
    message: 'Une techno exclue seule fait au plus 80 caractères',
  })
  soloExcludedTechs?: string[];
}

/** Réglages du compte ; ils sont lus avec l'utilisateur connecté (/auth/me). */
@Controller('settings/preferences')
export class PreferencesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly captures: CapturesService,
  ) {}

  @Patch()
  @HttpCode(204)
  async update(@UserId() userId: number, @Body() body: UpdatePreferencesBody) {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        staleDays: body.staleDays,
        silenceDays: body.silenceDays,
        homeAddress: body.homeAddress,
        homeLabel: body.homeLabel,
        maxTransitMinutes: body.maxTransitMinutes,
        maxCaptureAgeDays: body.maxCaptureAgeDays,
        // null n'est pas un booléen accepté : ignoré.
        requireRemote: body.requireRemote ?? undefined,
        excludedKeywords: body.excludedKeywords ?? undefined,
        keptKeywords: body.keptKeywords ?? undefined,
        soloExcludedTechs: body.soloExcludedTechs ?? undefined,
      },
    });
    // Départ, maximums, exigence de télétravail, mots exclus, exceptions ou technos exclues seules changés : les repérages sont triés de nouveau.
    if (
      body.homeAddress !== undefined ||
      body.maxTransitMinutes !== undefined ||
      body.maxCaptureAgeDays !== undefined ||
      body.requireRemote !== undefined ||
      body.excludedKeywords !== undefined ||
      body.keptKeywords !== undefined ||
      body.soloExcludedTechs !== undefined
    ) {
      await this.captures.screen(userId);
    }
  }
}
