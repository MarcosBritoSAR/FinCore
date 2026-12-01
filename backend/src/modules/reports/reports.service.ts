import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { addDays, asDate, dateOnly, formatAmount, todayIso, toDecimal } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';
import { calculateOutstandingBalance } from '../payables/payables.calculations';
import {
  agingBuckets,
  buildDreSection,
  cashCoverageMonths,
  margin,
  previousPeriod,
  type CategoryAmount,
  type CategoryInfo,
} from './reports.calculations';
import type { DreQuery, MonthlyQuery } from './reports.dto';

const EXCLUDED_PAYABLE_STATUSES = ['CANCELED', 'RENEGOTIATED', 'EXCLUDED', 'NEGOTIATION_CANCELED'] as const;
const EXCLUDED_RECEIVABLE_STATUSES = ['CANCELED', 'RENEGOTIATED'] as const;
const CASH_SALES_GROUP = 'Vendas declaradas no caixa';
const CASH_EXPENSES_ID = 'cash-register-expenses';

interface Period {
  from: string;
  to: string;
}

@Injectable()
export class ReportsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async dre(auth: AuthContext, query: DreQuery) {
    const comparison = previousPeriod(query.from, query.to);
    const [categories, current, previous] = await Promise.all([
      this.prisma.financialCategory.findMany({
        where: { companyId: auth.companyId },
        select: { id: true, name: true, parentId: true },
      }),
      this.collect(auth, query, query),
      this.collect(auth, query, comparison),
    ]);

    const categoryInfo: CategoryInfo[] = [
      ...categories,
      ...current.syntheticCategories,
      ...previous.syntheticCategories,
    ];
    const revenue = buildDreSection(current.revenue, previous.revenue, categoryInfo);
    const expenses = buildDreSection(current.expenses, previous.expenses, categoryInfo);
    const result = new Decimal(revenue.total).minus(expenses.total);
    const previousResult = new Decimal(revenue.previousTotal).minus(expenses.previousTotal);

