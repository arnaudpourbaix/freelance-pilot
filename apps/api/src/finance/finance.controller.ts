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
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import { FinanceService } from './finance.service.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MESSAGE = 'doit être au format AAAA-MM-JJ';

/** Texte nettoyé ; vide : null. */
const Trim = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const text = value.trim().replace(/[ \t]+/g, ' ');
    return text === '' ? null : text;
  });

class MissionBody {
  @IsInt({ message: "L'entreprise est obligatoire" })
  companyId!: number;

  @IsInt({ message: 'Le TJM doit être un nombre entier d’euros' })
  @Min(1, { message: 'Le TJM doit être positif' })
  @Max(100_000)
  tjm!: number;

  @Matches(DAY, { message: `startDate ${DAY_MESSAGE}` })
  startDate!: string;

  @IsOptional()
  @Matches(DAY, { message: `endDate ${DAY_MESSAGE}` })
  endDate: string | null = null;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  role: string | null = null;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clientSigner: string | null = null;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes: string | null = null;

  /** Délai de paiement en jours, après une facture émise le 1er du mois suivant. */
  @IsOptional()
  @IsInt({ message: 'Le délai de paiement est un nombre entier de jours' })
  @Min(0)
  @Max(120, { message: 'Le délai de paiement ne dépasse pas 120 jours' })
  paymentDays?: number;
}

class DayBody {
  /** 0, ½ ou 1 journée ; null : règle par défaut. */
  @IsOptional()
  @IsIn([0, 0.5, 1], { message: 'La présence vaut 0, 0,5 ou 1' })
  presence: number | null = null;
}

class HouseholdBody {
  @IsBoolean()
  couple!: boolean;

  @IsNumber({}, { message: 'Le nombre de parts est obligatoire' })
  @Min(1)
  @Max(20)
  taxParts!: number;

  @IsInt()
  @Min(0)
  @Max(20)
  cafChildren!: number;

  /** Salaire net imposable annuel, avant l'abattement de 10 %. */
  @IsInt({ message: 'Le salaire du conjoint est un nombre entier d’euros' })
  @Min(0)
  @Max(10_000_000)
  partnerIncome!: number;

  /**
   * Net à payer avant impôt annuel : rentrées du foyer. Obligatoire dans le formulaire du
   * foyer ; null accepté pour les foyers enregistrés avant ce champ (autres formulaires).
   */
  @IsOptional()
  @IsInt({ message: 'Le net à payer du conjoint est un nombre entier d’euros' })
  @Min(0)
  @Max(10_000_000)
  partnerNet!: number | null;

