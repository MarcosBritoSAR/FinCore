import { Controller, Get, Inject, Query } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { dreQuerySchema, monthlyQuerySchema, type DreQuery, type MonthlyQuery } from './reports.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get('dre')
  @RequirePermissions('reports:read')
  dre(@CurrentAuth() auth: AuthContext, @Query(new ZodValidationPipe(dreQuerySchema)) query: DreQuery) {
    return this.reports.dre(auth, query);
  }

  @Get('indicators')
  @RequirePermissions('reports:read')
  indicators(@CurrentAuth() auth: AuthContext) {
    return this.reports.indicators(auth);
  }

  @Get('monthly')
  @RequirePermissions('reports:read')
  monthly(@CurrentAuth() auth: AuthContext, @Query(new ZodValidationPipe(monthlyQuerySchema)) query: MonthlyQuery) {
    return this.reports.monthly(auth, query);
  }
}
