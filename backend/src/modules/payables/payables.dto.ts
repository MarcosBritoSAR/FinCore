import Decimal from 'decimal.js';
import { z } from 'zod';

const moneyPattern = /^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;
const money = z.string().regex(moneyPattern, 'Informe um valor com até duas casas decimais.');
const positiveMoney = money.refine(
  (value) => !moneyPattern.test(value) || new Decimal(value).gt(0),
  'O valor deve ser maior que zero.',
);
const nonNegativeMoney = money.refine(
  (value) => !moneyPattern.test(value) || new Decimal(value).gte(0),
  'O valor não pode ser negativo.',
);
const date = z.iso.date();
const optionalName = z
  .string()
  .trim()
  .max(120)
  .transform((value) => value || undefined)
  .optional();
const uuidList = z.preprocess(
  (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
  z.array(z.uuid()).max(100).optional(),
);

export const payableStatuses = [
  'OPEN',
  'PARTIALLY_SETTLED',
  'SETTLED',
  'RENEGOTIATED',
  'CANCELED',
  'EXCLUDED',
  'NEGOTIATION_CANCELED',
] as const;

const dateRangeFields = {
  issuedFrom: date.optional(),
  issuedTo: date.optional(),
  competenceFrom: date.optional(),
  competenceTo: date.optional(),
  dueFrom: date.optional(),
  dueTo: date.optional(),
  settlementFrom: date.optional(),
  settlementTo: date.optional(),
};

const payableListBaseSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(z.enum(payableStatuses)).max(payableStatuses.length).optional(),
  ),
  type: z.enum(['EFFECTIVE', 'FORECAST']).optional(),
  sort: z.enum(['DUE_DATE', 'ISSUE_DATE', 'SETTLEMENT_DATE', 'DOCUMENT_NUMBER', 'AMOUNT', 'STORE', 'SUPPLIER']).default('DUE_DATE'),
  order: z.enum(['asc', 'desc']).default('asc'),
  minAmount: money.optional(),
  maxAmount: money.optional(),
  nfAccessKey: z.string().regex(/^\d{44}$/).optional(),
  supplier: z.string().trim().max(120).optional(),
  store: z.string().trim().max(120).optional(),
  supplierIds: uuidList,
  storeIds: uuidList,
  documentSpecies: z.string().trim().max(120).optional(),
  origin: z.string().trim().max(120).optional(),
  ...dateRangeFields,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const payableListQuerySchema = payableListBaseSchema
  .refine((value) => !value.minAmount || !value.maxAmount || new Decimal(value.minAmount).lte(value.maxAmount), {
    path: ['maxAmount'],
    message: 'O valor máximo precisa ser maior ou igual ao mínimo.',
  })
  .refine((value) => !value.issuedFrom || !value.issuedTo || value.issuedFrom <= value.issuedTo, {
    path: ['issuedTo'],
    message: 'A data final da emissão deve ser igual ou posterior à inicial.',
  })
  .refine((value) => !value.competenceFrom || !value.competenceTo || value.competenceFrom <= value.competenceTo, {
    path: ['competenceTo'],
    message: 'A data final da competência deve ser igual ou posterior à inicial.',
  })
  .refine((value) => !value.dueFrom || !value.dueTo || value.dueFrom <= value.dueTo, {
    path: ['dueTo'],
    message: 'A data final do vencimento deve ser igual ou posterior à inicial.',
  })
  .refine((value) => !value.settlementFrom || !value.settlementTo || value.settlementFrom <= value.settlementTo, {
    path: ['settlementTo'],
    message: 'A data final da liquidação deve ser igual ou posterior à inicial.',
  });

export const payableTitleInputSchema = z.object({
  documentNumber: z.string().trim().min(1).max(100),
  description: z.string().trim().min(2).max(240),
  type: z.enum(['EFFECTIVE', 'FORECAST']).default('EFFECTIVE'),
  issuedAt: date,
  competenceAt: date,
  dueAt: date,
  nominalAmount: positiveMoney,
  nfAccessKey: z.string().regex(/^\d{44}$/).optional(),
  supplierName: z.string().trim().min(2).max(120),
  storeName: z.string().trim().min(1).max(120),
  agentName: optionalName,
  agentPersonType: z.enum(['INDIVIDUAL', 'LEGAL_ENTITY']).optional(),
  categoryName: z.string().trim().min(2).max(120),
  documentSpeciesName: optionalName,
  originName: optionalName,
}).refine((value) => !value.agentName || Boolean(value.agentPersonType), {
  path: ['agentPersonType'],
  message: 'Informe se o agente é pessoa física ou jurídica.',
});

export const payableCatalogInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

export const holdingInputSchema = z.object({
  cnpjRoot: z.string().regex(/^\d{8}$/, 'Informe os 8 dígitos da raiz do CNPJ.'),
  legalName: z.string().trim().min(2).max(160),
  taxRegime: z.string().trim().min(2).max(40).default('LUCRO REAL'),
});

export const storeInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  holdingId: z.uuid().optional(),
  cnpjRoot: z.string().regex(/^\d{8}$/, 'Informe os 8 dígitos da raiz do CNPJ.').optional(),
  legalName: z.string().trim().min(2).max(160).optional(),
}).refine((value) => value.holdingId
  ? !value.cnpjRoot && !value.legalName
  : Boolean(value.cnpjRoot && value.legalName), {
  path: ['holdingId'],
  message: 'Selecione uma Holding ou informe os dados para cadastrá-la.',
});

export const financialAccountInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  openingBalance: money,
  openingDate: date,
});

export const payableSettlementInputSchema = z.object({
  paymentDate: date,
  paymentMethod: z.string().trim().min(2).max(60),
  accountId: z.uuid(),
  amount: positiveMoney,
  additions: nonNegativeMoney.default('0'),
  fine: nonNegativeMoney.default('0'),
  interest: nonNegativeMoney.default('0'),
  discount: nonNegativeMoney.default('0'),
  idempotencyKey: z.uuid(),
});

export const payableCancelInputSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const payableRenegotiationInputSchema = z.object({
  dueAt: date,
  additions: nonNegativeMoney.default('0'),
  discount: nonNegativeMoney.default('0'),
  reason: z.string().trim().min(5).max(500),
});

export const payableReversalInputSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  idempotencyKey: z.uuid(),
});

export type PayableListQuery = z.infer<typeof payableListQuerySchema>;
export type PayableTitleInput = z.infer<typeof payableTitleInputSchema>;
export type PayableCatalogInput = z.infer<typeof payableCatalogInputSchema>;
export type HoldingInput = z.infer<typeof holdingInputSchema>;
export type StoreInput = z.infer<typeof storeInputSchema>;
export type FinancialAccountInput = z.infer<typeof financialAccountInputSchema>;
export type PayableSettlementInput = z.infer<typeof payableSettlementInputSchema>;
export type PayableCancelInput = z.infer<typeof payableCancelInputSchema>;
export type PayableRenegotiationInput = z.infer<typeof payableRenegotiationInputSchema>;
export type PayableReversalInput = z.infer<typeof payableReversalInputSchema>;
