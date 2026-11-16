import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '../../common/auth-context';
import { PrismaService } from '../../prisma/prisma.service';
import { receivableListQuerySchema } from './receivables.dto';
import { ReceivablesService } from './receivables.service';

const companyId = 'c6cf8c9a-22a3-4f94-b3df-7efdb39808d1';
const titleId = '4a81f6ed-2d50-4bd0-8d81-08018c02dc39';
const accountId = 'a1f10518-96c8-43df-a803-c6082a0a34db';
const userId = 'ad02c88e-2642-4c8d-b64b-a36f1097edb8';
const auth: AuthContext = {
  userId,
  email: 'finance@example.com',
  name: 'Finance User',
  sessionId: '4bf6c75d-9a65-45f1-8a5e-5080ef107ceb',
  companyId,
  companyName: 'Empresa de Teste',
  permissions: ['receivables:read', 'receivables:manage'],
  csrfToken: 'csrf-token',
};

function detail() {
  return {
    id: titleId,
    companyId,
    documentNumber: 'NF-100',
    description: 'Venda faturada',
    type: 'EFFECTIVE',
    status: 'PARTIALLY_SETTLED',
    issuedAt: new Date('2026-03-01T00:00:00.000Z'),
    competenceAt: new Date('2026-03-01T00:00:00.000Z'),
    dueAt: new Date('2026-03-15T00:00:00.000Z'),
    nominalAmount: new Prisma.Decimal('1000.00'),
    lastSettlementAt: new Date('2026-03-10T00:00:00.000Z'),
    customer: {
      id: 'customer-1',
      code: 'CLI-1',
      name: 'Cliente Exemplo',
      personType: 'LEGAL_ENTITY',
      taxDocument: null,
      holdingName: 'Grupo Exemplo',
    },
    store: { id: 'store-1', name: 'Loja Centro' },
    storeId: 'store-1',
    agent: null,
    agentId: null,
    category: { id: 'category-1', name: 'Venda de mercadoria', nature: 'CREDORA' },
    categoryId: 'category-1',
    documentSpecies: null,
    documentSpeciesId: null,
    createdBy: { id: userId, name: 'Finance User', email: 'finance@example.com' },
    settlements: [],
  };
}

