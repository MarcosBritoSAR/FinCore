import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  statementQuerySchema,
  transferInputSchema,
  transferListQuerySchema,
  transferReversalInputSchema,
  type StatementQuery,
  type TransferInput,
  type TransferListQuery,
  type TransferReversalInput,
} from './treasury.dto';
import { TreasuryService } from './treasury.service';

@Controller('treasury')
export class TreasuryController {
  constructor(@Inject(TreasuryService) private readonly treasury: TreasuryService) {}

  @Get('accounts')
  @RequirePermissions('treasury:read')
  accounts(@CurrentAuth() auth: AuthContext) {
    return this.treasury.listAccounts(auth);
  }

  @Get('accounts/:accountId/statement')
  @RequirePermissions('treasury:read')
  statement(
    @CurrentAuth() auth: AuthContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query(new ZodValidationPipe(statementQuerySchema)) query: StatementQuery,
  ) {
    return this.treasury.statement(auth, accountId, query);
  }

  @Get('transfers')
  @RequirePermissions('treasury:read')
  transfers(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(transferListQuerySchema)) query: TransferListQuery,
  ) {
    return this.treasury.listTransfers(auth, query);
  }

  @Post('transfers')
  @RequirePermissions('treasury:manage')
  createTransfer(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(transferInputSchema)) input: TransferInput,
  ) {
    return this.treasury.createTransfer(auth, input);
  }

  @Post('transfers/:transferId/reverse')
  @RequirePermissions('treasury:manage')
  reverseTransfer(
    @CurrentAuth() auth: AuthContext,
    @Param('transferId', ParseUUIDPipe) transferId: string,
    @Body(new ZodValidationPipe(transferReversalInputSchema)) input: TransferReversalInput,
  ) {
    return this.treasury.reverseTransfer(auth, transferId, input);
  }
}
