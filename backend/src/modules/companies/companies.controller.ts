import { Controller, Get, Inject, NotFoundException } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PrismaService } from '../../prisma/prisma.service';

@Controller('companies')
export class CompaniesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('current')
  @RequirePermissions('company:read')
  async current(@CurrentAuth() auth: AuthContext): Promise<{ id: string; name: string }> {
    const company = await this.prisma.company.findFirst({
      where: { id: auth.companyId, active: true },
      select: { id: true, name: true },
    });

    if (!company) {
      throw new NotFoundException({
        code: 'COMPANY_NOT_FOUND',
        message: 'Empresa não encontrada.',
      });
    }

    return company;
  }
}
