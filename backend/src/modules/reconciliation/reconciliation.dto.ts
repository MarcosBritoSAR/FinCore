import { z } from 'zod';

export const MAX_OFX_CHARS = 4_000_000;

export const statementImportSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  content: z.string().min(10).max(MAX_OFX_CHARS, 'O arquivo OFX excede o tamanho máximo de 4 MB.'),
});

export const lineQuerySchema = z.object({
  status: z.enum(['PENDING', 'RECONCILED', 'IGNORED', 'ALL']).default('PENDING'),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export const matchInputSchema = z.object({
  movementId: z.uuid(),
});

export const bulkMatchInputSchema = z.object({
  pairs: z
    .array(z.object({ lineId: z.uuid(), movementId: z.uuid() }))
    .min(1)
    .max(500),
});

export const adjustmentInputSchema = z.object({
  description: z.string().trim().min(3).max(200),
});

export type StatementImportInput = z.infer<typeof statementImportSchema>;
export type LineQuery = z.infer<typeof lineQuerySchema>;
export type MatchInput = z.infer<typeof matchInputSchema>;
export type BulkMatchInput = z.infer<typeof bulkMatchInputSchema>;
export type AdjustmentInput = z.infer<typeof adjustmentInputSchema>;
