import {
  BadRequestException,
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
  IsIn,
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
import { ACCOUNTS, BankService, type Account } from './bank.service.js';
import { RULE_DAYS, type RuleDays } from './conditions.js';

/** Texte nettoyé (espaces en trop retirés). */
const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  );

/** 80 : un poste du compte pro peut être une charge, au libellé de 80 caractères au plus. */
const CATEGORY = { message: 'Catégorie trop longue (80 caractères au plus)' };

/** Compte des opérations : celui du foyer par défaut. */
class AccountQuery {
  @IsOptional()
  @IsIn(ACCOUNTS, { message: 'Compte inconnu' })
  account: Account = 'PERSO';
}

class ImportBody {
  @IsString()
  @IsNotEmpty({ message: 'Le relevé est vide' })
  @MaxLength(3_000_000, { message: 'Relevé trop volumineux : exporte une période plus courte' })
  content!: string;
}

class MonthQuery extends AccountQuery {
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

class YearQuery extends AccountQuery {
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
  @MaxLength(80, CATEGORY)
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
  @MaxLength(80, CATEGORY)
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
  @MaxLength(80, CATEGORY)
  category!: string;
}

const RULE_AMOUNT = { message: 'Le montant est un nombre d’euros, au centime' };

class ConditionBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indique le commerce' })
  @MaxLength(60, { message: 'Commerce trop long (60 caractères au plus)' })
  text!: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, RULE_AMOUNT)
  @Min(0.01, { message: 'Le montant est positif' })
  @Max(1_000_000)
  minAmount?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, RULE_AMOUNT)
  @Min(0.01, { message: 'Le montant est positif' })
  @Max(1_000_000)
  maxAmount?: number | null;

  @IsOptional()
  @IsIn(RULE_DAYS, { message: 'Jours inconnus' })
  days?: RuleDays | null;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Choisis une catégorie' })
  @MaxLength(80, CATEGORY)
  category!: string;
}

const condition = (b: ConditionBody) => ({
  text: b.text,
  minAmount: b.minAmount ?? null,
  maxAmount: b.maxAmount ?? null,
  days: b.days ?? null,
  category: b.category,
});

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
  @MaxLength(80, CATEGORY)
  category!: string;
}

class CreateCategoryBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Le nom est vide' })
  @MaxLength(40, { message: 'Catégorie trop longue (40 caractères au plus)' })
  name!: string;

  @IsOptional()
  @IsBoolean()
  exceptional?: boolean;

  /** Catégorie parente ; absente ou null : premier niveau. */
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Catégorie parente vide' })
  @MaxLength(80, CATEGORY)
  parent?: string | null;
}

class ExceptionalCategoryBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Catégorie manquante' })
  @MaxLength(80, CATEGORY)
  category!: string;

  @IsBoolean()
  exceptional!: boolean;
}

class ParentCategoryBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Catégorie manquante' })
  @MaxLength(80, CATEGORY)
  category!: string;

  /** Null : la catégorie redevient de premier niveau. */
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Catégorie parente vide' })
  @MaxLength(80, CATEGORY)
  parent!: string | null;
}

class RenameCategoryBody {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Catégorie manquante' })
  from!: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Le nouveau nom est vide' })
  @MaxLength(40, { message: 'Catégorie trop longue (40 caractères au plus)' })
  to!: string;
}

/** Partagé : Opérations ; le budget lit aussi les opérations du mois. Modifier : Opérations. */
@Shared('operations')
@Controller('finance/bank')
export class BankController {
  constructor(private readonly bank: BankService) {}

  @Post('import')
  @HttpCode(200)
  import(@UserId() userId: number, @Body() body: ImportBody, @Query() q: AccountQuery) {
    return this.bank.import(userId, body.content, q.account);
  }

  @Shared('budget', 'operations')
  @Get('transactions')
  list(@UserId() userId: number, @Query() q: MonthQuery) {
    return this.bank.list(userId, q.year, q.month, q.account);
  }

  @Shared('budget', 'operations')
  @Get('year')
  year(@UserId() userId: number, @Query() q: YearQuery) {
    return this.bank.year(userId, q.year, q.account);
  }

