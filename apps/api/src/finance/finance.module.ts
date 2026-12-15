import { Module } from '@nestjs/common';
import { BudgetController } from './budget.controller.js';
import { BudgetService } from './budget.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

@Module({
  controllers: [FinanceController, BudgetController],
  providers: [FinanceService, BudgetService],
  exports: [FinanceService],
})
export class FinanceModule {}
