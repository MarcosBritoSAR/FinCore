import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '../../common/auth-context';
import { todayIso } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';
import { OverviewService } from './overview.service';

const companyId = 'c6cf8c9a-22a3-4f94-b3df-7efdb39808d1';
const accountId = 'a1f10518-96c8-43df-a803-c6082a0a34db';
const auth: AuthContext = {
  userId: 'ad02c88e-2642-4c8d-b64b-a36f1097edb8',
  email: 'finance@example.com',
  name: 'Finance User',
  sessionId: '4bf6c75d-9a65-45f1-8a5e-5080ef107ceb',
  companyId,
  companyName: 'Empresa de Teste',
  permissions: ['payables:read'],
  csrfToken: 'csrf-token',
};

describe('OverviewService', () => {
  const database = {
    financialAccount: {
      findMany: vi.fn(),
    },
    accountMovement: {
      aggregate: vi.fn(),
      findMany: vi.fn(),
    },
    payableTitle: {
      findMany: vi.fn(),
    },
    receivableTitle: {
      findMany: vi.fn(),
    },
  };

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('derives balances, realized expenses and upcoming titles from the authenticated company data', async () => {
    // Business date (America/Sao_Paulo by default), same as the service.
    const today = new Date(`${todayIso()}T00:00:00.000Z`);
    database.financialAccount.findMany.mockResolvedValue([{ id: accountId }]);
    database.accountMovement.aggregate
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('1000.00') } })
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('-600.00') } })
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('300.00') } });
    database.accountMovement.findMany.mockResolvedValue([
      { movementDate: today, amount: new Prisma.Decimal('-600.00') },
      { movementDate: today, amount: new Prisma.Decimal('300.00') },
    ]);
    database.payableTitle.findMany.mockResolvedValue([
      {
        id: 'ad02c88e-2642-4c8d-b64b-a36f1097edb8',
        documentNumber: 'NF-123',
        description: 'Compra de estoque',
        dueAt: today,
        nominalAmount: new Prisma.Decimal('1000.00'),
        supplier: { name: 'Fornecedor Exemplo' },
        settlements: [{
          amount: new Prisma.Decimal('600.00'),
          additions: new Prisma.Decimal('50.00'),
          fine: new Prisma.Decimal('10.00'),
          interest: new Prisma.Decimal('5.00'),
          discount: new Prisma.Decimal('20.00'),
        }],
      },
    ]);
    database.receivableTitle.findMany.mockResolvedValue([
      {
        id: 'b6f9d1db-2a6a-4a2d-b1ab-fcfb0884b71d',
        documentNumber: 'NF-REC-1',
        description: 'Venda realizada',
        dueAt: today,
        nominalAmount: new Prisma.Decimal('700.00'),
        customer: { name: 'Cliente Exemplo' },
        settlements: [{ amount: new Prisma.Decimal('300.00') }],
      },
    ]);

    const module = await Test.createTestingModule({
      providers: [OverviewService, { provide: PrismaService, useValue: database }],
    }).compile();

    const result = await module.get(OverviewService).getOverview(auth);

    expect(result.accounts).toEqual({ balance: '700.00', activeCount: 1 });
    expect(result.month.realizedOutflow).toBe('600.00');
    expect(result.month.income).toBe('300.00');
    expect(result.month.result).toBe('-300.00');
    expect(result.month.receivablesDue).toBe('400.00');
    expect(result.nextDue).toMatchObject([
      {
        documentNumber: 'NF-123',
        counterparty: 'Fornecedor Exemplo',
        direction: 'PAYABLE',
        outstandingBalance: '445.00',
        overdue: false,
      },
      {
        documentNumber: 'NF-REC-1',
        counterparty: 'Cliente Exemplo',
        direction: 'RECEIVABLE',
        outstandingBalance: '400.00',
        overdue: false,
      },
    ]);
    expect(result.cashflow.find((point) => point.kind === 'PROJECTED')).toMatchObject({
      balance: '655.00',
    });
    expect(database.financialAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId, active: true } }),
    );
    expect(database.payableTitle.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId }) }),
    );

    await module.close();
  });
});
