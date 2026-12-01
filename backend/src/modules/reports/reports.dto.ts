import { z } from 'zod';

export const dreQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    basis: z.enum(['COMPETENCE', 'CASH']).default('COMPETENCE'),
    storeId: z.uuid().optional(),
  })
  .refine((value) => value.from <= value.to, { message: 'Período inválido.', path: ['to'] })
  .refine(
    (value) => Date.parse(value.to) - Date.parse(value.from) <= 366 * 2 * 86_400_000,
    { message: 'O período máximo é de dois anos.', path: ['to'] },
  );

export const monthlyQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(12),
});

export type DreQuery = z.infer<typeof dreQuerySchema>;
export type MonthlyQuery = z.infer<typeof monthlyQuerySchema>;
