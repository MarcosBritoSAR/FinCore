import { Module } from '@nestjs/common';

import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { SessionCleanupService } from './session-cleanup.service';

@Module({
  controllers: [AccountController],
  providers: [AccountService, SessionCleanupService],
})
export class AccountModule {}
