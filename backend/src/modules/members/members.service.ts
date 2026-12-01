import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hash } from 'bcryptjs';

import type { AuthContext } from '../../common/auth-context';
import { asDate, isPrismaError } from '../../common/finance';
import { BCRYPT_COST, generateTemporaryPassword } from '../../common/security/password-policy';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuditQuery, MemberCreateInput, MemberUpdateInput } from './members.dto';

const ADMIN_ROLE = 'COMPANY_ADMIN';

@Injectable()
export class MembersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(auth: AuthContext) {
    const memberships = await this.prisma.membership.findMany({
      where: { companyId: auth.companyId },
      include: {
        role: { select: { key: true, name: true } },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            active: true,
            mfaEnabled: true,
            mustChangePassword: true,
            lockedUntil: true,
            _count: { select: { memberships: true } },
          },
        },
      },
      orderBy: [{ active: 'desc' }, { user: { name: 'asc' } }],
    });
    const lastSeen = await this.prisma.session.groupBy({
      by: ['userId'],
      where: { companyId: auth.companyId, userId: { in: memberships.map((item) => item.userId) } },
      _max: { lastSeenAt: true },
    });
    const lastSeenByUser = new Map(lastSeen.map((item) => [item.userId, item._max.lastSeenAt]));
    return memberships.map((membership) => ({
      id: membership.id,
      active: membership.active,
      createdAt: membership.createdAt,
      role: membership.role,
      isCurrentUser: membership.userId === auth.userId,
      lastSeenAt: lastSeenByUser.get(membership.userId) ?? null,
      user: {
        id: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        active: membership.user.active,
        mfaEnabled: membership.user.mfaEnabled,
        mustChangePassword: membership.user.mustChangePassword,
        locked: Boolean(membership.user.lockedUntil && membership.user.lockedUntil > new Date()),
        sharedWithOtherCompanies: membership.user._count.memberships > 1,
      },
    }));
  }

  async roles() {
    const roles = await this.prisma.role.findMany({
      include: { permissions: { include: { permission: true } } },
      orderBy: { name: 'asc' },
    });
    return roles.map((role) => ({
      key: role.key,
      name: role.name,
      description: role.description,
      permissions: role.permissions.map((item) => ({ key: item.permission.key, description: item.permission.description })),
    }));
  }

  /**
   * Adds a person to the company. New users receive a temporary password (returned once) and must
   * replace it on first login. Existing users keep their own credentials and only gain the membership.
   */
  async create(auth: AuthContext, input: MemberCreateInput) {
    const role = await this.findRole(input.roleKey);
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: { memberships: { where: { companyId: auth.companyId } } },
    });

    if (existing?.memberships.length) {
      throw new ConflictException({ code: 'MEMBER_EXISTS', message: 'Este e-mail já está vinculado à empresa.' });
    }

    const temporaryPassword = existing ? null : input.temporaryPassword ?? generateTemporaryPassword();
    try {
      const membership = await this.prisma.$transaction(async (tx) => {
        const user =
          existing ??
          (await tx.user.create({
            data: {
              email: input.email,
              name: input.name,
              passwordHash: await hash(temporaryPassword as string, BCRYPT_COST),
              mustChangePassword: true,
            },
          }));
        const created = await tx.membership.create({
          data: { companyId: auth.companyId, userId: user.id, roleId: role.id },
        });
        await this.audit(tx, auth, 'MEMBER_ADDED', created.id, {
          userId: user.id,
          email: user.email,
          role: role.key,
          newUser: !existing,
        });
        return created;
      });
      return {
        membershipId: membership.id,
        existingUser: Boolean(existing),
        temporaryPassword,
      };
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException({ code: 'MEMBER_EXISTS', message: 'Este e-mail já está cadastrado.' });
      }
      throw error;
    }
  }

  async update(auth: AuthContext, membershipId: string, input: MemberUpdateInput) {
    const membership = await this.findMembership(auth, membershipId);
    if (membership.userId === auth.userId) {
      throw new BadRequestException({ code: 'SELF_MODIFICATION', message: 'Você não pode alterar o próprio papel ou desativar a si mesmo.' });
    }
    const role = input.roleKey ? await this.findRole(input.roleKey) : null;

    await this.prisma.$transaction(
      async (tx) => {
        const losesAdmin =
          membership.role.key === ADMIN_ROLE &&
          membership.active &&
          ((role && role.key !== ADMIN_ROLE) || input.active === false);
        if (losesAdmin) {
          const otherAdmins = await tx.membership.count({
            where: { companyId: auth.companyId, active: true, role: { key: ADMIN_ROLE }, NOT: { id: membership.id } },
          });
          if (otherAdmins === 0) {
            throw new BadRequestException({ code: 'LAST_ADMIN', message: 'A empresa precisa de pelo menos um administrador ativo.' });
          }
        }
        await tx.membership.update({
          where: { id: membership.id },
          data: { ...(role ? { roleId: role.id } : {}), ...(input.active !== undefined ? { active: input.active } : {}) },
        });
        // Permissions are resolved per request, but sessions are revoked so the change is unambiguous.
        if (input.active === false || role) {
          await tx.session.updateMany({
            where: { userId: membership.userId, companyId: auth.companyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await this.audit(tx, auth, 'MEMBER_UPDATED', membership.id, {
          userId: membership.userId,
          previousRole: membership.role.key,
          role: role?.key ?? membership.role.key,
          previousActive: membership.active,
          active: input.active ?? membership.active,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { updated: true };
  }

  async resetPassword(auth: AuthContext, membershipId: string) {
    const membership = await this.findManageableUser(auth, membershipId);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hash(temporaryPassword, BCRYPT_COST);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: membership.userId },
        data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.session.updateMany({ where: { userId: membership.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit(tx, auth, 'MEMBER_PASSWORD_RESET', membership.id, { userId: membership.userId });
    });
    return { temporaryPassword };
  }

  async resetMfa(auth: AuthContext, membershipId: string) {
    const membership = await this.findManageableUser(auth, membershipId);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: membership.userId },
        data: { mfaEnabled: false, mfaSecret: null, mfaPendingSecret: null },
      });
      await tx.session.updateMany({ where: { userId: membership.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit(tx, auth, 'MEMBER_MFA_RESET', membership.id, { userId: membership.userId });
    });
    return { mfaEnabled: false };
  }

  async unlock(auth: AuthContext, membershipId: string) {
    const membership = await this.findMembership(auth, membershipId);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: membership.userId }, data: { failedLoginCount: 0, lockedUntil: null } });
      await this.audit(tx, auth, 'MEMBER_UNLOCKED', membership.id, { userId: membership.userId });
    });
    return { unlocked: true };
  }

  async auditLog(auth: AuthContext, query: AuditQuery) {
    const where: Prisma.AuditLogWhereInput = {
      companyId: auth.companyId,
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.entity ? { entity: query.entity } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: asDate(query.from) } : {}),
              ...(query.to ? { lt: new Date(asDate(query.to).getTime() + 86_400_000) } : {}),
            },
          }
        : {}),
    };
    const [total, items, actions, entities, actors] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.auditLog.findMany({ where: { companyId: auth.companyId }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
      this.prisma.auditLog.findMany({ where: { companyId: auth.companyId }, distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
      this.prisma.membership.findMany({
        where: { companyId: auth.companyId },
        select: { user: { select: { id: true, name: true } } },
        orderBy: { user: { name: 'asc' } },
      }),
    ]);
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      facets: {
        actions: actions.map((item) => item.action),
        entities: entities.map((item) => item.entity),
        actors: actors.map((item) => item.user),
      },
    };
  }

  /** Global credential changes are only allowed for users who belong exclusively to this company. */
  private async findManageableUser(auth: AuthContext, membershipId: string) {
    const membership = await this.findMembership(auth, membershipId);
    if (membership.userId === auth.userId) {
      throw new BadRequestException({ code: 'SELF_MODIFICATION', message: 'Use "Minha conta" para alterar as suas próprias credenciais.' });
    }
    const memberships = await this.prisma.membership.count({ where: { userId: membership.userId } });
    if (memberships > 1) {
      throw new ConflictException({
        code: 'USER_SHARED_ACROSS_COMPANIES',
        message: 'Este usuário também acessa outras empresas; a redefinição deve ser feita pelo próprio usuário ou pelo suporte.',
      });
    }
    return membership;
  }

  private async findMembership(auth: AuthContext, membershipId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { id: membershipId, companyId: auth.companyId },
      include: { role: { select: { key: true } } },
    });
    if (!membership) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Usuário não encontrado nesta empresa.' });
    return membership;
  }

  private async findRole(key: string) {
    const role = await this.prisma.role.findUnique({ where: { key } });
    if (!role) throw new BadRequestException({ code: 'ROLE_NOT_FOUND', message: 'Papel não encontrado.' });
    return role;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    auth: AuthContext,
    action: string,
    membershipId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await tx.auditLog.create({
      data: { companyId: auth.companyId, actorId: auth.userId, action, entity: 'Membership', entityId: membershipId, metadata },
    });
  }
}
