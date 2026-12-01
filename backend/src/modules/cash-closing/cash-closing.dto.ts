import Decimal from 'decimal.js';
import { z } from 'zod';

const date = z.iso.date();
const money = z.string().regex(/^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/, 'Informe um valor monetario valido.');
const nonNegativeMoney = money.refine((value) => new Decimal(value).gte(0), 'O valor nao pode ser negativo.');

export const cashPointInputSchema = z.object({
  codigo: z.string().trim().min(1).max(30),
  nome: z.string().trim().min(2).max(120),
  descricao: z.string().trim().max(500).optional(),
  ordemExibicao: z.number().int().min(0).default(0),
  ativo: z.boolean().default(true),
});

export const closingCreateSchema = z.object({
  lojaId: z.uuid(),
  dataReferencia: date,
});

export const cashSessionInputSchema = z.object({
  pontoCaixaId: z.uuid(),
  operadorId: z.uuid().optional(),
  identificadorTurno: z.string().trim().min(1).max(60).default('UNICO'),
  semMovimento: z.boolean().default(false),
  suprimentoInicial: nonNegativeMoney.default('0'),
  fechamentoEmEspecie: nonNegativeMoney.default('0'),
  justificativaDif: z.string().trim().max(500).optional(),
  valorEsperadoPdv: nonNegativeMoney.optional(),
});

export const sangriaInputSchema = z.object({
  valor: nonNegativeMoney.refine((value) => new Decimal(value).gt(0), 'O valor da sangria deve ser maior que zero.'),
  observacao: z.string().trim().max(500).optional(),
  dataHora: z.iso.datetime().optional(),
});

export const cashExpenseInputSchema = z.object({
  valor: nonNegativeMoney.refine((value) => new Decimal(value).gt(0), 'O valor da despesa deve ser maior que zero.'),
  descricao: z.string().trim().min(3).max(200),
  documento: z.string().trim().max(80).optional(),
});

export const declarationInputSchema = z.object({
  meioEntradaId: z.uuid(),
  valorTotal: nonNegativeMoney,
  valorEsperadoPdv: nonNegativeMoney.optional(),
  subLancamentos: z.array(z.object({
    valor: nonNegativeMoney,
    identificadorOrigem: z.string().trim().max(100).optional(),
  })).default([]),
});

export const reopeningInputSchema = z.object({
  justificativa: z.string().trim().min(5).max(500),
});

export const cashSessionCreateSchema = z.object({
  pontoCaixaId: z.uuid(),
  operadorId: z.uuid().optional(),
  identificadorTurno: z.string().trim().min(1).max(60).default('UNICO'),
});

export type CashPointInput = z.infer<typeof cashPointInputSchema>;
export type ClosingCreateInput = z.infer<typeof closingCreateSchema>;
export type CashSessionInput = z.infer<typeof cashSessionInputSchema>;
export type SangriaInput = z.infer<typeof sangriaInputSchema>;
export type DeclarationInput = z.infer<typeof declarationInputSchema>;
export type CashExpenseInput = z.infer<typeof cashExpenseInputSchema>;
export type ReopeningInput = z.infer<typeof reopeningInputSchema>;
export type CashSessionCreateInput = z.infer<typeof cashSessionCreateSchema>;
