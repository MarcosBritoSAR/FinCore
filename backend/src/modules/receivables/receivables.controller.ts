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
  receivableCancelInputSchema,
  receivableListQuerySchema,
  receivableRenegotiationInputSchema,
  receivableReversalInputSchema,
  receivableSettlementInputSchema,
  receivableTitleInputSchema,
  type ReceivableCancelInput,
  type ReceivableListQuery,
  type ReceivableRenegotiationInput,
  type ReceivableReversalInput,
  type ReceivableSettlementInput,
  type ReceivableTitleInput,
} from './receivables.dto';
import { ReceivablesService } from './receivables.service';

@Controller('receivables')
export class ReceivablesController {
  constructor(@Inject(ReceivablesService) private readonly receivables: ReceivablesService) {}

  @Get('options')
  @RequirePermissions('receivables:read')
  options(@CurrentAuth() auth: AuthContext) {
    return this.receivables.listOptions(auth);
  }

  @Get()
  @RequirePermissions('receivables:read')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(receivableListQuerySchema)) query: ReceivableListQuery,
  ) {
    return this.receivables.list(auth, query);
  }

  @Post()
  @RequirePermissions('receivables:manage')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(receivableTitleInputSchema)) input: ReceivableTitleInput,
  ) {
    return this.receivables.create(auth, input);
  }

  @Get(':id')
  @RequirePermissions('receivables:read')
  getById(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.receivables.getById(auth, id);
  }

  @Patch(':id')
  @RequirePermissions('receivables:manage')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(receivableTitleInputSchema)) input: ReceivableTitleInput,
  ) {
    return this.receivables.update(auth, id, input);
  }

  @Post(':id/settlements')
  @RequirePermissions('receivables:manage')
  receive(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(receivableSettlementInputSchema)) input: ReceivableSettlementInput,
  ) {
    return this.receivables.receive(auth, id, input);
  }

  @Post(':id/cancel')
  @RequirePermissions('receivables:manage')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(receivableCancelInputSchema)) input: ReceivableCancelInput,
  ) {
    return this.receivables.cancel(auth, id, input);
  }

  @Post(':id/renegotiate')
  @RequirePermissions('receivables:manage')
  renegotiate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(receivableRenegotiationInputSchema)) input: ReceivableRenegotiationInput,
  ) {
    return this.receivables.renegotiate(auth, id, input);
  }

  @Post('settlements/:settlementId/reverse')
  @RequirePermissions('receivables:manage')
  reverse(
    @CurrentAuth() auth: AuthContext,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body(new ZodValidationPipe(receivableReversalInputSchema)) input: ReceivableReversalInput,
  ) {
    return this.receivables.reverseSettlement(auth, settlementId, input);
  }
}
