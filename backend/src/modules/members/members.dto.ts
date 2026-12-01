import { z } from 'zod';

import { passwordSchema } from '../../common/security/password-policy';

const roleKey = z.enum(['COMPANY_ADMIN', 'FINANCE_USER', 'AUDITOR']);

export const memberCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  roleKey,
  temporaryPassword: passwordSchema.optional(),
});

export const memberUpdateSchema = z
  .object({
    roleKey: roleKey.optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => value.roleKey !== undefined || value.active !== undefined, 'Informe ao menos uma alteração.');

export const auditQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  actorId: z.uuid().optional(),
  action: z.string().trim().max(80).optional(),
  entity: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50),
});

export type MemberCreateInput = z.infer<typeof memberCreateSchema>;
export type MemberUpdateInput = z.infer<typeof memberUpdateSchema>;
export type AuditQuery = z.infer<typeof auditQuerySchema>;