  @Shared('budget', 'operations')
  @Get('to-classify')
  toClassify(@UserId() userId: number, @Query() q: YearQuery) {
    return this.bank.toClassify(userId, q.year, q.account);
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
  classifyMerchant(@UserId() userId: number, @Body() body: MerchantBody, @Query() q: AccountQuery) {
    return this.bank.classifyMerchant(userId, body.merchant, body.category, body.remember, body.year, q.account);
  }

  @Post('cash')
  addCash(@UserId() userId: number, @Body() body: CashBody) {
    return this.bank.addCash(userId, body);
  }

  /** Paiements mensuels du compte du foyer : coût, hausses, doublons possibles. */
  @Get('recurring')
  recurring(@UserId() userId: number) {
    return this.bank.recurring(userId);
  }

  @Shared('budget', 'operations')
  @Get('rules')
  rules(@UserId() userId: number, @Query() q: AccountQuery) {
    return this.bank.rules(userId, q.account);
  }

  /** Classement automatique du compte du foyer, appliqué sans règle mémorisée. */
  @Shared('budget', 'operations')
  @Get('default-rules')
  defaultRules(@UserId() userId: number) {
    return this.bank.defaultRules(userId);
  }

  /** Catégories du foyer et leurs renommages : le budget et les opérations s'en servent. */
  @Shared('budget', 'operations')
  @Get('categories')
  categories(@UserId() userId: number) {
    return this.bank.categories(userId);
  }

  /** Opérations d'une catégorie du foyer, toutes années ; son nom passe en paramètre. */
  @Get('categories/transactions')
  categoryTransactions(@UserId() userId: number, @Query('name') name: string) {
    if (!name?.trim()) throw new BadRequestException('Catégorie manquante');
    return this.bank.categoryTransactions(userId, name.trim());
  }

  @Post('categories/rename')
  @HttpCode(200)
  renameCategory(@UserId() userId: number, @Body() body: RenameCategoryBody) {
    return this.bank.renameCategory(userId, body.from, body.to);
  }

  @Post('categories')
  @HttpCode(201)
  createCategory(@UserId() userId: number, @Body() body: CreateCategoryBody) {
    return this.bank.createCategory(userId, body.name.replace(/\s+/g, ' '), body.exceptional ?? false, body.parent ?? null);
  }

  /** Supprime une catégorie inutilisée ; son nom passe en paramètre (il peut contenir « / »). */
  @Delete('categories')
  @HttpCode(204)
  removeCategory(@UserId() userId: number, @Query('name') name: string) {
    if (!name?.trim()) throw new BadRequestException('Catégorie manquante');
    return this.bank.removeCategory(userId, name.trim());
  }

  @Post('categories/exceptional')
  @HttpCode(200)
  setExceptional(@UserId() userId: number, @Body() body: ExceptionalCategoryBody) {
    return this.bank.setExceptional(userId, body.category, body.exceptional);
  }

  @Post('categories/parent')
  @HttpCode(200)
  setParent(@UserId() userId: number, @Body() body: ParentCategoryBody) {
    return this.bank.setParent(userId, body.category, body.parent ?? null);
  }

  @Put('rules/:id')
  updateRule(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RuleBody,
  ) {
    return this.bank.updateRule(userId, id, body.category);
  }

  /** Opérations classées par une règle de commerce, les plus récentes d'abord. */
  @Get('rules/:id/transactions')
  ruleTransactions(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.ruleTransactions(userId, id);
  }

  @Delete('rules/:id')
  @HttpCode(204)
  removeRule(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.removeRule(userId, id);
  }

  /** Règles du compte du foyer selon le montant ou le jour, dans l'ordre où elles s'appliquent. */
  @Get('conditions')
  conditions(@UserId() userId: number) {
    return this.bank.conditions(userId);
  }

  @Post('conditions')
  addCondition(@UserId() userId: number, @Body() body: ConditionBody) {
    return this.bank.addCondition(userId, condition(body));
  }

  @Put('conditions/:id')
  updateCondition(@UserId() userId: number, @Param('id', ParseIntPipe) id: number, @Body() body: ConditionBody) {
    return this.bank.updateCondition(userId, id, condition(body));
  }

  /** Opérations classées par une règle selon le montant ou le jour, les plus récentes d'abord. */
  @Get('conditions/:id/transactions')
  conditionTransactions(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.conditionTransactions(userId, id);
  }

  /** Fait passer une règle avant la précédente. */
  @Post('conditions/:id/raise')
  @HttpCode(200)
  raiseCondition(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.raiseCondition(userId, id);
  }

  @Delete('conditions/:id')
  removeCondition(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.bank.removeCondition(userId, id);
  }
}
