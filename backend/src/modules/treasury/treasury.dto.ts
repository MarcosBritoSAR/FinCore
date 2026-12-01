import { z } from 'zod';

import { idempotencyKeySchema, positiveMoneySchema } from '../../common/finance';

export const transferInputSchema = z
  .object({
    fromAccountId: z.uuid(),
    toAccountId: z.uuid(),
    amount: positiveMoneySchema,
    transferDate: z.iso.date(),
    description: z.string().trim().min(3).max(200),
    idempotencyKey: idempotencyKeySchema,
  })
  .refine((value) => value.fromAccountId !== value.toAccountId, {
    message: 'As contas de origem e destino devem ser diferentes.',
    path: ['toAccountId'],
  });

export const transferReversalInputSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const statementQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((value) => value.from <= value.to, { message: 'Período inválido.', path: ['to'] });

export const transferListQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  accountId: z.uuid().optional(),
});

export type TransferInput = z.infer<typeof transferInputSchema>;
export type TransferReversalInput = z.infer<typeof transferReversalInputSchema>;
export type StatementQuery = z.infer<typeof statementQuerySchema>;
export type TransferListQuery = z.infer<typeof transferListQuerySchema>;
