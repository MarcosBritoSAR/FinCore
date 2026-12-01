import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { AllowPendingPasswordChange } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  mfaCodeSchema,
  mfaDisableSchema,
  passwordChangeSchema,
  type MfaCodeInput,
  type MfaDisableInput,
  type PasswordChangeInput,
} from './account.dto';
import { AccountService } from './account.service';

/** Self-service endpoints: every authenticated user manages only their own account. */
@Controller('account')
export class AccountController {
  constructor(@Inject(AccountService) private readonly account: AccountService) {}

  @Get()
  @AllowPendingPasswordChange()
  profile(@CurrentAuth() auth: AuthContext) {
    return this.account.profile(auth);
  }

  @Post('password')
  @AllowPendingPasswordChange()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(passwordChangeSchema)) input: PasswordChangeInput,
  ) {
    return this.account.changePassword(auth, input);
  }

  @Post('mfa/setup')
  @HttpCode(HttpStatus.OK)
  startMfaSetup(@CurrentAuth() auth: AuthContext) {
    return this.account.startMfaSetup(auth);
  }

  @Post('mfa/enable')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  enableMfa(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(mfaCodeSchema)) input: MfaCodeInput) {
    return this.account.enableMfa(auth, input);
  }

  @Post('mfa/disable')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  disableMfa(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(mfaDisableSchema)) input: MfaDisableInput) {
    return this.account.disableMfa(auth, input);
  }

  @Get('sessions')
  sessions(@CurrentAuth() auth: AuthContext) {
    return this.account.sessions(auth);
  }

  @Post('sessions/revoke-others')
  @HttpCode(HttpStatus.OK)
  revokeOthers(@CurrentAuth() auth: AuthContext) {
    return this.account.revokeOtherSessions(auth);
  }

  @Delete('sessions/:sessionId')
  revokeSession(@CurrentAuth() auth: AuthContext, @Param('sessionId', ParseUUIDPipe) sessionId: string) {
    return this.account.revokeSession(auth, sessionId);
  }
}
