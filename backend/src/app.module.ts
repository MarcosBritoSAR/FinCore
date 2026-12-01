import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AuthGuard } from './common/guards/auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { validateEnvironment } from './config/environment';
import { CompaniesModule } from './modules/companies/companies.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { OverviewModule } from './modules/overview/overview.module';
import { PayablesModule } from './modules/payables/payables.module';
import { ReceivablesModule } from './modules/receivables/receivables.module';
import { CashClosingModule } from './modules/cash-closing/cash-closing.module';
import { RevenueDeclarationModule } from './modules/revenue-declaration/revenue-declaration.module';
import { RegistrationsModule } from './modules/registrations/registrations.module';
import { TreasuryModule } from './modules/treasury/treasury.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { ReportsModule } from './modules/reports/reports.module';
import { AccountModule } from './modules/account/account.module';
import { MembersModule } from './modules/members/members.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../.env')],
      validate: validateEnvironment,
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 120 }],
      // Only the automated integration suite may bypass rate limiting, and never outside NODE_ENV=test.
      skipIf: () => process.env.NODE_ENV === 'test' && process.env.FINCORE_DISABLE_THROTTLE === '1',
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    CompaniesModule,
    OverviewModule,
    PayablesModule,
    ReceivablesModule,
    CashClosingModule,
    RevenueDeclarationModule,
    RegistrationsModule,
    TreasuryModule,
    ReconciliationModule,
    ReportsModule,
    AccountModule,
    MembersModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
