import { Body, Controller, Get, Put } from '@nestjs/common';
import { IsBoolean, IsNumber, Max, Min } from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Objectifs d'Optimisation : les mêmes sur tous les appareils, et pour qui on les partage. */
class GoalsBody {
  @IsBoolean() per!: boolean;
  @IsBoolean() caf!: boolean;
  @IsNumber() @Min(0) @Max(36) reserveMonths!: number;
  /** Revenu nécessaire pour vivre, par mois ; needOn : pris en compte par l'optimisation. */
  @IsBoolean() needOn!: boolean;
  @IsNumber() @Min(0) @Max(1_000_000) need!: number;
  @IsNumber() @Min(0) @Max(1) payoutRate!: number;
  @IsNumber() @Min(0) @Max(1) retirementRate!: number;
  @IsNumber() @Min(0) @Max(1) lockRate!: number;
  @IsNumber() @Min(0) @Max(1_000_000) cafMargin!: number;
}

@Controller('finance/goals')
export class GoalsController {
  constructor(private readonly prisma: PrismaService) {}

  /** null : jamais enregistrés (le navigateur reprend alors ceux qu'il gardait). */
  @Shared('summary', 'caf', 'treasury', 'budget')
  @Get()
  async get(@UserId() userId: number) {
    const row = await this.prisma.financeGoals.findUnique({ where: { userId } });
    return { goals: row?.value ?? null };
  }

  /** Réservé au propriétaire (Optimisation ne se partage pas). */
  @Put()
  async save(@UserId() userId: number, @Body() body: GoalsBody) {
    const value = { ...body } as Prisma.InputJsonObject;
    await this.prisma.financeGoals.upsert({ where: { userId }, create: { userId, value }, update: { value } });
    return { goals: value };
  }
}
