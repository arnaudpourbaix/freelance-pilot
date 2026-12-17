import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import { BankService } from './bank.service.js';

/** Texte nettoyé (espaces en trop retirés). */
const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  );

const CATEGORY = { message: 'Catégorie trop longue (40 caractères au plus)' };

class ImportBody {
  @IsString()
  @IsNotEmpty({ message: 'Le relevé est vide' })
  @MaxLength(3_000_000, { message: 'Relevé trop volumineux : exporte une période plus courte' })
  content!: string;
}

class MonthQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

class YearQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}

class ClassifyBody {
  /** null : remet l'opération à classer. */
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Choisis une catégorie' })
  @MaxLength(40, CATEGORY)
  category: string | null = null;

  /** Mémoriser pour les prochaines opérations du même commerce. */
  @IsBoolean()
  remember!: boolean;
}

class MerchantBody {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  merchant!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Choisis une catégorie' })
  @MaxLength(40, CATEGORY)
  category!: string;

  @IsBoolean()
  remember!: boolean;

  /** Sans mémoriser : ne classer que ses opérations de cette année (celles affichées). */
  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;
}

class RuleBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Choisis une catégorie' })
  @MaxLength(40, CATEGORY)
  category!: string;
}

class CashBody {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date invalide' })
  date!: string;

  @IsNumber({}, { message: 'Le montant est un nombre d’euros' })
  @Min(0.01, { message: 'Le montant est positif' })
  @Max(1_000_000)
  amount!: number;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Le libellé est obligatoire' })
  @MaxLength(80, { message: 'Libellé trop long (80 caractères au plus)' })
  label!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Choisis une catégorie' })
  @MaxLength(40, CATEGORY)
  category!: string;
}

/** Partagé : Opérations ; le budget lit aussi les opérations du mois. Modifier : Opérations. */
@Shared('operations')
@Controller('finance/bank')
export class BankController {
  constructor(private readonly bank: BankService) {}

  @Post('import')
  @HttpCode(200)
  import(@UserId() userId: number, @Body() body: ImportBody) {
    return this.bank.import(userId, body.content);
  }

  @Shared('budget', 'operations')
  @Get('transactions')
  list(@UserId() userId: number, @Query() q: MonthQuery) {
    return this.bank.list(userId, q.year, q.month);
  }

  @Shared('budget', 'operations')
  @Get('to-classify')
  toClassify(@UserId() userId: number, @Query() q: YearQuery) {
    return this.bank.toClassify(userId, q.year);
  }

  @Patch('transactions/:id')
  classify(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ClassifyBody,
  ) {
    return this.bank.classify(userId, id, body.category, body.remember);
  }

  @Delete('transactions/:id')
  @HttpCode(204)
  remove(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.remove(userId, id);
  }

  @Post('merchants/classify')
  @HttpCode(200)
  classifyMerchant(@UserId() userId: number, @Body() body: MerchantBody) {
    return this.bank.classifyMerchant(userId, body.merchant, body.category, body.remember, body.year);
  }

  @Post('cash')
  addCash(@UserId() userId: number, @Body() body: CashBody) {
    return this.bank.addCash(userId, body);
  }

  @Shared('budget', 'operations')
  @Get('rules')
  rules(@UserId() userId: number) {
    return this.bank.rules(userId);
  }

  @Put('rules/:id')
  updateRule(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RuleBody,
  ) {
    return this.bank.updateRule(userId, id, body.category);
  }

  @Delete('rules/:id')
  @HttpCode(204)
  removeRule(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.removeRule(userId, id);
  }
}
