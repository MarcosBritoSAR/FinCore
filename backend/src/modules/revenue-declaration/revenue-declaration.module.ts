import { Module } from '@nestjs/common';

import { RevenueDeclarationController } from './revenue-declaration.controller';
import { RevenueDeclarationService } from './revenue-declaration.service';

@Module({
  controllers: [RevenueDeclarationController],
  providers: [RevenueDeclarationService],
})
export class RevenueDeclarationModule {}