  @IsInt({ message: 'Les versements PER sont un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  perSelf!: number;

  @IsInt({ message: 'Les versements PER sont un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  perPartner!: number;

  /** Bénéfice d'entreprise individuelle ; null : EURL à l'IS. */
  @IsOptional()
  @IsInt({ message: 'Le bénéfice est un nombre entier d’euros' })
  @Min(0)
  @Max(10_000_000)
  selfEmployedIncome!: number | null;

  @IsOptional()
  @IsInt({ message: 'Les réductions d’impôt sont un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  taxReductions?: number;

  /** Plafond PER disponible du déclarant (avis d'impôt) ; null : inconnu. */
  @IsOptional()
  @IsInt({ message: 'Le plafond PER est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  perCeiling?: number | null;

  /** EURL : PER pro payé par la société (154 bis). */
  @IsOptional()
  @IsInt({ message: 'Le PER pro est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  perCompany?: number;

  /** EURL : assurance vie à ton nom payée par la société, par an (rémunération, pas une charge). */
  @IsOptional()
  @IsInt({ message: 'L’assurance vie payée par l’EURL est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  companyLifeInsurance?: number;

  /** Épargne programmée chaque mois (assurances vie…), hors PER perso. */
  @IsOptional()
  @IsInt({ message: 'L’épargne programmée est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  scheduledSavings?: number;

  /** Versements vers les livrets chaque mois ; vérifiés par le service. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(12)
  @ArrayMaxSize(12)
  savingsTransfers?: number[] | null;

  /** Plafond PER disponible du conjoint (avis d'impôt) ; null : inconnu. */
  @IsOptional()
  @IsInt({ message: 'Le plafond PER du conjoint est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  perCeilingPartner?: number | null;

  /** Bénéfice laissé dans l'EURL (avant IS). */
  @IsOptional()
  @IsInt({ message: 'Le bénéfice laissé dans l’EURL est un nombre entier d’euros' })
  @Min(0)
  @Max(10_000_000)
  retainedProfit?: number;

  /** Solde du compte de l'EURL au 1er janvier ; null : inconnu. Peut être négatif. */
  @IsOptional()
  @IsInt({ message: 'Le solde de l’EURL est un nombre entier d’euros' })
  @Min(-10_000_000)
  @Max(10_000_000)
  openingCash?: number | null;

  /** Réserve de sécurité du compte de l'EURL. */
  @IsOptional()
  @IsInt({ message: 'La réserve est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  cashFloor?: number;

  /** Rémunération minimale d'un mois, quitte à puiser dans la réserve ; null : calculée. */
  @IsOptional()
  @IsInt({ message: 'Le minimum est un nombre entier d’euros' })
  @Min(0)
  @Max(1_000_000)
  minPay?: number | null;

  /** Première année : mois d'ouverture du compte de l'EURL ; null : toute l'année. */
  @IsOptional()
  @IsInt({ message: 'Le mois d’ouverture est un mois de 1 à 12' })
  @Min(1)
  @Max(12)
  accountOpenMonth?: number | null;

  /** Rémunération versée chaque mois (null : calculée) ; vérifiée par le service. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(12)
  @ArrayMaxSize(12)
  payments?: (number | null)[] | null;

  /** PER pro payé par l'EURL chaque mois (null : calculé) ; vérifié par le service. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(12)
  @ArrayMaxSize(12)
  companyPerPayments?: (number | null)[] | null;

  /** Assurance vie payée par l'EURL chaque mois (null : calculée) ; vérifiée par le service. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(12)
  @ArrayMaxSize(12)
  companyLifeInsurancePayments?: (number | null)[] | null;

  /** Forme de la société à l'IS. */
  @IsOptional()
  @IsIn(['EURL', 'SASU'], { message: 'La forme de la société est EURL ou SASU' })
  legalForm?: 'EURL' | 'SASU';

  /** Régime fiscal de la société. */
  @IsOptional()
  @IsIn(['IS', 'IR'], { message: 'Le régime fiscal est IS ou IR' })
  taxRegime?: 'IS' | 'IR';

  /** EURL : capital social et primes d'émission. */
  @IsOptional()
  @IsInt({ message: 'Le capital est un nombre entier d’euros' })
  @Min(0)
  @Max(100_000_000)
  shareCapital?: number;

  /** EURL : compte courant d'associé, moyen sur l'année. */
  @IsOptional()
  @IsInt({ message: 'Le compte courant est un nombre entier d’euros' })
  @Min(0)
  @Max(100_000_000)
  currentAccount?: number;

  /** Dividendes bruts versés chaque mois (null : rien) ; vérifiés par le service. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(12)
  @ArrayMaxSize(12)
  dividends?: (number | null)[] | null;

  /** Dividendes imposés au barème plutôt qu'au prélèvement forfaitaire. */
  @IsOptional()
  @IsBoolean()
  dividendsProgressive?: boolean;
}

const euroField = () => (target: object, key: string) => {
  IsInt({ message: `${key} est un nombre entier d’euros` })(target, key);
  Min(0)(target, key);
  Max(10_000_000)(target, key);
};

class GoalsBody {
  @IsBoolean() per!: boolean;
  @IsBoolean() caf!: boolean;
  /** Mois d'intercontrat à couvrir par la trésorerie de l'EURL ; 0 : aucun. */
  @IsInt() @Min(0) @Max(24) reserveMonths!: number;
  /** Revenu net mensuel du foyer nécessaire pour vivre ; 0 : pas de contrainte. */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) needMonthly?: number;
  /** Taux d'impôt à la reprise de la trésorerie (intercontrat) et à la sortie du PER. */
  @IsOptional() @IsNumber() @Min(0) @Max(0.45) payoutRate?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(0.45) retirementRate?: number;
  /** Coût du blocage du PER (part de sa valeur retirée face à une épargne disponible). */
  @IsOptional() @IsNumber() @Min(0) @Max(0.5) lockRate?: number;
  /** Marge de sécurité sous le plafond CAF, en euros de ressources. */
  @IsOptional() @IsInt() @Min(0) @Max(50_000) cafMargin?: number;
}

/** Leviers d'un scénario d'optimisation (montants annuels en euros). */
class SimulationBody {
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  @euroField() perSelf!: number;
  @euroField() perPartner!: number;
  /** EURL : PER pro payé par la société. */
  @IsOptional() @euroField() perCompany?: number;
  @euroField() retainedProfit!: number;
  /** Autres réductions et crédits déjà connus (saisis dans le foyer). */
  @euroField() otherReductions!: number;
  /** Dons aux associations (réduction de 66 %). */
  @euroField() donations!: number;
  /** Dons aux organismes d'aide aux personnes en difficulté (75 %, puis 66 %). */
  @euroField() donationsAid!: number;
  @IsInt() @Min(0) @Max(20) college!: number;
  @IsInt() @Min(0) @Max(20) highSchool!: number;
  @IsInt() @Min(0) @Max(20) higherEducation!: number;
  /** Dépenses d'emploi à domicile (crédit de 50 %). */
  @euroField() homeHelp!: number;
  /** Frais de garde des enfants de moins de 6 ans (crédit de 50 %). */
  @euroField() childcare!: number;
  @IsInt() @Min(0) @Max(20) childcareKids!: number;

  /** Objectifs cochés : une proposition est calculée à partir du foyer. */
  @IsOptional() @ValidateNested() @Type(() => GoalsBody) goals?: GoalsBody;
}

class ParameterBody {
  /** Forme propre à chaque clé, vérifiée par le service. */
  @IsObject({ message: 'Valeur invalide' })
  value!: Record<string, unknown>;
}

class YearQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}


class CraQuery {
  @Type(() => Number)
  @IsInt()
  missionId!: number;

  @Matches(/^\d{4}-\d{2}$/, { message: 'month doit être au format AAAA-MM' })
  month!: string;
}

@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  // Pages partagées : lues par les synthèses, le plafond CAF, la trésorerie et le budget.
  @Shared('summary', 'caf', 'treasury', 'budget')
  @Get('summary')
  summary(@UserId() userId: number, @Query() q: YearQuery) {
    return this.finance.summary(userId, q.year);
  }

  @Shared('summary', 'caf', 'treasury', 'budget')
  @Get('cashflow')
  cashflow(@UserId() userId: number, @Query() q: YearQuery) {
    return this.finance.cashflow(userId, q.year);
  }

  @Post('simulation')
  @HttpCode(200)
  simulation(@UserId() userId: number, @Body() body: SimulationBody) {
    const { year, goals, perCompany, ...levers } = body;
    return this.finance.simulation(userId, year, { ...levers, perCompany: perCompany ?? 0 }, goals ?? null);
  }

  @Get('calendar')
  calendar(@UserId() userId: number, @Query() q: YearQuery) {
    return this.finance.calendar(userId, q.year);
  }

  @Put('days/:date')
  setDay(
    @UserId() userId: number,
    @Param('date') date: string,
    @Body() body: DayBody,
  ) {
    if (!DAY.test(date)) throw new BadRequestException(`date ${DAY_MESSAGE}`);
    return this.finance.setDay(userId, date, body);
  }

  @Get('cra')
  cra(@UserId() userId: number, @Query() q: CraQuery) {
    return this.finance.cra(userId, q.missionId, q.month);
  }

  @Get('missions')
  missions(@UserId() userId: number) {
    return this.finance.missions(userId);
  }

  @Post('missions')
  createMission(@UserId() userId: number, @Body() body: MissionBody) {
    return this.finance.createMission(userId, body);
  }

  @Patch('missions/:id')
  updateMission(
    @UserId() userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: MissionBody,
  ) {
    return this.finance.updateMission(userId, id, body);
  }

  @Delete('missions/:id')
  @HttpCode(204)
  removeMission(@UserId() userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.finance.removeMission(userId, id);
  }

  /** Taux de cotisations estimé par le modèle de l'URSSAF, face au taux saisi. */
  @Get('social-rate')
  socialRate(@UserId() userId: number, @Query() q: YearQuery) {
    return this.finance.socialRate(userId, q.year);
  }

  @Get('parameters')
  parameters(@UserId() userId: number) {
    return this.finance.parameters(userId);
  }

  @Put('parameters/:key/:year')
  @HttpCode(204)
  setParameter(
    @UserId() userId: number,
    @Param('key') key: string,
    @Param('year', ParseIntPipe) year: number,
    @Body() body: ParameterBody,
  ) {
    return this.finance.setParameter(userId, key, year, body.value);
  }

  @Delete('parameters/:key/:year')
  @HttpCode(204)
  removeParameter(
    @UserId() userId: number,
    @Param('key') key: string,
    @Param('year', ParseIntPipe) year: number,
  ) {
    return this.finance.removeParameter(userId, key, year);
  }

  @Put('households/:year')
  @HttpCode(204)
  setHousehold(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
    @Body() body: HouseholdBody,
  ) {
    return this.finance.setHousehold(userId, year, body);
  }

  @Delete('households/:year')
  @HttpCode(204)
  removeHousehold(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
  ) {
    return this.finance.removeHousehold(userId, year);
  }

  /** Recalcule les mois écoulés figés de l'année avec les données actuelles, puis les refige. */
  @Post('households/:year/refreeze')
  @HttpCode(204)
  refreeze(
    @UserId() userId: number,
    @Param('year', ParseIntPipe) year: number,
  ) {
    return this.finance.refreeze(userId, year);
  }
}