    return {
      basis: query.basis,
      period: { from: query.from, to: query.to },
      comparisonPeriod: comparison,
      storeId: query.storeId ?? null,
      revenue,
      expenses,
      result: result.toFixed(2),
      previousResult: previousResult.toFixed(2),
      margin: margin(result, revenue.total),
      previousMargin: margin(previousResult, revenue.previousTotal),
      notes:
        query.basis === 'COMPETENCE'
          ? [
              'Regime de competência: títulos efetivos pela data de competência, excluindo cancelados e renegociados (o título substituto é considerado).',
              'Vendas declaradas no caixa consideram apenas fechamentos consolidados; vendas a prazo (crediário) são reconhecidas pelos títulos a receber.',
              'Despesas pagas em espécie no caixa entram como despesa operacional na data do fechamento.',
            ]
          : [
              'Regime de caixa: valores efetivamente recebidos e pagos (liquidações não estornadas) na data do pagamento.',
              'Transferências entre contas e ajustes bancários não afetam o resultado.',
            ],
    };
  }

  async indicators(auth: AuthContext) {
    const today = todayIso();
    const monthStart = `${today.slice(0, 7)}-01`;
    const coverageStart = addDays(today, -90);

    const [receivables, payables, balance, outflow, monthDre] = await Promise.all([
      this.prisma.receivableTitle.findMany({
        where: { companyId: auth.companyId, status: { in: ['OPEN', 'PARTIALLY_SETTLED'] }, type: 'EFFECTIVE' },
        select: { dueAt: true, nominalAmount: true, settlements: { where: { reversal: null }, select: { amount: true } } },
      }),
      this.prisma.payableTitle.findMany({
        where: { companyId: auth.companyId, status: { in: ['OPEN', 'PARTIALLY_SETTLED'] }, type: 'EFFECTIVE' },
        select: {
          dueAt: true,
          nominalAmount: true,
          settlements: {
            where: { reversal: null },
            select: { amount: true, additions: true, fine: true, interest: true, discount: true },
          },
        },
      }),
      this.prisma.accountMovement.aggregate({
        where: { companyId: auth.companyId, account: { active: true } },
        _sum: { amount: true },
      }),
      this.prisma.accountMovement.aggregate({
        where: {
          companyId: auth.companyId,
          type: { in: ['PAYABLE_SETTLEMENT', 'PAYABLE_REVERSAL'] },
          movementDate: { gte: asDate(coverageStart), lte: asDate(today) },
        },
        _sum: { amount: true },
      }),
      this.dre(auth, { from: monthStart, to: today, basis: 'COMPETENCE' }),
    ]);

    const receivableAging = agingBuckets(
      receivables.map((title) => ({
        dueAt: dateOnly(title.dueAt),
        outstanding: title.settlements.reduce(
          (sum, settlement) => sum.minus(settlement.amount.toString()),
          toDecimal(title.nominalAmount),
        ),
      })),
      today,
    );
    const payableAging = agingBuckets(
      payables.map((title) => ({
        dueAt: dateOnly(title.dueAt),
        outstanding: calculateOutstandingBalance(
          title.nominalAmount.toString(),
          title.settlements.map((settlement) => ({
            amount: settlement.amount.toString(),
            additions: settlement.additions.toString(),
            fine: settlement.fine.toString(),
            interest: settlement.interest.toString(),
            discount: settlement.discount.toString(),
          })),
        ),
      })),
      today,
    );

    const receivableTotal = new Decimal(receivableAging.total);
    const currentBalance = toDecimal(balance._sum.amount);
    return {
      referenceDate: today,
      currentBalance: formatAmount(currentBalance),
      delinquencyRate: receivableTotal.isZero()
        ? null
        : new Decimal(receivableAging.overdueTotal).dividedBy(receivableTotal).times(100).toFixed(1),
      operatingMargin: monthDre.margin,
      monthResult: monthDre.result,
      monthRevenue: monthDre.revenue.total,
      monthExpenses: monthDre.expenses.total,
      cashCoverageMonths: cashCoverageMonths(currentBalance, toDecimal(outflow._sum.amount), 3),
      averageMonthlyOutflow: toDecimal(outflow._sum.amount).abs().dividedBy(3).toFixed(2),
      receivableAging,
      payableAging,
    };
  }

  async monthly(auth: AuthContext, query: MonthlyQuery) {
    const today = todayIso();
    const start = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - query.months, 1));
    const rows = await this.prisma.$queryRaw<Array<{ month: string; type: string; total: Prisma.Decimal | null }>>`
      SELECT to_char(date_trunc('month', "movementDate"), 'YYYY-MM') AS month,
             "type"::text AS type,
             SUM("amount") AS total
      FROM "AccountMovement"
      WHERE "companyId" = ${auth.companyId}::uuid
        AND "movementDate" >= ${start}
        AND "movementDate" <= ${asDate(today)}
      GROUP BY 1, 2
      ORDER BY 1
    `;

    const months: string[] = [];
    // `start` is already the first month of the window (current month minus months - 1).
    for (let index = 0; index < query.months; index += 1) {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1));
      months.push(date.toISOString().slice(0, 7));
    }
    return months.map((month) => {
      const ofMonth = rows.filter((row) => row.month === month);
      const sum = (types: string[]) =>
        ofMonth.filter((row) => types.includes(row.type)).reduce((total, row) => total.plus(toDecimal(row.total)), new Decimal(0));
      const inflow = sum(['RECEIVABLE_SETTLEMENT', 'RECEIVABLE_REVERSAL']);
      const outflow = sum(['PAYABLE_SETTLEMENT', 'PAYABLE_REVERSAL']).abs();
      const adjustments = sum(['BANK_ADJUSTMENT']);
      return {
        month,
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        adjustments: adjustments.toFixed(2),
        net: inflow.minus(outflow).plus(adjustments).toFixed(2),
      };
    });
  }

  private async collect(auth: AuthContext, query: DreQuery, period: Period) {
    const range = { gte: asDate(period.from), lte: asDate(period.to) };
    const store = query.storeId ? { storeId: query.storeId } : {};
    const revenue: CategoryAmount[] = [];
    const expenses: CategoryAmount[] = [];
    const syntheticCategories: CategoryInfo[] = [];

    if (query.basis === 'COMPETENCE') {
      const [receivables, payables, sessionSales, extraSales, cashExpenses] = await Promise.all([
        this.prisma.receivableTitle.groupBy({
          by: ['categoryId'],
          where: {
            companyId: auth.companyId,
            type: 'EFFECTIVE',
            status: { notIn: [...EXCLUDED_RECEIVABLE_STATUSES] },
            competenceAt: range,
            ...store,
          },
          _sum: { nominalAmount: true },
        }),
        this.prisma.payableTitle.groupBy({
          by: ['categoryId'],
          where: {
            companyId: auth.companyId,
            type: 'EFFECTIVE',
            status: { notIn: [...EXCLUDED_PAYABLE_STATUSES] },
            competenceAt: range,
            ...store,
          },
          _sum: { nominalAmount: true },
        }),
        this.prisma.declaracaoReceitaSessao.findMany({
          where: {
            companyId: auth.companyId,
            meioEntrada: { natureza: { not: 'CARTEIRA_PRAZO' } },
            sessaoCaixa: {
              fechamentoDiario: {
                status: 'CONSOLIDADO_FINANCEIRO',
                dataReferencia: range,
                ...(query.storeId ? { lojaId: query.storeId } : {}),
              },
            },
          },
          select: { valorTotal: true, meioEntrada: { select: { id: true, nome: true } } },
        }),
        this.prisma.declaracaoReceitaAvulsa.findMany({
          where: {
            companyId: auth.companyId,
            meioEntrada: { natureza: { not: 'CARTEIRA_PRAZO' } },
            fechamentoDiario: {
              status: 'CONSOLIDADO_FINANCEIRO',
              dataReferencia: range,
              ...(query.storeId ? { lojaId: query.storeId } : {}),
            },
          },
          select: { valor: true, meioEntrada: { select: { id: true, nome: true } } },
        }),
        this.prisma.despesaCaixa.aggregate({
          where: {
            companyId: auth.companyId,
            sessaoCaixa: {
              fechamentoDiario: {
                dataReferencia: range,
                ...(query.storeId ? { lojaId: query.storeId } : {}),
              },
            },
          },
          _sum: { valor: true },
        }),
      ]);

      for (const item of receivables) revenue.push({ categoryId: item.categoryId, amount: toDecimal(item._sum.nominalAmount) });
      for (const item of payables) expenses.push({ categoryId: item.categoryId, amount: toDecimal(item._sum.nominalAmount) });

      const salesGroupId = 'cash-sales';
      syntheticCategories.push({ id: salesGroupId, name: CASH_SALES_GROUP, parentId: null });
      for (const item of [
        ...sessionSales.map((sale) => ({ method: sale.meioEntrada, value: sale.valorTotal })),
        ...extraSales.map((sale) => ({ method: sale.meioEntrada, value: sale.valor })),
      ]) {
        const id = `cash-sales:${item.method.id}`;
        if (!syntheticCategories.some((category) => category.id === id)) {
          syntheticCategories.push({ id, name: `Vendas — ${item.method.nome}`, parentId: salesGroupId });
        }
        revenue.push({ categoryId: id, amount: toDecimal(item.value) });
      }
      const cashExpenseTotal = toDecimal(cashExpenses._sum.valor);
      if (!cashExpenseTotal.isZero()) {
        syntheticCategories.push({ id: CASH_EXPENSES_ID, name: 'Despesas pagas no caixa', parentId: null });
        expenses.push({ categoryId: CASH_EXPENSES_ID, amount: cashExpenseTotal });
      }
    } else {
      const [receipts, payments] = await Promise.all([
        this.prisma.receivableSettlement.findMany({
          where: { companyId: auth.companyId, reversal: null, paymentDate: range, title: store },
          select: { amount: true, title: { select: { categoryId: true } } },
        }),
        this.prisma.payableSettlement.findMany({
          where: { companyId: auth.companyId, reversal: null, paymentDate: range, title: store },
          select: { amount: true, title: { select: { categoryId: true } } },
        }),
      ]);
      for (const item of receipts) revenue.push({ categoryId: item.title.categoryId, amount: item.amount.toString() });
      for (const item of payments) expenses.push({ categoryId: item.title.categoryId, amount: item.amount.toString() });
    }

    return { revenue, expenses, syntheticCategories };
  }
}
