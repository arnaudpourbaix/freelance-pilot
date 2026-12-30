import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Put, Query } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, Max, Min } from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const BALANCE = { message: 'Un solde est un nombre entier d’euros' };

/** Soldes au 1er janvier (null : non saisi) et virements vers les livrets, mois par mois. */
class SavingsBody {
  @IsOptional() @IsInt(BALANCE) @Min(-10_000_000) @Max(100_000_000) checking?: number | null;
  @IsOptional() @IsInt(BALANCE) @Min(0) @Max(100_000_000) savings?: number | null;
  @IsOptional() @IsInt(BALANCE) @Min(0) @Max(100_000_000) lifeInsurance?: number | null;
  @IsOptional() @IsInt(BALANCE) @Min(0) @Max(100_000_000) per?: number | null;
  @IsOptional() @IsArray() @ArrayMinSize(12) @ArrayMaxSize(12) transfers?: number[] | null;
}

export type Savings = {
  year: number;
  checking: number | null;
  savings: number | null;
  lifeInsurance: number | null;
  per: number | null;
  transfers: number[];
};

const ZERO = Array<number>(12).fill(0);

const toSavings = (
  year: number,
  row: { checking: number | null; savings: number | null; lifeInsurance: number | null; per: number | null; transfers: unknown } | null,
): Savings => ({
  year,
  checking: row?.checking ?? null,
  savings: row?.savings ?? null,
  lifeInsurance: row?.lifeInsurance ?? null,
  per: row?.per ?? null,
  transfers: Array.isArray(row?.transfers) ? (row.transfers as number[]) : ZERO,
});

const checkYear = (year: number) => {
  if (year < 2000 || year > 2100) throw new BadRequestException('Année invalide');
};

@Controller('finance/savings')
export class SavingsController {
  constructor(private readonly prisma: PrismaService) {}

  /** L'année et la précédente : un solde non saisi se reprend du 31 décembre projeté de l'année d'avant. */
  @Shared('summary')
  @Get()
  async get(@UserId() userId: number, @Query('year', ParseIntPipe) year: number) {
    checkYear(year);
    const rows = await this.prisma.householdSavings.findMany({ where: { userId, year: { in: [year - 1, year] } } });
    const of = (y: number) => toSavings(y, rows.find((r) => r.year === y) ?? null);
    return { current: of(year), previous: of(year - 1) };
  }

  /** Réservé au propriétaire : la Synthèse annuelle se partage en lecture. */
  @Put(':year')
  async save(@UserId() userId: number, @Param('year', ParseIntPipe) year: number, @Body() body: SavingsBody) {
    checkYear(year);
    const transfers = body.transfers ?? null;
    if (transfers && !transfers.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 10_000_000))
      throw new BadRequestException('Virements invalides : un montant positif par mois');
    const data = {
      checking: body.checking ?? null,
      savings: body.savings ?? null,
      lifeInsurance: body.lifeInsurance ?? null,
      per: body.per ?? null,
      transfers: transfers && transfers.some((x) => x > 0) ? transfers.map((x) => Math.round(x * 100) / 100) : Prisma.DbNull,
    };
    const row = await this.prisma.householdSavings.upsert({
      where: { userId_year: { userId, year } },
      create: { userId, year, ...data },
      update: data,
    });
    return toSavings(year, row);
  }
}
