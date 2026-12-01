import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import type { AppEnvironment } from '../../config/environment';
import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { AllowPendingPasswordChange, Public } from '../../common/decorators/public.decorator';
import { SESSION_COOKIE_NAME } from '../../common/guards/auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';
import { LoginDto, switchCompanySchema, type SwitchCompanyInput } from './login.dto';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService)
    private readonly auth: AuthService,
    @Inject(ConfigService)
    private readonly config: ConfigService<AppEnvironment, true>,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginDto.schema)) input: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(input, {
      ipAddress: request.ip,
      userAgent: request.header('user-agent'),
    });

    response.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      this.auth.sessionCookieOptions(this.config.getOrThrow('NODE_ENV') === 'production'),
    );

    const { token: _token, ...publicResult } = result;

    return publicResult;
  }

  @Get('me')
  @AllowPendingPasswordChange()
  me(@CurrentAuth() auth: AuthContext) {
    return this.auth.current(auth);
  }

  @Get('companies')
  companies(@CurrentAuth() auth: AuthContext) {
    return this.auth.listCompanies(auth);
  }

  @Post('switch-company')
  @HttpCode(HttpStatus.OK)
  async switchCompany(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(switchCompanySchema)) input: SwitchCompanyInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.switchCompany(auth, input.companyId, {
      ipAddress: request.ip,
      userAgent: request.header('user-agent'),
    });
    response.cookie(
      SESSION_COOKIE_NAME,
      result.token,
      this.auth.sessionCookieOptions(this.config.getOrThrow('NODE_ENV') === 'production'),
    );
    const { token: _token, ...publicResult } = result;
    return publicResult;
  }

  @Post('logout')
  @AllowPendingPasswordChange()
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.logout(auth);

    response.clearCookie(
      SESSION_COOKIE_NAME,
      this.auth.sessionCookieOptions(this.config.getOrThrow('NODE_ENV') === 'production'),
    );

    return result;
  }
}
