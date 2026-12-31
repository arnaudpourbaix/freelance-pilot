import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { HiwayClient } from './hiway/hiway.client.js';
import { HiwayController } from './hiway/hiway.controller.js';
import { HiwayService } from './hiway/hiway.service.js';

/** Liens facultatifs avec des services externes. Les autres modules n'en dépendent pas. */
@Module({
  imports: [FinanceModule],
  controllers: [HiwayController],
  providers: [HiwayClient, HiwayService],
})
export class ConnectorsModule {}
