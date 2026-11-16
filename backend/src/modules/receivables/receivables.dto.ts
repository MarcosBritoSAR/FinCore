import Decimal from 'decimal.js';
import { z } from 'zod';

const moneyPattern = /^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;
const positiveMoney = z.string()
  .regex(moneyPattern, 'Informe um valor com até duas casas decimais.')
  .refine((value) => !moneyPattern.test(value) || new Decimal(value).gt(0), 'O valor deve ser maior que zero.');
const date = z.iso.date();
const optionalText = (max = 120) => z.string().trim().max(max)
  .transform((value) => value || undefined)
  .optional();

export const receivableStatuses = [
  'OPEN',
  'PARTIALLY_SETTLED',
  'SETTLED',
  'RENEGOTIATED',
  'CANCELED',
] as const;

const statusList = z.preprocess(
  (value) => typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  z.array(z.enum(receivableStatuses)).max(receivableStatuses.length).optional(),
);

const listBase = z.object({
  q: z.string().trim().max(120).optional(),
  store: z.string().trim().max(120).optional(),
  agent: z.string().trim().max(120).optional(),
  customer: z.string().trim().max(120).optional(),
  documentSpecies: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  costCenter: z.string().trim().max(120).optional(),
  holding: z.string().trim().max(120).optional(),
  origin: z.string().trim().max(120).optional(),
  issuedFrom: date.optional(),
  issuedTo: date.optional(),
  dueFrom: date.optional(),
  dueTo: date.optional(),
  paymentFrom: date.optional(),
  paymentTo: date.optional(),
  status: statusList,
  type: z.enum(['EFFECTIVE', 'FORECAST']).optional(),
  sort: z.enum(['ISSUE_DATE', 'CLIENT_CODE', 'DUE_DATE', 'CLIENT_NAME', 'PAYMENT_DATE', 'AMOUNT']).default('DUE_DATE'),
  order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const receivableListQuerySchema = listBase
  .refine((value) => !value.issuedFrom || !value.issuedTo || value.issuedFrom <= value.issuedTo, {
    path: ['issuedTo'], message: 'A data final da emissão deve ser igual ou posterior à inicial.',
  })
  .refine((value) => !value.dueFrom || !value.dueTo || value.dueFrom <= value.dueTo, {
    path: ['dueTo'], message: 'A data final do vencimento deve ser igual ou posterior à inicial.',
  })
  .refine((value) => !value.paymentFrom || !value.paymentTo || value.paymentFrom <= value.paymentTo, {
    path: ['paymentTo'], message: 'A data final do pagamento deve ser igual ou posterior à inicial.',
  });

export const receivableTitleInputSchema = z.object({
  documentNumber: z.string().trim().min(1).max(100),
  description: z.string().trim().min(2).max(240),
  type: z.enum(['EFFECTIVE', 'FORECAST']).default('EFFECTIVE'),
  issuedAt: date,
  competenceAt: date,
  dueAt: date,
  nominalAmount: positiveMoney,
  customerCode: z.string().trim().min(1).max(40),
  customerName: z.string().trim().min(2).max(160),
  customerPersonType: z.enum(['INDIVIDUAL', 'LEGAL_ENTITY']),
  customerTaxDocument: optionalText(14),
  holdingName: optionalText(),
  storeName: z.string().trim().min(1).max(120),
  agentName: optionalText(),
  agentPersonType: z.enum(['INDIVIDUAL', 'LEGAL_ENTITY']).optional(),
  categoryName: z.string().trim().min(2).max(120),
  costCenterName: optionalText(),
  documentSpeciesName: optionalText(),
  documentOriginName: optionalText(),
  ourNumber: optionalText(100),
  notes: optionalText(2000),
}).refine((value) => !value.agentName || Boolean(value.agentPersonType), {
  path: ['agentPersonType'],
  message: 'Informe se o agente é pessoa física ou jurídica.',
});

export const receivableSettlementInputSchema = z.object({
  paymentDate: date,
  paymentMethod: z.string().trim().min(2).max(60),
  accountId: z.uuid(),
  amount: positiveMoney,
  idempotencyKey: z.uuid(),
});

export const receivableCancelInputSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const receivableRenegotiationInputSchema = z.object({
  dueAt: date,
  nominalAmount: positiveMoney,
  reason: z.string().trim().min(5).max(500),
});

export const receivableReversalInputSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  idempotencyKey: z.uuid(),
});

export type ReceivableListQuery = z.infer<typeof receivableListQuerySchema>;
export type ReceivableTitleInput = z.infer<typeof receivableTitleInputSchema>;
export type ReceivableSettlementInput = z.infer<typeof receivableSettlementInputSchema>;
export type ReceivableCancelInput = z.infer<typeof receivableCancelInputSchema>;
export type ReceivableRenegotiationInput = z.infer<typeof receivableRenegotiationInputSchema>;
export type ReceivableReversalInput = z.infer<typeof receivableReversalInputSchema>;
