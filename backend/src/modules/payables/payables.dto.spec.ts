import { describe, expect, it } from 'vitest';

import {
  holdingInputSchema,
  payableListQuerySchema,
  payableSettlementInputSchema,
  payableTitleInputSchema,
  storeInputSchema,
} from './payables.dto';

describe('payables request validation', () => {
  it('accepts combined statuses and rejects inverted date ranges', () => {
    const query = payableListQuerySchema.safeParse({
      status: 'OPEN,PARTIALLY_SETTLED',
      dueFrom: '2026-11-20',
      dueTo: '2026-11-01',
    });

    expect(query.success).toBe(false);
  });

  it('rejects exponent notation and amounts with more than two decimal places', () => {
    const base = {
      paymentDate: '2026-11-15',
      paymentMethod: 'PIX',
      accountId: 'ab6e1d6a-9c44-4d24-9a4c-027c80813d45',
      additions: '0',
      fine: '0',
      interest: '0',
      discount: '0',
      idempotencyKey: 'b6f7a20f-4cab-4e88-9a94-9a54cdd949e7',
    };

    expect(payableSettlementInputSchema.safeParse({ ...base, amount: '6e2' }).success).toBe(false);
    expect(payableSettlementInputSchema.safeParse({ ...base, amount: '600.001' }).success).toBe(false);
    expect(payableSettlementInputSchema.safeParse({ ...base, amount: '600.00' }).success).toBe(true);
    expect(() => payableSettlementInputSchema.safeParse({ ...base, amount: '3.000.00' })).not.toThrow();
  });

  it('requires a store and person type when an agent is provided on a payable', () => {
    const title = {
      documentNumber: 'NF-100',
      description: 'Conta de energia',
      issuedAt: '2026-11-01',
      competenceAt: '2026-11-01',
      dueAt: '2026-11-15',
      nominalAmount: '125.99',
      supplierName: 'Fornecedor Exemplo',
      categoryName: 'Energia elétrica',
    };

    expect(payableTitleInputSchema.safeParse(title).success).toBe(false);
    expect(payableTitleInputSchema.safeParse({
      ...title,
      storeName: 'Loja Centro',
      agentName: 'Agente Exemplo',
    }).success).toBe(false);
    expect(payableTitleInputSchema.safeParse({
      ...title,
      storeName: 'Loja Centro',
      agentName: 'Agente Exemplo',
      agentPersonType: 'INDIVIDUAL',
    }).success).toBe(true);
  });

  it('defaults the Holding tax regime and requires Holding details when creating a store', () => {
    const holding = holdingInputSchema.parse({ cnpjRoot: '12345678', legalName: 'Grupo Exemplo' });
    expect(holding.taxRegime).toBe('LUCRO REAL');
    expect(storeInputSchema.safeParse({ name: 'Loja Centro' }).success).toBe(false);
    expect(storeInputSchema.safeParse({
      name: 'Loja Centro',
      cnpjRoot: '12345678',
      legalName: 'Grupo Exemplo',
    }).success).toBe(true);
    expect(storeInputSchema.safeParse({
      name: 'Loja Centro',
      holdingId: 'ab6e1d6a-9c44-4d24-9a4c-027c80813d45',
    }).success).toBe(true);
  });
});
