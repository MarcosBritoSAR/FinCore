import {
  Body,
  Controller,
  Delete,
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
  cashExpenseInputSchema,
  cashPointInputSchema,
  cashSessionInputSchema,
  closingCreateSchema,
  declarationInputSchema,
  reopeningInputSchema,
  sangriaInputSchema,
  cashSessionCreateSchema,
  type CashExpenseInput,
  type CashPointInput,
  type CashSessionInput,
  type ClosingCreateInput,
  type DeclarationInput,
  type ReopeningInput,
  type SangriaInput,
  type CashSessionCreateInput,
} from './cash-closing.dto';
import { CashClosingService } from './cash-closing.service';

@Controller(['cash-closing', 'fechamento-diario'])
export class CashClosingController {
  constructor(@Inject(CashClosingService) private readonly service: CashClosingService) {}

  @Get('options')
  @RequirePermissions('cash_closing:read')
  options(@CurrentAuth() auth: AuthContext, @Query('lojaId') lojaId?: string) {
    return this.service.listOptions(auth, lojaId);
  }

  @Post('points/:lojaId')
  @RequirePermissions('cash_closing:manage')
  createPoint(
    @CurrentAuth() auth: AuthContext,
    @Param('lojaId', new ParseUUIDPipe()) lojaId: string,
    @Body(new ZodValidationPipe(cashPointInputSchema)) input: CashPointInput,
  ) {
    return this.service.createPoint(auth, lojaId, input);
  }

  @Patch('points/:id')
  @RequirePermissions('cash_closing:manage')
  updatePoint(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(cashPointInputSchema)) input: CashPointInput,
  ) {
    return this.service.updatePoint(auth, id, input);
  }

  @Post('points/:lojaId/reorder')
  @RequirePermissions('cash_closing:manage')
  reorder(
    @CurrentAuth() auth: AuthContext,
    @Param('lojaId', new ParseUUIDPipe()) lojaId: string,
    @Body() input: { ids: string[] },
  ) {
    return this.service.reorderPoints(auth, lojaId, input.ids);
  }

  @Post('closing')
  @RequirePermissions('cash_closing:read')
  getClosing(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(closingCreateSchema)) input: ClosingCreateInput,
  ) {
    return this.service.getOrCreateClosing(auth, input);
  }

  @Get(':data/matrix')
  @RequirePermissions('cash_closing:read')
  matrix(
    @CurrentAuth() auth: AuthContext,
    @Param('data') data: string,
    @Query('lojaId') lojaId: string,
  ) {
    return this.service.matrix(auth, data, lojaId);
  }

  @Get(':data/matriz')
  @RequirePermissions('cash_closing:read')
  portugueseMatrix(
    @CurrentAuth() auth: AuthContext,
    @Param('data') data: string,
    @Query('lojaId') lojaId: string,
  ) {
    return this.service.matrix(auth, data, lojaId);
  }

  @Post('sessions/:closingId')
  @RequirePermissions('cash_closing:manage')
  createSession(
    @CurrentAuth() auth: AuthContext,
    @Param('closingId', new ParseUUIDPipe()) closingId: string,
    @Body(new ZodValidationPipe(cashSessionCreateSchema)) input: CashSessionCreateInput,
  ) {
    return this.service.createSession(auth, closingId, input);
  }

  @Patch('sessions/:closingId/:sessionId')
  @RequirePermissions('cash_closing:manage')
  updateSession(
    @CurrentAuth() auth: AuthContext,
    @Param('closingId', new ParseUUIDPipe()) closingId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Body(new ZodValidationPipe(cashSessionInputSchema)) input: CashSessionInput,
  ) {
    return this.service.updateSession(auth, closingId, sessionId, input);
  }

  @Post('sessions/:sessionId/despesas')
  @RequirePermissions('cash_closing:manage')
  addExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body(new ZodValidationPipe(cashExpenseInputSchema)) input: CashExpenseInput,
  ) {
    return this.service.addExpense(auth, sessionId, input);
  }

  @Delete('sessions/:sessionId/despesas/:expenseId')
  @RequirePermissions('cash_closing:manage')
  removeExpense(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
  ) {
    return this.service.removeExpense(auth, sessionId, expenseId);
  }

  @Post('sessions/:sessionId/sangrias')
  @RequirePermissions('cash_closing:manage')
  addSangria(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Body(new ZodValidationPipe(sangriaInputSchema)) input: SangriaInput,
  ) {
    return this.service.addSangria(auth, sessionId, input);
  }

  @Post('sessions/:sessionId/declarations')
  @RequirePermissions('cash_closing:manage')
  setDeclaration(
    @CurrentAuth() auth: AuthContext,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Body(new ZodValidationPipe(declarationInputSchema)) input: DeclarationInput,
  ) {
    return this.service.setDeclaration(auth, sessionId, input);
  }

  @Post('closings/:closingId/consolidate')
  @RequirePermissions('cash_closing:manage')
  consolidate(
    @CurrentAuth() auth: AuthContext,
    @Param('closingId', new ParseUUIDPipe()) closingId: string,
  ) {
    return this.service.consolidate(auth, closingId);
  }

  @Post('closings/:closingId/reopen')
  @RequirePermissions('cash_closing:manage')
  reopen(
    @CurrentAuth() auth: AuthContext,
    @Param('closingId', new ParseUUIDPipe()) closingId: string,
    @Body(new ZodValidationPipe(reopeningInputSchema)) input: ReopeningInput,
  ) {
    return this.service.reopen(auth, closingId, input);
  }
}