describe('ReceivablesService', () => {
  afterEach(() => vi.resetAllMocks());

  it('keeps tenant scope and applies customer and holding filters together', async () => {
    const database = {
      receivableTitle: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    await module.get(ReceivablesService).list(
      auth,
      receivableListQuerySchema.parse({ customer: 'Cliente', holding: 'Grupo' }),
    );

    const query = database.receivableTitle.findMany.mock.calls[0]?.[0];
    expect(query).toBeDefined();
    if (!query) throw new Error('Expected receivables query.');
    expect(query.where.companyId).toBe(companyId);
    expect(query.where.AND).toHaveLength(2);
    expect(query.where.AND).toEqual(expect.arrayContaining([
      expect.objectContaining({ customer: expect.any(Object) }),
    ]));
    expect(database.receivableTitle.count.mock.calls[0]?.[0].where.companyId).toBe(companyId);
    await module.close();
  });

  it('records partial receipts and credits the same amount to the company account atomically', async () => {
    const transaction = {
      receivableSettlement: {
        findUnique: vi.fn().mockResolvedValue(null),
        aggregate: vi.fn().mockResolvedValue({
          _sum: { amount: new Prisma.Decimal('200.00') },
          _count: { _all: 1 },
        }),
        create: vi.fn().mockResolvedValue({ id: 'settlement-1' }),
      },
      receivableTitle: {
        findFirst: vi.fn().mockResolvedValue({ id: titleId, nominalAmount: new Prisma.Decimal('1000.00') }),
        update: vi.fn().mockResolvedValue({}),
      },
      financialAccount: { findFirst: vi.fn().mockResolvedValue({ id: accountId }) },
      accountMovement: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<string>) => callback(transaction)),
      receivableTitle: { findFirst: vi.fn().mockResolvedValue(detail()) },
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    await module.get(ReceivablesService).receive(auth, titleId, {
      paymentDate: '2026-03-15',
      paymentMethod: 'PIX',
      accountId,
      amount: '300.00',
      idempotencyKey: '7adf4f4e-79e9-4a2b-8bea-bdf6d4bb45b4',
    });

    expect(database.$transaction).toHaveBeenCalledOnce();
    const receiptData = transaction.receivableSettlement.create.mock.calls[0]?.[0].data;
    expect(receiptData).toMatchObject({ companyId, titleId, accountId });
    expect(receiptData?.amount.toString()).toBe('300');
    expect(receiptData?.remainingAfter.toString()).toBe('500');
    const movementData = transaction.accountMovement.create.mock.calls[0]?.[0].data;
    expect(movementData).toMatchObject({
      companyId,
      accountId,
      type: 'RECEIVABLE_SETTLEMENT',
      sourceId: 'settlement-1',
    });
    expect(movementData?.amount.toString()).toBe('300');
    expect(transaction.receivableTitle.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'PARTIALLY_SETTLED',
      lastSettlementAt: new Date('2026-03-15T00:00:00.000Z'),
    });
    await module.close();
  });

  it('does not create another movement when a matching idempotency key is replayed', async () => {
    const transaction = {
      receivableSettlement: {
        findUnique: vi.fn().mockResolvedValue({
          titleId,
          accountId,
          paymentDate: new Date('2026-03-15T00:00:00.000Z'),
          paymentMethod: 'PIX',
          amount: new Prisma.Decimal('300.00'),
        }),
      },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<string>) => callback(transaction)),
      receivableTitle: { findFirst: vi.fn().mockResolvedValue(detail()) },
      accountMovement: { create: vi.fn() },
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    await module.get(ReceivablesService).receive(auth, titleId, {
      paymentDate: '2026-03-15',
      paymentMethod: 'PIX',
      accountId,
      amount: '300.00',
      idempotencyKey: '7adf4f4e-79e9-4a2b-8bea-bdf6d4bb45b4',
    });

    expect(database.accountMovement.create).not.toHaveBeenCalled();
    await module.close();
  });

  it('cancels an open title without deleting it and records the reason', async () => {
    const transaction = {
      receivableTitle: {
        findFirst: vi.fn().mockResolvedValue({ id: titleId, status: 'OPEN' }),
        update: vi.fn().mockResolvedValue({ id: titleId, status: 'CANCELED' }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    await expect(module.get(ReceivablesService).cancel(auth, titleId, { reason: 'Documento emitido incorretamente' }))
      .resolves.toEqual({ id: titleId, status: 'CANCELED' });
    expect(transaction.receivableTitle.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'CANCELED',
      activeDocumentKey: null,
      updatedById: userId,
    });
    expect(transaction.auditLog.create.mock.calls[0]?.[0].data.metadata).toMatchObject({
      reason: 'Documento emitido incorretamente',
    });
    await module.close();
  });

  it('renegotiates by preserving the original and creating a linked replacement title', async () => {
    const original = {
      ...detail(),
      status: 'OPEN',
      documentNumber: 'NF-100',
      activeDocumentKey: 'NF-100',
      customerId: 'customer-1',
      storeId: 'store-1',
      agentId: null,
      categoryId: 'category-1',
      documentSpeciesId: null,
      costCenterName: null,
      documentOriginName: 'Manual',
      ourNumber: null,
      notes: null,
      replacesTitleId: null,
    };
    const transaction = {
      receivableTitle: {
        findFirst: vi.fn().mockResolvedValue(original),
        update: vi.fn().mockResolvedValue({}),
        create: vi.fn().mockResolvedValue({
          id: 'replacement-1',
          replacesTitleId: titleId,
          documentNumber: 'NF-100',
          status: 'OPEN',
          nominalAmount: new Prisma.Decimal('1050.00'),
        }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    const replacement = await module.get(ReceivablesService).renegotiate(auth, titleId, {
      dueAt: '2026-04-15',
      nominalAmount: '1050.00',
      reason: 'Novo prazo acordado com o cliente',
    });

    expect(transaction.receivableTitle.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'RENEGOTIATED',
      activeDocumentKey: null,
    });
    expect(transaction.receivableTitle.create.mock.calls[0]?.[0].data).toMatchObject({
      companyId,
      replacesTitleId: titleId,
      customerId: 'customer-1',
      dueAt: new Date('2026-04-15T00:00:00.000Z'),
    });
    expect(replacement).toMatchObject({
      id: 'replacement-1',
      status: 'OPEN',
      outstandingBalance: '1050.00',
    });
    await module.close();
  });

  it('reverses a receipt using a negative compensating movement and reopens its balance', async () => {
    const transaction = {
      receivableReversal: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'reversal-1' }),
      },
      receivableSettlement: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'settlement-1',
          titleId,
          accountId,
          amount: new Prisma.Decimal('300.00'),
          reversal: null,
        }),
        aggregate: vi.fn().mockResolvedValue({ _sum: { amount: null }, _count: { _all: 0 } }),
      },
      accountMovement: { create: vi.fn().mockResolvedValue({}) },
      receivableTitle: {
        findFirstOrThrow: vi.fn().mockResolvedValue({ id: titleId, nominalAmount: new Prisma.Decimal('1000.00') }),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({}),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<string>) => callback(transaction)),
      receivableTitle: { findFirst: vi.fn().mockResolvedValue(detail()) },
    };
    const module = await Test.createTestingModule({
      providers: [ReceivablesService, { provide: PrismaService, useValue: database }],
    }).compile();

    await module.get(ReceivablesService).reverseSettlement(auth, 'settlement-1', {
      reason: 'Crédito lançado em duplicidade',
      idempotencyKey: '9a28f713-4da0-48b6-a775-efab11abf2f1',
    });

    const movement = transaction.accountMovement.create.mock.calls[0]?.[0].data;
    expect(movement).toMatchObject({
      companyId,
      accountId,
      type: 'RECEIVABLE_REVERSAL',
      sourceId: 'reversal-1',
    });
    expect(movement?.amount.toString()).toBe('-300');
    expect(transaction.receivableTitle.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'OPEN',
      lastSettlementAt: null,
    });
    await module.close();
  });
});
