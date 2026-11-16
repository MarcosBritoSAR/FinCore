import { Controller, Get, Inject } from '@nestjs/common';

import { Public } from '../../common/decorators/public.decorator';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Public()
  @Get()
  check(): Promise<{ status: 'ok'; database: 'ok'; timestamp: string }> {
    return this.health.check();
  }
}
