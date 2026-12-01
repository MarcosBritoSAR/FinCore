import { z } from 'zod';

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z
    .string()
    .min(12, 'A senha deve conter pelo menos 12 caracteres.')
    .max(72, 'A senha deve conter no máximo 72 caracteres.')
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'A senha excede o limite seguro.'),
  companyId: z.string().uuid().optional(),
  totpCode: z.string().trim().regex(/^\d{6}$/, 'O código deve ter 6 dígitos.').optional(),
});

export class LoginDto {
  static readonly schema = loginSchema;

  email!: string;
  password!: string;
  companyId?: string;
  totpCode?: string;
}

export const switchCompanySchema = z.object({ companyId: z.uuid() });

export type LoginInput = z.infer<typeof loginSchema>;
export type SwitchCompanyInput = z.infer<typeof switchCompanySchema>;
