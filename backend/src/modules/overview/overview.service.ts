import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { todayIso } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';

type CashflowPoint = {
  date: string;
  balance: string;
  kind: 'REALIZED' | 'PROJECTED';
};

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function dateAt(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function addDays(value: string, days: number): string {
  const date = dateAt(value);
  date.setUTCDate(date.getUTCDate() + days);
  return dateOnly(date);
}

function decimal(value: Prisma.Decimal | null | undefined): Decimal {
  return new Decimal(value?.toString() ?? '0');
}

@Injectable()
export class OverviewService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getOverview(auth: AuthContext) {
    const today = todayIso();
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthEnd = dateOnly(new Date(Date.UTC(
      Number(today.slice(0, 4)),
      Number(today.slice(5, 7)),
      0,
    )));
    const historyStart = addDays(today, -14);
    const forecastEnd = addDays(today, 30);

    const accounts = await this.prisma.financialAccount.findMany({
      where: { companyId: auth.companyId, active: true },
      select: { id: true },
    });
    const accountIds = accounts.map((account) => account.id);
    const [
      openingMovements,
      realizedMovements,
      monthPayableMovements,
      monthReceivableMovements,
      duePayables,
      dueReceivables,
    ] = await Promise.all([
      accountIds.length
        ? this.prisma.accountMovement.aggregate({
            where: {
              companyId: auth.companyId,
              accountId: { in: accountIds },
              movementDate: { lt: dateAt(historyStart) },
            },
            _sum: { amount: true },
          })
        : Promise.resolve({ _sum: { amount: null } }),
      accountIds.length
        ? this.prisma.accountMovement.findMany({
            where: {
              companyId: auth.companyId,
              accountId: { in: accountIds },
              movementDate: { gte: dateAt(historyStart), lte: dateAt(today) },
            },
            select: { movementDate: true, amount: true },
            orderBy: { movementDate: 'asc' },
          })
        : Promise.resolve([]),
      this.prisma.accountMovement.aggregate({
        where: {
          companyId: auth.companyId,
          type: { in: ['PAYABLE_SETTLEMENT', 'PAYABLE_REVERSAL'] },
          movementDate: { gte: dateAt(monthStart), lte: dateAt(today) },
        },
        _sum: { amount: true },
      }),
      this.prisma.accountMovement.aggregate({
        where: {
          companyId: auth.companyId,
          type: { in: ['RECEIVABLE_SETTLEMENT', 'RECEIVABLE_REVERSAL'] },
          movementDate: { gte: dateAt(monthStart), lte: dateAt(today) },
        },
        _sum: { amount: true },
      }),
      this.prisma.payableTitle.findMany({
        where: {
          companyId: auth.companyId,
          status: { in: ['OPEN', 'PARTIALLY_SETTLED'] },
          dueAt: { lte: dateAt(forecastEnd) },
        },
        select: {
          id: true,
          documentNumber: true,
          description: true,
          dueAt: true,
          nominalAmount: true,
          supplier: { select: { name: true } },
          settlements: {
            where: { reversal: null },
            select: {
              amount: true,
              additions: true,
              fine: true,
              interest: true,
              discount: true,
            },
          },
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.receivableTitle.findMany({
        where: {
          companyId: auth.companyId,
          status: { in: ['OPEN', 'PARTIALLY_SETTLED'] },
          dueAt: { lte: dateAt(forecastEnd) },
        },
        select: {
          id: true,
          documentNumber: true,
          description: true,
          dueAt: true,
          nominalAmount: true,
          customer: { select: { name: true } },
          settlements: {
            where: { reversal: null },
            select: { amount: true },
          },
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const movementByDate = new Map<string, Decimal>();
    for (const movement of realizedMovements) {
      const key = dateOnly(movement.movementDate);
      const amount = new Decimal(movement.amount.toString());
      movementByDate.set(key, (movementByDate.get(key) ?? new Decimal(0)).plus(amount));
    }

    let balance = decimal(openingMovements._sum.amount);
    const cashflow: CashflowPoint[] = [];
    for (let day = historyStart; day <= today; day = addDays(day, 1)) {
      balance = balance.plus(movementByDate.get(day) ?? 0);
      cashflow.push({ date: day, balance: balance.toFixed(2), kind: 'REALIZED' });
    }
    const accountBalance = balance;

    const outstandingPayables = duePayables.map((title) => {
      const remaining = title.settlements.reduce(
        (current, settlement) =>
          current
            .minus(settlement.amount.toString())
            .plus(settlement.additions.toString())
            .plus(settlement.fine.toString())
            .plus(settlement.interest.toString())
            .minus(settlement.discount.toString()),
        new Decimal(title.nominalAmount.toString()),
      );
      return { title, remaining };
    });
    const outstandingReceivables = dueReceivables.map((title) => ({
      title,
      remaining: title.settlements.reduce(
        (current, settlement) => current.minus(settlement.amount.toString()),
        new Decimal(title.nominalAmount.toString()),
      ),
    }));

    const projectedOutflowByDate = new Map<string, Decimal>();
    const projectedInflowByDate = new Map<string, Decimal>();
    let payablesDueThisMonth = new Decimal(0);
    let receivablesDueThisMonth = new Decimal(0);
    for (const item of outstandingPayables) {
      const dueDate = dateOnly(item.title.dueAt);
      if (item.remaining.isPositive() && dueDate >= monthStart && dueDate <= monthEnd) {
        payablesDueThisMonth = payablesDueThisMonth.plus(item.remaining);
      }

      if (!item.remaining.isPositive()) continue;
      const projectedDate = dueDate < today ? today : dueDate;
      projectedOutflowByDate.set(
        projectedDate,
        (projectedOutflowByDate.get(projectedDate) ?? new Decimal(0)).plus(item.remaining),
      );
    }
    for (const item of outstandingReceivables) {
      const dueDate = dateOnly(item.title.dueAt);
      if (item.remaining.isPositive() && dueDate >= monthStart && dueDate <= monthEnd) {
        receivablesDueThisMonth = receivablesDueThisMonth.plus(item.remaining);
      }
      if (!item.remaining.isPositive()) continue;
      const projectedDate = dueDate < today ? today : dueDate;
      projectedInflowByDate.set(
        projectedDate,
        (projectedInflowByDate.get(projectedDate) ?? new Decimal(0)).plus(item.remaining),
      );
    }

    balance = balance
      .minus(projectedOutflowByDate.get(today) ?? 0)
      .plus(projectedInflowByDate.get(today) ?? 0);
    cashflow.push({ date: today, balance: balance.toFixed(2), kind: 'PROJECTED' });
    for (let day = addDays(today, 1); day <= forecastEnd; day = addDays(day, 1)) {
      balance = balance
        .minus(projectedOutflowByDate.get(day) ?? 0)
        .plus(projectedInflowByDate.get(day) ?? 0);
      cashflow.push({ date: day, balance: balance.toFixed(2), kind: 'PROJECTED' });
    }
    const realizedOutflow = decimal(monthPayableMovements._sum.amount).negated();
    const realizedIncome = decimal(monthReceivableMovements._sum.amount);
    const result = realizedIncome.minus(realizedOutflow);

    return {
      asOf: today,
      accounts: {
        balance: accountBalance.toFixed(2),
        activeCount: accounts.length,
      },
      month: {
        realizedOutflow: realizedOutflow.toFixed(2),
        income: realizedIncome.toFixed(2),
        result: result.toFixed(2),
        netCashMovement: result.toFixed(2),
        payablesDue: payablesDueThisMonth.toFixed(2),
        receivablesDue: receivablesDueThisMonth.toFixed(2),
        startDate: monthStart,
        endDate: today,
      },
      cashflow,
      nextDue: [
        ...outstandingPayables
          .filter((item) => item.remaining.isPositive())
          .map(({ title, remaining }) => ({
            id: title.id,
            direction: 'PAYABLE' as const,
            documentNumber: title.documentNumber,
            description: title.description,
            counterparty: title.supplier.name,
            dueAt: dateOnly(title.dueAt),
            outstandingBalance: remaining.toFixed(2),
            overdue: dateOnly(title.dueAt) < today,
          })),
        ...outstandingReceivables
          .filter((item) => item.remaining.isPositive())
          .map(({ title, remaining }) => ({
            id: title.id,
            direction: 'RECEIVABLE' as const,
            documentNumber: title.documentNumber,
            description: title.description,
            counterparty: title.customer.name,
            dueAt: dateOnly(title.dueAt),
            outstandingBalance: remaining.toFixed(2),
            overdue: dateOnly(title.dueAt) < today,
          })),
      ]
        .filter((item) => item.dueAt <= forecastEnd)
        .sort((left, right) => {
          if (left.overdue && right.overdue) return right.dueAt.localeCompare(left.dueAt);
          if (left.overdue !== right.overdue) return left.overdue ? -1 : 1;
          return left.dueAt.localeCompare(right.dueAt);
        })
        .slice(0, 8)
    };
  }
}
