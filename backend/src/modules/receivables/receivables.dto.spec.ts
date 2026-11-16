import { describe, expect, it } from 'vitest';

import {
  receivableListQuerySchema,
  receivableSettlementInputSchema,
  receivableTitleInputSchema,
} from './receivables.dto';

describe('receivables request validation', () => {
  it('accepts multiple statuses and period filters while applying safe pagination defaults', () => {
    const result = receivableListQuerySchema.safeParse({
      status: 'OPEN,PARTIALLY_SETTLED,SETTLED',
      issuedFrom: '2026-01-01',
      issuedTo: '2026-01-31',
      paymentFrom: '2026-02-01',
      paymentTo: '2026-02-28',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toEqual(['OPEN', 'PARTIALLY_SETTLED', 'SETTLED']);
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(20);
    }
  });

  it('rejects reversed date ranges and money with more than two decimal places', () => {
    expect(receivableListQuerySchema.safeParse({
      dueFrom: '2026-03-10',
      dueTo: '2026-03-01',
    }).success).toBe(false);
    expect(receivableTitleInputSchema.safeParse({
      documentNumber: 'NF-100',
      description: 'Venda faturada',
      issuedAt: '2026-03-01',
      competenceAt: '2026-03-01',
      dueAt: '2026-03-15',
      nominalAmount: '125.999',
      customerCode: 'CLI-1',
      customerName: 'Cliente Exemplo',
      customerPersonType: 'LEGAL_ENTITY',
      storeName: 'Loja Centro',
      categoryName: 'Vendas',
    }).success).toBe(false);
  });

  it('returns a validation failure for Brazilian thousands separators instead of throwing a Decimal error', () => {
    const result = receivableTitleInputSchema.safeParse({
      documentNumber: 'NF-100',
      description: 'Venda faturada',
      issuedAt: '2026-03-01',
      competenceAt: '2026-03-01',
      dueAt: '2026-03-15',
      nominalAmount: '3.000.00',
      customerCode: 'CLI-1',
      customerName: 'Cliente Exemplo',
      customerPersonType: 'LEGAL_ENTITY',
      storeName: 'Loja Centro',
      categoryName: 'Vendas',
    });

    expect(result.success).toBe(false);
  });

  it('requires a customer person type and a store for new receivable titles', () => {
    const title = {
      documentNumber: 'NF-100',
      description: 'Venda faturada',
      issuedAt: '2026-03-01',
      competenceAt: '2026-03-01',
      dueAt: '2026-03-15',
      nominalAmount: '125.99',
      customerCode: 'CLI-1',
      customerName: 'Cliente Exemplo',
      categoryName: 'Venda de mercadoria',
      storeName: 'Loja Centro',
    };

    expect(receivableTitleInputSchema.safeParse(title).success).toBe(false);
    expect(receivableTitleInputSchema.safeParse({
      ...title,
      customerPersonType: 'LEGAL_ENTITY',
    }).success).toBe(true);
    expect(receivableTitleInputSchema.safeParse({
      ...title,
      customerPersonType: 'LEGAL_ENTITY',
      storeName: undefined,
    }).success).toBe(false);
  });

  it('requires an idempotency key and valid company account identifier for a receipt', () => {
    const result = receivableSettlementInputSchema.safeParse({
      paymentDate: '2026-03-15',
      paymentMethod: 'PIX',
      accountId: 'not-a-uuid',
      amount: '10.00',
      idempotencyKey: 'not-a-uuid',
    });

    expect(result.success).toBe(false);
  });
});
