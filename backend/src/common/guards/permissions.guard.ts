import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { REQUIRED_PERMISSIONS_KEY } from '../decorators/permissions.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const grantedPermissions = request.auth?.permissions ?? [];
    const hasEveryPermission = requiredPermissions.every((permission) =>
      grantedPermissions.includes(permission),
    );

    if (!hasEveryPermission) {
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: 'O usuário não possui permissão para esta operação.',
      });
    }

    return true;
  }
}
