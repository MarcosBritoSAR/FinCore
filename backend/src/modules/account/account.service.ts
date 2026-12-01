import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { compare, hash } from 'bcryptjs';

import type { AuthContext } from '../../common/auth-context';
import { BCRYPT_COST } from '../../common/security/password-policy';
import { openSecret, sealSecret } from '../../common/security/secret-box';
import { generateTotpSecret, totpUri, verifyTotp } from '../../common/security/totp';
import type { AppEnvironment } from '../../config/environment';
import { PrismaService } from '../../prisma/prisma.service';
import type { MfaCodeInput, MfaDisableInput, PasswordChangeInput } from './account.dto';

@Injectable()
export class AccountService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService<AppEnvironment, true>,
  ) {}

  async profile(auth: AuthContext) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: { id: true, name: true, email: true, mfaEnabled: true, mustChangePassword: true, passwordChangedAt: true, createdAt: true },
    });
    return { ...user, roleKey: auth.roleKey ?? null, company: { id: auth.companyId, name: auth.companyName } };
  }

  async changePassword(auth: AuthContext, input: PasswordChangeInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (!(await compare(input.currentPassword, user.passwordHash))) {
      throw new BadRequestException({ code: 'INVALID_CURRENT_PASSWORD', message: 'A senha atual está incorreta.' });
    }
    if (await compare(input.newPassword, user.passwordHash)) {
      throw new BadRequestException({ code: 'PASSWORD_REUSED', message: 'A nova senha deve ser diferente da atual.' });
    }
    if (input.newPassword.toLowerCase().includes(user.email.split('@')[0]?.toLowerCase() ?? '\u0000')) {
      throw new BadRequestException({ code: 'PASSWORD_WEAK', message: 'A senha não pode conter o seu e-mail.' });
    }
    const passwordHash = await hash(input.newPassword, BCRYPT_COST);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
      });
      // Every other session is revoked so a leaked credential stops working everywhere.
      const revoked = await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null, NOT: { id: auth.sessionId } },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          companyId: auth.companyId,
          actorId: auth.userId,
          action: 'ACCOUNT_PASSWORD_CHANGED',
          entity: 'User',
          entityId: user.id,
          metadata: { revokedSessions: revoked.count },
        },
      });
    });
    return { changed: true };
  }

  async startMfaSetup(auth: AuthContext) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (user.mfaEnabled) {
      throw new ConflictException({ code: 'MFA_ALREADY_ENABLED', message: 'A verificação em duas etapas já está ativa.' });
    }
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaPendingSecret: sealSecret(secret, this.masterSecret()) },
    });
    return { secret, otpauthUrl: totpUri(secret, user.email) };
  }

  async enableMfa(auth: AuthContext, input: MfaCodeInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (!user.mfaPendingSecret) {
      throw new BadRequestException({ code: 'MFA_SETUP_NOT_STARTED', message: 'Inicie a configuração antes de confirmar o código.' });
    }
    const secret = openSecret(user.mfaPendingSecret, this.masterSecret());
    if (!verifyTotp(secret, input.code)) {
      throw new BadRequestException({ code: 'MFA_INVALID', message: 'Código de verificação inválido.' });
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { mfaEnabled: true, mfaSecret: user.mfaPendingSecret, mfaPendingSecret: null },
      }),
      this.prisma.auditLog.create({
        data: { companyId: auth.companyId, actorId: auth.userId, action: 'ACCOUNT_MFA_ENABLED', entity: 'User', entityId: user.id },
      }),
    ]);
    return { mfaEnabled: true };
  }

  async disableMfa(auth: AuthContext, input: MfaDisableInput) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new ConflictException({ code: 'MFA_NOT_ENABLED', message: 'A verificação em duas etapas não está ativa.' });
    }
    const passwordOk = await compare(input.password, user.passwordHash);
    const codeOk = verifyTotp(openSecret(user.mfaSecret, this.masterSecret()), input.code);
    if (!passwordOk || !codeOk) {
      throw new BadRequestException({ code: 'MFA_DISABLE_DENIED', message: 'Senha ou código de verificação inválido.' });
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null } }),
      this.prisma.auditLog.create({
        data: { companyId: auth.companyId, actorId: auth.userId, action: 'ACCOUNT_MFA_DISABLED', entity: 'User', entityId: user.id },
      }),
    ]);
    return { mfaEnabled: false };
  }

  async sessions(auth: AuthContext) {
    const sessions = await this.prisma.session.findMany({
      where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        userAgent: true,
        ipAddress: true,
        company: { select: { id: true, name: true } },
      },
      orderBy: { lastSeenAt: 'desc' },
    });
    return sessions.map((session) => ({ ...session, current: session.id === auth.sessionId }));
  }

  async revokeSession(auth: AuthContext, sessionId: string) {
    if (sessionId === auth.sessionId) {
      throw new BadRequestException({ code: 'CURRENT_SESSION', message: 'Use "Sair" para encerrar a sessão atual.' });
    }
    const result = await this.prisma.session.updateMany({
      where: { id: sessionId, userId: auth.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Sessão não encontrada.' });
    await this.prisma.auditLog.create({
      data: { companyId: auth.companyId, actorId: auth.userId, action: 'ACCOUNT_SESSION_REVOKED', entity: 'Session', entityId: sessionId },
    });
    return { revoked: true };
  }

  async revokeOtherSessions(auth: AuthContext) {
    const result = await this.prisma.session.updateMany({
      where: { userId: auth.userId, revokedAt: null, NOT: { id: auth.sessionId } },
      data: { revokedAt: new Date() },
    });
    await this.prisma.auditLog.create({
      data: {
        companyId: auth.companyId,
        actorId: auth.userId,
        action: 'ACCOUNT_OTHER_SESSIONS_REVOKED',
        entity: 'Session',
        entityId: auth.sessionId,
        metadata: { count: result.count },
      },
    });
    return { revoked: result.count };
  }

  private masterSecret(): string {
    return this.config.getOrThrow('SESSION_SECRET');
  }
}
