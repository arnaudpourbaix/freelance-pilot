import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { UserId } from '../auth/auth.decorators.js';
import { Shared } from '../auth/sharing.js';
import { InvoicesService } from './invoices.service.js';

class YearQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}

class WorkMonthBody extends YearQuery {
  @IsInt()
  @Min(1)
  @Max(12)
  month!: number;
}

/** Factures émises, vues avec les opérations du compte pro. */
@Shared('operations')
@Controller('finance/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  year(@UserId() userId: number, @Query() q: YearQuery) {
    return this.invoices.year(userId, q.year);
  }

  @Patch(':id')
  @HttpCode(204)
  setWorkMonth(@UserId() userId: number, @Param('id', ParseIntPipe) id: number, @Body() body: WorkMonthBody) {
    return this.invoices.setWorkMonth(userId, id, { year: body.year, month: body.month });
  }
}
