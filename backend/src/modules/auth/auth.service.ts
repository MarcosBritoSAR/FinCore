import {
  ConflictException,
  ForbiddenException,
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
import { PrismaService } from '../../prisma/prisma.service';
import type { LoginInput } from './login.dto';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export interface LoginResult {
  token: string;
  csrfToken: string;
  expiresAt: string;
  user: { id: string; email: string; name: string };
  company: { id: string; name: string };
  permissions: string[];
}

export interface RequestMetadata {
  ipAddress?: string;
  userAgent?: string;
}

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

    const passwordMatches = user ? await compare(input.password, user.passwordHash) : false;

    if (!user || !user.active || !passwordMatches) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha inválidos.',
      });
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

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const userAgent = metadata.userAgent?.slice(0, 512);

    await this.prisma.$transaction(async (transaction) => {
      const session = await transaction.session.create({
        data: {
          userId: user.id,
          companyId: membership.companyId,
          tokenHash,
          expiresAt,
          userAgent,
          ipAddress: metadata.ipAddress,
        },
      });

      await transaction.auditLog.create({
        data: {
          companyId: membership.companyId,
          actorId: user.id,
          action: 'AUTH_LOGIN',
          entity: 'Session',
          entityId: session.id,
          metadata: {
            userAgent: userAgent ?? null,
            ipAddress: metadata.ipAddress ?? null,
          } as Prisma.InputJsonValue,
        },
      });
    });

    return {
      token: rawToken,
      csrfToken: this.createCsrfToken(rawToken),
      expiresAt: expiresAt.toISOString(),
      user: { id: user.id, email: user.email, name: user.name },
      company: membership.company,
      permissions: membership.role.permissions.map((item) => item.permission.key),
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

  private createCsrfToken(rawToken: string): string {
    return createHmac('sha256', this.config.getOrThrow('SESSION_SECRET'))
      .update(rawToken)
      .digest('base64url');
  }
}
