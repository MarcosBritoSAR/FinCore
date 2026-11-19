import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '../../common/auth-context';
import { PrismaService } from '../../prisma/prisma.service';
import { payableListQuerySchema, payableTitleInputSchema, storeInputSchema } from './payables.dto';
import { PayablesService } from './payables.service';

const companyId = 'c6cf8c9a-22a3-4f94-b3df-7efdb39808d1';
const foreignTitleId = 'c3e45ad1-5600-4b8c-89e7-5eae1e5898bc';
const auth: AuthContext = {
  userId: 'ad02c88e-2642-4c8d-b64b-a36f1097edb8',
  email: 'finance@example.com',
  name: 'Finance User',
  sessionId: 'a1f10518-96c8-43df-a803-c6082a0a34db',
  companyId,
  companyName: 'Empresa de Teste',
  permissions: ['payables:read'],
  csrfToken: 'csrf-token',
};

describe('PayablesService tenant isolation', () => {
  const database = {
    payableTitle: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => null),
      count: vi.fn(async () => 0),
    },
  };
  let service: PayablesService;

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('scopes list queries and counts to the authenticated company', async () => {
    const module = await Test.createTestingModule({
      providers: [PayablesService, { provide: PrismaService, useValue: database }],
    }).compile();
    service = module.get(PayablesService);

    await service.list(auth, payableListQuerySchema.parse({}));

    expect(database.payableTitle.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId } }),
    );
    expect(database.payableTitle.count).toHaveBeenCalledWith({ where: { companyId } });
    await module.close();
  });

  it('does not return a title identified by an ID from another company', async () => {
    const module = await Test.createTestingModule({
      providers: [PayablesService, { provide: PrismaService, useValue: database }],
    }).compile();
    service = module.get(PayablesService);

    await expect(service.getById(auth, foreignTitleId)).rejects.toBeInstanceOf(NotFoundException);
    expect(database.payableTitle.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: foreignTitleId, companyId },
      }),
    );
    await module.close();
  });
});

describe('PayablesService financial structure', () => {
  it('creates a Holding and its Store in one audited transaction', async () => {
    const holding = {
      id: '39a543eb-3213-43ae-b1bb-e71ae6fd5afe',
      cnpjRoot: '12345678',
      legalName: 'Grupo Exemplo',
      taxRegime: 'LUCRO REAL',
    };
    const store = {
      id: '04af12cb-ce2c-4c95-8c76-875b12fa1316',
      name: 'Loja Centro',
      holdingId: holding.id,
    };
    const transaction = {
      holding: {
        create: vi.fn(async () => holding),
        findFirst: vi.fn(async () => ({ id: holding.id })),
      },
      store: { create: vi.fn(async () => store) },
      auditLog: { create: vi.fn(async () => ({})) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const module = await Test.createTestingModule({
      providers: [PayablesService, { provide: PrismaService, useValue: database }],
    }).compile();
    const service = module.get(PayablesService);

    await expect(service.createStore(auth, storeInputSchema.parse({
      name: store.name,
      cnpjRoot: holding.cnpjRoot,
      legalName: holding.legalName,
    }))).resolves.toEqual(store);

    expect(database.$transaction).toHaveBeenCalledOnce();
    expect(transaction.holding.create).toHaveBeenCalledWith({
      data: {
        companyId,
        cnpjRoot: holding.cnpjRoot,
        legalName: holding.legalName,
      },
    });
    expect(transaction.store.create).toHaveBeenCalledWith({
      data: { companyId, holdingId: holding.id, name: store.name },
    });
    expect(transaction.auditLog.create).toHaveBeenCalledTimes(2);
    await module.close();
  });

  it('creates an expense category as an audited company catalog entry', async () => {
    const category = { id: '39a543eb-3213-43ae-b1bb-e71ae6fd5afe', name: 'Energia elétrica' };
    const transaction = {
      financialCategory: { create: vi.fn(async () => category) },
      auditLog: { create: vi.fn(async () => ({})) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const module = await Test.createTestingModule({
      providers: [PayablesService, { provide: PrismaService, useValue: database }],
    }).compile();
    const service = module.get(PayablesService);

    await expect(service.createCategory(auth, { name: category.name })).resolves.toEqual(category);
    expect(transaction.financialCategory.create).toHaveBeenCalledWith({
      data: { companyId, name: category.name, nature: 'DEVEDORA' },
      select: { id: true, name: true },
    });
    expect(transaction.auditLog.create).toHaveBeenCalledOnce();
    await module.close();
  });

  it('rejects a payable category that was not previously registered', async () => {
    const transaction = {
      supplier: { findFirst: vi.fn(async () => ({ id: 'supplier-id' })) },
      financialCategory: { findFirst: vi.fn(async () => null) },
    };
    const database = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const module = await Test.createTestingModule({
      providers: [PayablesService, { provide: PrismaService, useValue: database }],
    }).compile();
    const service = module.get(PayablesService);

    await expect(service.create(auth, payableTitleInputSchema.parse({
      documentNumber: 'NF-001',
      description: 'Conta de energia',
      issuedAt: '2026-11-16',
      competenceAt: '2026-11-16',
      dueAt: '2026-11-30',
      nominalAmount: '100.00',
      supplierName: 'Fornecedor cadastrado',
      storeName: 'Loja Centro',
      categoryName: 'Categoria avulsa',
    }))).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction.financialCategory.findFirst).toHaveBeenCalledWith({
      where: { companyId, name: 'Categoria avulsa', nature: 'DEVEDORA', active: true },
      select: { id: true },
    });
    await module.close();
  });
});
