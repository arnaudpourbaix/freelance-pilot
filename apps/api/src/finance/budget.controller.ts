import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import { RHYTHMS, type Rhythm } from './budget.js';
import { BudgetService } from './budget.service.js';

/** Texte nettoyé (espaces en trop retirés). */
const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  );

const AMOUNT = { message: 'Les montants sont des nombres d’euros' };
const MAX_AMOUNT = 1_000_000;

class BudgetLineBody {
  @IsOptional()
  @IsInt()
  id?: number;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Chaque dépense a un libellé' })
  @MaxLength(80, { message: 'Libellé trop long (80 caractères au plus)' })
  label!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Chaque dépense a une catégorie' })
  @MaxLength(40, { message: 'Catégorie trop longue (40 caractères au plus)' })
  category!: string;

  @IsIn(RHYTHMS, { message: 'Le rythme vaut MONTH (au mois) ou WEEK (à la semaine)' })
  rhythm!: Rhythm;

  @IsBoolean()
  recurring!: boolean;

  @IsArray()
  @ArrayMinSize(12, { message: 'Un montant prévu par mois, de janvier à décembre' })
  @ArrayMaxSize(12, { message: 'Un montant prévu par mois, de janvier à décembre' })
  @IsNumber({}, { each: true, ...AMOUNT })
  @Min(0, { each: true, message: 'Les montants prévus sont positifs ou nuls' })
  @Max(MAX_AMOUNT, { each: true })
  amounts!: number[];
}

class BudgetBody {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BudgetLineBody)
  lines!: BudgetLineBody[];

  /** Lignes à supprimer : une ligne absente de lines est gardée. */
  @IsArray()
  @IsInt({ each: true })
  removedIds!: number[];
}

class OneOffBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Le libellé est obligatoire' })
  @MaxLength(80, { message: 'Libellé trop long (80 caractères au plus)' })
  label!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'La catégorie est obligatoire' })
  @MaxLength(40, { message: 'Catégorie trop longue (40 caractères au plus)' })
  category!: string;

  @IsInt({ message: 'Le mois va de 1 à 12' })
  @Min(1, { message: 'Le mois va de 1 à 12' })
  @Max(12, { message: 'Le mois va de 1 à 12' })
  month!: number;

  @IsNumber({}, AMOUNT)
  @Min(0, { message: 'Le montant est positif ou nul' })
  @Max(MAX_AMOUNT)
  amount!: number;

  /** Déjà payée : le montant est aussi le réel. */
  @IsBoolean()
  paid!: boolean;
}

class CopyBody {
  @IsInt({ message: 'Année à reprendre invalide' })
  @Min(2000)
  @Max(2100)
  from!: number;
}

class ActualBody {
  /** null : efface la saisie (non saisi n'est pas 0). */
  @IsOptional()
  @IsNumber({}, { message: 'Le montant est un nombre d’euros' })
  @Min(0, { message: 'Le montant est positif ou nul' })
  @Max(MAX_AMOUNT)
  amount: number | null = null;
}

class YearQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}

/** Partagé : le budget ; la page Opérations lit aussi le budget (catégories). */
@Shared('budget')
@Controller('finance/budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @Shared('budget', 'operations')
  @Get()
  get(@UserId() userId: number, @Query() q: YearQuery) {
    return this.budget.get(userId, q.year);
  }

  @Put(':year')
  save(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
    @Body() body: BudgetBody,
  ) {
    return this.budget.save(userId, year, body.lines, body.removedIds);
  }

  @Post(':year/lines')
  addOneOff(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
    @Body() body: OneOffBody,
  ) {
    return this.budget.addOneOff(userId, year, body);
  }

  @Post(':year/copy')
  @HttpCode(200)
  copy(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
    @Body() body: CopyBody,
  ) {
    return this.budget.copy(userId, year, body.from);
  }

  @Put('lines/:id/actuals/:date')
  setActual(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('date') date: string,
    @Body() body: ActualBody,
  ) {
    return this.budget.setActual(userId, id, date, body.amount);
  }
}
