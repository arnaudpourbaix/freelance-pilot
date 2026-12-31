import { Module } from '@nestjs/common';
import { BankController } from './bank.controller.js';
import { BankService } from './bank.service.js';
import { BudgetController } from './budget.controller.js';
import { BudgetService } from './budget.service.js';
import { GoalsController } from './goals.controller.js';
import { SavingsController } from './savings.controller.js';
import { FinanceController } from './finance.controller.js';
import { FinanceService } from './finance.service.js';

@Module({
  controllers: [FinanceController, BudgetController, BankController, GoalsController, SavingsController],
  providers: [FinanceService, BudgetService, BankService],
  exports: [FinanceService, BankService],
})
export class FinanceModule {}
