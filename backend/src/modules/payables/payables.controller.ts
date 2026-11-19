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
  financialAccountInputSchema,
  holdingInputSchema,
  payableCancelInputSchema,
  payableCatalogInputSchema,
  payableListQuerySchema,
  payableRenegotiationInputSchema,
  payableReversalInputSchema,
  payableSettlementInputSchema,
  payableTitleInputSchema,
  storeInputSchema,
  type FinancialAccountInput,
  type HoldingInput,
  type PayableCancelInput,
  type PayableCatalogInput,
  type PayableListQuery,
  type PayableRenegotiationInput,
  type PayableReversalInput,
  type PayableSettlementInput,
  type PayableTitleInput,
  type StoreInput,
} from './payables.dto';
import { PayablesService } from './payables.service';

@Controller('payables')
export class PayablesController {
  constructor(@Inject(PayablesService) private readonly payables: PayablesService) {}

  @Get('options')
  @RequirePermissions('payables:read')
  options(@CurrentAuth() auth: AuthContext) {
    return this.payables.listOptions(auth);
  }

  @Post('holdings')
  @RequirePermissions('payables:manage')
  createHolding(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(holdingInputSchema)) input: HoldingInput,
  ) {
    return this.payables.createHolding(auth, input);
  }

  @Post('stores')
  @RequirePermissions('payables:manage')
  createStore(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(storeInputSchema)) input: StoreInput,
  ) {
    return this.payables.createStore(auth, input);
  }

  @Post('suppliers')
  @RequirePermissions('payables:manage')
  createSupplier(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(payableCatalogInputSchema)) input: PayableCatalogInput,
  ) {
    return this.payables.createSupplier(auth, input);
  }

  @Post('categories')
  @RequirePermissions('payables:manage')
  createCategory(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(payableCatalogInputSchema)) input: PayableCatalogInput,
  ) {
    return this.payables.createCategory(auth, input);
  }

  @Post('document-species')
  @RequirePermissions('payables:manage')
  createDocumentSpecies(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(payableCatalogInputSchema)) input: PayableCatalogInput,
  ) {
    return this.payables.createDocumentSpecies(auth, input);
  }

  @Get('accounts')
  @RequirePermissions('payables:read')
  accounts(@CurrentAuth() auth: AuthContext) {
    return this.payables.listAccounts(auth);
  }

  @Post('accounts')
  @RequirePermissions('payables:manage')
  createAccount(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(financialAccountInputSchema)) input: FinancialAccountInput,
  ) {
    return this.payables.createFinancialAccount(auth, input);
  }

  @Get('accounts/:id/movements')
  @RequirePermissions('payables:read')
  accountMovements(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) accountId: string,
  ) {
    return this.payables.listAccountMovements(auth, accountId);
  }

  @Get()
  @RequirePermissions('payables:read')
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(payableListQuerySchema)) query: PayableListQuery,
  ) {
    return this.payables.list(auth, query);
  }

  @Post()
  @RequirePermissions('payables:manage')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(payableTitleInputSchema)) input: PayableTitleInput,
  ) {
    return this.payables.create(auth, input);
  }

  @Get(':id')
  @RequirePermissions('payables:read')
  getById(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.payables.getById(auth, id);
  }

  @Patch(':id')
  @RequirePermissions('payables:manage')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(payableTitleInputSchema)) input: PayableTitleInput,
  ) {
    return this.payables.update(auth, id, input);
  }

  @Post(':id/settlements')
  @RequirePermissions('payables:manage')
  settle(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(payableSettlementInputSchema)) input: PayableSettlementInput,
  ) {
    return this.payables.settle(auth, id, input);
  }

  @Post(':id/cancel')
  @RequirePermissions('payables:manage')
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(payableCancelInputSchema)) input: PayableCancelInput,
  ) {
    return this.payables.cancel(auth, id, input);
  }

  @Post(':id/renegotiate')
  @RequirePermissions('payables:manage')
  renegotiate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(payableRenegotiationInputSchema)) input: PayableRenegotiationInput,
  ) {
    return this.payables.renegotiate(auth, id, input);
  }

  @Post('settlements/:settlementId/reverse')
  @RequirePermissions('payables:manage')
  reverseSettlement(
    @CurrentAuth() auth: AuthContext,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body(new ZodValidationPipe(payableReversalInputSchema)) input: PayableReversalInput,
  ) {
    return this.payables.reverseSettlement(auth, settlementId, input);
  }
}
