import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';

import { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  accountInputSchema,
  agentInputSchema,
  categoryInputSchema,
  customerInputSchema,
  cashPointInputSchema,
  holdingInputSchema,
  namedInputSchema,
  paymentMethodInputSchema,
  registrationStoreInputSchema,
  statusInputSchema,
} from './registrations.dto';
import { RegistrationsService } from './registrations.service';

@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  @Get()
  @RequirePermissions('company:read')
  list(@CurrentAuth() auth: AuthContext) {
    return this.registrations.list(auth);
  }

  @Post('holdings')
  @RequirePermissions('payables:manage')
  createHolding(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(holdingInputSchema)) input: any) {
    return this.registrations.createHolding(auth, input);
  }

  @Post('stores')
  @RequirePermissions('payables:manage')
  createStore(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(registrationStoreInputSchema)) input: any) {
    return this.registrations.createStore(auth, input);
  }

  @Post('suppliers')
  @RequirePermissions('payables:manage')
  createSupplier(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(namedInputSchema)) input: any) {
    return this.registrations.createNamed(auth, 'supplier', input.name);
  }

  @Post('customers')
  @RequirePermissions('receivables:manage')
  createCustomer(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(customerInputSchema)) input: any) {
    return this.registrations.createCustomer(auth, input);
  }

  @Post('agents')
  @RequirePermissions('payables:manage')
  createAgent(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(agentInputSchema)) input: any) {
    return this.registrations.createAgent(auth, input);
  }

  @Post('accounts')
  @RequirePermissions('payables:manage')
  createAccount(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(accountInputSchema)) input: any) {
    return this.registrations.createAccount(auth, input);
  }

  @Post('points')
  @RequirePermissions('cash_closing:manage')
  createPoint(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(cashPointInputSchema)) input: any) {
    return this.registrations.createPoint(auth, input);
  }

  @Post('payment-methods')
  @RequirePermissions('revenue_declaration:manage')
  createPaymentMethod(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(paymentMethodInputSchema)) input: any) {
    return this.registrations.createPaymentMethod(auth, input);
  }

  @Post('categories')
  @RequirePermissions('payables:manage')
  createCategory(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(categoryInputSchema)) input: any) {
    return this.registrations.createCategory(auth, input);
  }

  @Post('document-species')
  @RequirePermissions('payables:manage')
  createDocumentSpecies(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(namedInputSchema)) input: any) {
    return this.registrations.createNamed(auth, 'documentSpecies', input.name);
  }

  @Post('origins')
  @RequirePermissions('payables:manage')
  createOrigin(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(namedInputSchema)) input: any) {
    return this.registrations.createNamed(auth, 'origin', input.name);
  }

  @Patch(':entity/:id/status')
  @RequirePermissions('payables:manage')
  setStatus(
    @CurrentAuth() auth: AuthContext,
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(statusInputSchema)) input: { active: boolean },
  ) {
    return this.registrations.setStatus(auth, entity, id, input.active);
  }
}
