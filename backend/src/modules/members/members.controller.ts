import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';

import type { AuthContext } from '../../common/auth-context';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  auditQuerySchema,
  memberCreateSchema,
  memberUpdateSchema,
  type AuditQuery,
  type MemberCreateInput,
  type MemberUpdateInput,
} from './members.dto';
import { MembersService } from './members.service';

@Controller()
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Get('members')
  @RequirePermissions('members:manage')
  list(@CurrentAuth() auth: AuthContext) {
    return this.members.list(auth);
  }

  @Get('members/roles')
  @RequirePermissions('members:manage')
  roles() {
    return this.members.roles();
  }

  @Post('members')
  @RequirePermissions('members:manage')
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodValidationPipe(memberCreateSchema)) input: MemberCreateInput) {
    return this.members.create(auth, input);
  }

  @Patch('members/:membershipId')
  @RequirePermissions('members:manage')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body(new ZodValidationPipe(memberUpdateSchema)) input: MemberUpdateInput,
  ) {
    return this.members.update(auth, membershipId, input);
  }

  @Post('members/:membershipId/reset-password')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('members:manage')
  resetPassword(@CurrentAuth() auth: AuthContext, @Param('membershipId', ParseUUIDPipe) membershipId: string) {
    return this.members.resetPassword(auth, membershipId);
  }

  @Post('members/:membershipId/reset-mfa')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('members:manage')
  resetMfa(@CurrentAuth() auth: AuthContext, @Param('membershipId', ParseUUIDPipe) membershipId: string) {
    return this.members.resetMfa(auth, membershipId);
  }

  @Post('members/:membershipId/unlock')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('members:manage')
  unlock(@CurrentAuth() auth: AuthContext, @Param('membershipId', ParseUUIDPipe) membershipId: string) {
    return this.members.unlock(auth, membershipId);
  }

  @Get('audit')
  @RequirePermissions('audit:read')
  audit(@CurrentAuth() auth: AuthContext, @Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQuery) {
    return this.members.auditLog(auth, query);
  }
}
