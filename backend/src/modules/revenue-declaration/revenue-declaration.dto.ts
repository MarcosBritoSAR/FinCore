import Decimal from 'decimal.js';
import { z } from 'zod';

const date = z.iso.date();
const money = z.string().regex(/^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/, 'Informe um valor monetario valido.');
const nonNegativeMoney = money.refine((value) => new Decimal(value).gte(0), 'O valor nao pode ser negativo.');

export const revenueMethodInputSchema = z.object({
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
  controlaSangriaGaveta: z.boolean().default(false),
  compoeTotalCaixa: z.boolean().default(true),
  permiteMultiplosLotes: z.boolean().default(true),
  obrigatorioNoFechamento: z.boolean().default(false),
  ordemExibicao: z.number().int().min(0).default(0),
  ativo: z.boolean().default(true),
  lojaId: z.uuid().optional(),
  contaFinanceiraDestinoId: z.uuid().optional(),
});

export const standaloneRevenueInputSchema = z.object({
  fechamentoDiarioId: z.uuid(),
  meioEntradaId: z.uuid(),
  valor: nonNegativeMoney.refine((value) => new Decimal(value).gt(0), 'O valor deve ser maior que zero.'),
  descricao: z.string().trim().max(500).optional(),
});

export const treasuryDestinationInputSchema = z.object({
  fechamentoDiarioId: z.uuid(),
  contaDestino: z.string().trim().min(2).max(120),
  valor: nonNegativeMoney.refine((value) => new Decimal(value).gt(0), 'O valor deve ser maior que zero.'),
  observacaoDeposito: z.string().trim().max(500).optional(),
  dataTransferencia: date,
});

export type RevenueMethodInput = z.infer<typeof revenueMethodInputSchema>;
export type StandaloneRevenueInput = z.infer<typeof standaloneRevenueInputSchema>;
export type TreasuryDestinationInput = z.infer<typeof treasuryDestinationInputSchema>;
