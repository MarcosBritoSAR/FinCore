import {
  CanActivate,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

import type { AppEnvironment } from '../../config/environment';
import { ALLOW_PENDING_PASSWORD_KEY, IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export const SESSION_COOKIE_NAME = 'fincore_session';
/** Sessions without activity for this long are rejected even before the absolute expiry. */
export const SESSION_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const LAST_SEEN_REFRESH_MS = 5 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function createCsrfToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('base64url');
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector)
    private readonly reflector: Reflector,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(ConfigService)
    private readonly config: ConfigService<AppEnvironment, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawToken = request.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    if (!rawToken) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Autenticação necessária.' });
    }

    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash: hashToken(rawToken),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            active: true,
            mustChangePassword: true,
            mfaEnabled: true,
            memberships: {
              where: {
                active: true,
                company: { is: { active: true } },
              },
              include: {
                company: { select: { id: true, name: true } },
                role: {
                  include: {
                    permissions: { include: { permission: true } },
                  },
                },
              },
            },
          },
        },
        company: { select: { id: true, name: true, active: true } },
      },
    });

    if (!session || !session.user.active || !session.company.active) {
      throw new UnauthorizedException({ code: 'SESSION_INVALID', message: 'Sessão inválida ou expirada.' });
    }

    const lastSeenAt = session.lastSeenAt instanceof Date ? session.lastSeenAt.getTime() : Date.now();
    if (Date.now() - lastSeenAt > SESSION_IDLE_TIMEOUT_MS) {
      await this.prisma.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException({ code: 'SESSION_IDLE_TIMEOUT', message: 'Sessão encerrada por inatividade.' });
    }
    if (Date.now() - lastSeenAt > LAST_SEEN_REFRESH_MS) {
      await this.prisma.session.updateMany({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
    }

    const requestedCompanyId = request.header('x-company-id') ?? session.companyId;
    const membership = session.user.memberships.find(
      (candidate) => candidate.companyId === requestedCompanyId,
    );

    if (!membership) {
      throw new ForbiddenException({
        code: 'COMPANY_ACCESS_DENIED',
        message: 'O usuário não possui acesso à empresa solicitada.',
      });
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
      const suppliedCsrfToken = request.header('x-csrf-token') ?? '';
      const expectedCsrfToken = createCsrfToken(
        rawToken,
        this.config.getOrThrow('SESSION_SECRET'),
      );

      if (!safeEqual(suppliedCsrfToken, expectedCsrfToken)) {
        throw new ForbiddenException({
          code: 'CSRF_VALIDATION_FAILED',
          message: 'Token de segurança inválido ou ausente.',
        });
      }
    }

    const allowPendingPassword = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (session.user.mustChangePassword && !allowPendingPassword) {
      throw new ForbiddenException({
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Defina uma nova senha antes de continuar.',
      });
    }

    request.auth = {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      sessionId: session.id,
      companyId: membership.companyId,
      companyName: membership.company.name,
      permissions: membership.role.permissions.map((item) => item.permission.key),
      csrfToken: createCsrfToken(rawToken, this.config.getOrThrow('SESSION_SECRET')),
      roleKey: membership.role.key,
      mustChangePassword: session.user.mustChangePassword ?? false,
      mfaEnabled: session.user.mfaEnabled ?? false,
    };

    return true;
  }
}
