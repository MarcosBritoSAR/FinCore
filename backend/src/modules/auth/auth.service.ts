import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { compare } from 'bcryptjs';
import { createHash, createHmac, randomBytes } from 'node:crypto';

import type { AppEnvironment } from '../../config/environment';
import type { AuthContext } from '../../common/auth-context';
import { openSecret } from '../../common/security/secret-box';
import { verifyTotp } from '../../common/security/totp';
import { PrismaService } from '../../prisma/prisma.service';
import type { LoginInput } from './login.dto';

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

export interface LoginResult {
  token: string;
  csrfToken: string;
  expiresAt: string;
  user: { id: string; email: string; name: string };
  company: { id: string; name: string };
  permissions: string[];
  mustChangePassword: boolean;
  mfaEnabled: boolean;
}

export interface RequestMetadata {
  ipAddress?: string;
  userAgent?: string;
}

type DbClient = Prisma.TransactionClient | PrismaService;

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(ConfigService)
    private readonly config: ConfigService<AppEnvironment, true>,
  ) {}

  async login(input: LoginInput, metadata: RequestMetadata): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email.trim().toLowerCase() },
      include: {
        memberships: {
          where: {
            active: true,
            company: { is: { active: true } },
          },
          include: {
            company: { select: { id: true, name: true } },
            role: {
              include: { permissions: { include: { permission: true } } },
            },
          },
        },
      },
    });

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException(
        {
          code: 'ACCOUNT_LOCKED',
          message: 'Conta temporariamente bloqueada após tentativas inválidas. Tente novamente mais tarde.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordMatches = user ? await compare(input.password, user.passwordHash) : false;

    if (!user || !user.active || !passwordMatches) {
      if (user && user.active) await this.registerFailedLogin(user.id, user.failedLoginCount);
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha inválidos.',
      });
    }

    if (user.mfaEnabled) {
      if (!input.totpCode) {
        throw new UnauthorizedException({
          code: 'MFA_REQUIRED',
          message: 'Informe o código do aplicativo autenticador.',
        });
      }
      const secret = user.mfaSecret ? openSecret(user.mfaSecret, this.config.getOrThrow('SESSION_SECRET')) : null;
      if (!secret || !verifyTotp(secret, input.totpCode)) {
        await this.registerFailedLogin(user.id, user.failedLoginCount);
        throw new UnauthorizedException({
          code: 'MFA_INVALID',
          message: 'Código de verificação inválido.',
        });
      }
    }

    if (user.memberships.length === 0) {
      throw new ForbiddenException({
        code: 'COMPANY_ACCESS_DENIED',
        message: 'O usuário não possui vínculo ativo com uma empresa.',
      });
    }

    const membership = input.companyId
      ? user.memberships.find((item) => item.companyId === input.companyId)
      : user.memberships.length === 1
        ? user.memberships[0]
        : undefined;

    if (!membership && !input.companyId) {
      throw new ConflictException({
        code: 'COMPANY_SELECTION_REQUIRED',
        message: 'Selecione uma empresa para iniciar a sessão.',
        details: {
          companies: user.memberships.map((item) => item.company),
        },
      });
    }

    if (!membership) {
      throw new ForbiddenException({
        code: 'COMPANY_ACCESS_DENIED',
        message: 'O usuário não possui acesso à empresa solicitada.',
      });
    }

    if (user.failedLoginCount > 0 || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
    }

    const session = await this.createSession(this.prisma, user.id, membership.companyId, metadata, 'AUTH_LOGIN');

    return {
      ...session,
      user: { id: user.id, email: user.email, name: user.name },
      company: membership.company,
      permissions: membership.role.permissions.map((item) => item.permission.key),
      mustChangePassword: user.mustChangePassword,
      mfaEnabled: user.mfaEnabled,
    };
  }

  async listCompanies(auth: AuthContext) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: auth.userId, active: true, company: { is: { active: true } } },
      select: { company: { select: { id: true, name: true } }, role: { select: { key: true, name: true } } },
      orderBy: { company: { name: 'asc' } },
    });
    return memberships.map((item) => ({ ...item.company, role: item.role, current: item.company.id === auth.companyId }));
  }

  /** Replaces the current session with a new one bound to another company of the same user. */
  async switchCompany(auth: AuthContext, companyId: string, metadata: RequestMetadata): Promise<LoginResult> {
    const membership = await this.prisma.membership.findFirst({
      where: { userId: auth.userId, companyId, active: true, company: { is: { active: true } } },
      include: {
        company: { select: { id: true, name: true } },
        role: { include: { permissions: { include: { permission: true } } } },
        user: { select: { id: true, email: true, name: true, mustChangePassword: true, mfaEnabled: true } },
      },
    });
    if (!membership) {
      throw new ForbiddenException({ code: 'COMPANY_ACCESS_DENIED', message: 'O usuário não possui acesso à empresa solicitada.' });
    }

    const session = await this.prisma.$transaction(async (transaction) => {
      await transaction.session.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await transaction.auditLog.create({
        data: {
          companyId: auth.companyId,
          actorId: auth.userId,
          action: 'AUTH_COMPANY_SWITCHED_OUT',
          entity: 'Session',
          entityId: auth.sessionId,
          metadata: { toCompanyId: companyId },
        },
      });
      return this.createSession(transaction, auth.userId, companyId, metadata, 'AUTH_COMPANY_SWITCHED_IN');
    });

    return {
      ...session,
      user: { id: membership.user.id, email: membership.user.email, name: membership.user.name },
      company: membership.company,
      permissions: membership.role.permissions.map((item) => item.permission.key),
      mustChangePassword: membership.user.mustChangePassword,
      mfaEnabled: membership.user.mfaEnabled,
    };
  }

  async logout(auth: AuthContext): Promise<{ loggedOut: true }> {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.session.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await transaction.auditLog.create({
        data: {
          companyId: auth.companyId,
          actorId: auth.userId,
          action: 'AUTH_LOGOUT',
          entity: 'Session',
          entityId: auth.sessionId,
        },
      });
    });

    return { loggedOut: true };
  }

  current(auth: AuthContext): Omit<LoginResult, 'token' | 'expiresAt'> {
    return {
      csrfToken: auth.csrfToken,
      user: { id: auth.userId, email: auth.email, name: auth.name },
      company: { id: auth.companyId, name: auth.companyName },
      permissions: auth.permissions,
      mustChangePassword: auth.mustChangePassword ?? false,
      mfaEnabled: auth.mfaEnabled ?? false,
    };
  }

  sessionCookieOptions(isProduction: boolean): {
    httpOnly: true;
    secure: boolean;
    sameSite: 'lax';
    path: '/';
    maxAge: number;
  } {
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_MS,
    };
  }

  private async createSession(
    db: DbClient,
    userId: string,
    companyId: string,
    metadata: RequestMetadata,
    auditAction: string,
  ): Promise<{ token: string; csrfToken: string; expiresAt: string }> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const userAgent = metadata.userAgent?.slice(0, 512);

    const write = async (transaction: Prisma.TransactionClient) => {
      const session = await transaction.session.create({
        data: { userId, companyId, tokenHash, expiresAt, userAgent, ipAddress: metadata.ipAddress },
      });
      await transaction.auditLog.create({
        data: {
          companyId,
          actorId: userId,
          action: auditAction,
          entity: 'Session',
          entityId: session.id,
          metadata: {
            userAgent: userAgent ?? null,
            ipAddress: metadata.ipAddress ?? null,
          } as Prisma.InputJsonValue,
        },
      });
    };

    if ('$transaction' in db) {
      await db.$transaction(write);
    } else {
      await write(db);
    }

    return { token: rawToken, csrfToken: this.createCsrfToken(rawToken), expiresAt: expiresAt.toISOString() };
  }

  private async registerFailedLogin(userId: string, previousFailures: number): Promise<void> {
    const failures = previousFailures + 1;
    const locked = failures >= MAX_FAILED_LOGINS;
    await this.prisma.user.update({
      where: { id: userId },
      data: locked
        ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MS) }
        : { failedLoginCount: failures },
    });
  }

  private createCsrfToken(rawToken: string): string {
    return createHmac('sha256', this.config.getOrThrow('SESSION_SECRET'))
      .update(rawToken)
      .digest('base64url');
  }
}
