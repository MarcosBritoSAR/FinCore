import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  revenueMethodInputSchema,
  standaloneRevenueInputSchema,
  treasuryDestinationInputSchema,
  type RevenueMethodInput,
  type StandaloneRevenueInput,
  type TreasuryDestinationInput,
} from './revenue-declaration.dto';
import { RevenueDeclarationService } from './revenue-declaration.service';

@Controller(['revenue-declaration', 'receitas'])
export class RevenueDeclarationController {
  constructor(@Inject(RevenueDeclarationService) private readonly service: RevenueDeclarationService) {}

  @Get('options')
  @RequirePermissions('revenue_declaration:read')
  options(@CurrentAuth() auth: AuthContext) {
    return this.service.options(auth);
  }

  @Post('methods')
  @RequirePermissions('revenue_declaration:manage')
  createMethod(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(revenueMethodInputSchema)) input: RevenueMethodInput,
  ) {
    return this.service.createMethod(auth, input);
  }

  @Patch('methods/:id')
  @RequirePermissions('revenue_declaration:manage')
  updateMethod(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(revenueMethodInputSchema)) input: RevenueMethodInput,
  ) {
    return this.service.updateMethod(auth, id, input);
  }

  @Post('standalone')
  @RequirePermissions('revenue_declaration:manage')
  addStandalone(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(standaloneRevenueInputSchema)) input: StandaloneRevenueInput,
  ) {
    return this.service.addStandalone(auth, input);
  }

  @Post('treasury-destinations')
  @RequirePermissions('revenue_declaration:manage')
  addDestination(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(treasuryDestinationInputSchema)) input: TreasuryDestinationInput,
  ) {
    return this.service.addDestination(auth, input);
  }

  @Get('consolidated')
  @RequirePermissions('revenue_declaration:read')
  consolidated(
    @CurrentAuth() auth: AuthContext,
    @Query('lojaId') lojaId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.service.consolidated(auth, lojaId, from, to);
  }
}
