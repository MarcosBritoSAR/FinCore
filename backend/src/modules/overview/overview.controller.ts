import { Controller, Get, Inject } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { OverviewService } from './overview.service';

@Controller('overview')
export class OverviewController {
  constructor(@Inject(OverviewService) private readonly overview: OverviewService) {}

  @Get()
  @RequirePermissions('payables:read', 'receivables:read')
  getOverview(@CurrentAuth() auth: AuthContext) {
    return this.overview.getOverview(auth);
  }
}
