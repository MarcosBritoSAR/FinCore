import { z } from 'zod';

import { passwordSchema } from '../../common/security/password-policy';

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(72),
    newPassword: passwordSchema,
  });

export const mfaCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'O código deve ter 6 dígitos.'),
});

export const mfaDisableSchema = mfaCodeSchema.extend({
  password: z.string().min(1).max(72),
});

export type PasswordChangeInput = z.infer<typeof passwordChangeSchema>;
export type MfaCodeInput = z.infer<typeof mfaCodeSchema>;
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>;
