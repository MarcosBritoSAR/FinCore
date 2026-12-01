import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  adjustmentInputSchema,
  bulkMatchInputSchema,
  lineQuerySchema,
  matchInputSchema,
  statementImportSchema,
  type AdjustmentInput,
  type BulkMatchInput,
  type LineQuery,
  type MatchInput,
  type StatementImportInput,
} from './reconciliation.dto';
import { ReconciliationService } from './reconciliation.service';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(@Inject(ReconciliationService) private readonly reconciliation: ReconciliationService) {}

  @Post('accounts/:accountId/statements')
  @RequirePermissions('reconciliation:manage')
  importStatement(
    @CurrentAuth() auth: AuthContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body(new ZodValidationPipe(statementImportSchema)) input: StatementImportInput,
  ) {
    return this.reconciliation.importStatement(auth, accountId, input);
  }

  @Get('accounts/:accountId/statements')
  @RequirePermissions('reconciliation:read')
  statements(@CurrentAuth() auth: AuthContext, @Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.reconciliation.listStatements(auth, accountId);
  }

  @Get('accounts/:accountId/workspace')
  @RequirePermissions('reconciliation:read')
  workspace(
    @CurrentAuth() auth: AuthContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query(new ZodValidationPipe(lineQuerySchema)) query: LineQuery,
  ) {
    return this.reconciliation.workspace(auth, accountId, query);
  }

  @Post('lines/bulk-match')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliation:manage')
  bulkMatch(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(bulkMatchInputSchema)) input: BulkMatchInput) {
    return this.reconciliation.bulkMatch(auth, input);
  }

  @Post('lines/:lineId/match')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliation:manage')
  match(
    @CurrentAuth() auth: AuthContext,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(matchInputSchema)) input: MatchInput,
  ) {
    return this.reconciliation.match(auth, lineId, input);
  }

  @Post('lines/:lineId/unmatch')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliation:manage')
  unmatch(@CurrentAuth() auth: AuthContext, @Param('lineId', ParseUUIDPipe) lineId: string) {
    return this.reconciliation.unmatch(auth, lineId);
  }

  @Post('lines/:lineId/ignore')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliation:manage')
  ignore(@CurrentAuth() auth: AuthContext, @Param('lineId', ParseUUIDPipe) lineId: string) {
    return this.reconciliation.ignore(auth, lineId);
  }

  @Post('lines/:lineId/restore')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('reconciliation:manage')
  restore(@CurrentAuth() auth: AuthContext, @Param('lineId', ParseUUIDPipe) lineId: string) {
    return this.reconciliation.restore(auth, lineId);
  }

  @Post('lines/:lineId/adjustment')
  @RequirePermissions('reconciliation:manage')
  adjustment(
    @CurrentAuth() auth: AuthContext,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(adjustmentInputSchema)) input: AdjustmentInput,
  ) {
    return this.reconciliation.createAdjustment(auth, lineId, input);
  }
}
