import { z } from 'zod';

export const holdingInputSchema = z.object({
  cnpjRoot: z.string().regex(/^\d{8}$/),
  legalName: z.string().trim().min(2).max(160),
  taxRegime: z.string().trim().min(2).max(40).default('LUCRO REAL'),
});

export const registrationStoreInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  holdingId: z.uuid(),
});

export const namedInputSchema = z.object({
  name: z.string().trim().min(2).max(160),
});

export const customerInputSchema = z.object({
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(2).max(160),
  personType: z.enum(['INDIVIDUAL', 'LEGAL_ENTITY']).optional(),
  taxDocument: z.string().trim().max(14).optional(),
  holdingName: z.string().trim().max(160).optional(),
});

export const agentInputSchema = z.object({
  name: z.string().trim().min(2).max(160),
  personType: z.enum(['INDIVIDUAL', 'LEGAL_ENTITY']).optional(),
  taxDocument: z.string().trim().max(14).optional(),
});

export const accountInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  openingDate: z.iso.date(),
  openingBalance: z.string().regex(/^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/),
});

export const cashPointInputSchema = z.object({
  lojaId: z.uuid(),
  codigo: z.string().trim().min(1).max(30),
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional(),
});

export const paymentMethodInputSchema = z.object({
  lojaId: z.uuid().optional(),
  nome: z.string().trim().min(2).max(120),
  natureza: z.enum([
    'ESPECIE_FISICA',
    'TRANSFERENCIA_INSTANT',
    'CARTAO_DEBITO',
    'CARTAO_CREDITO',
    'VOUCHER_BENEFICIO',
    'CARTEIRA_PRAZO',
    'CUSTOMIZADO',
  ]),
  contaFinanceiraDestinoId: z.uuid().optional(),
  controlaSangriaGaveta: z.boolean().default(false),
  compoeTotalCaixa: z.boolean().default(true),
  permiteMultiplosLotes: z.boolean().default(true),
  obrigatorioNoFechamento: z.boolean().default(false),
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  nature: z.enum(['CREDORA', 'DEVEDORA']),
});

export const statusInputSchema = z.object({
  active: z.boolean(),
});
