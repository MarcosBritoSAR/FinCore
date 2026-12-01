import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { asDate, dateOnly, formatAmount, rethrowFinancialConflict, todayIso, toDecimal } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';
import { describeMovements } from './movement-descriptions';
import type { StatementQuery, TransferInput, TransferListQuery, TransferReversalInput } from './treasury.dto';

export const MOVEMENT_LABELS: Record<string, string> = {
  OPENING_BALANCE: 'Saldo inicial',
  PAYABLE_SETTLEMENT: 'Pagamento de título',
  PAYABLE_REVERSAL: 'Estorno de pagamento',
  RECEIVABLE_SETTLEMENT: 'Recebimento de título',
  RECEIVABLE_REVERSAL: 'Estorno de recebimento',
  TRANSFER_OUT: 'Transferência enviada',
  TRANSFER_IN: 'Transferência recebida',
  TRANSFER_REVERSAL_OUT: 'Estorno de transferência (crédito)',
  TRANSFER_REVERSAL_IN: 'Estorno de transferência (débito)',
  BANK_ADJUSTMENT: 'Ajuste bancário',
};

const transferInclude = {
  fromAccount: { select: { id: true, name: true } },
  toAccount: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  reversedBy: { select: { id: true, name: true } },
} satisfies Prisma.AccountTransferInclude;

type TransferRow = Prisma.AccountTransferGetPayload<{ include: typeof transferInclude }>;

function mapTransfer(transfer: TransferRow) {
  return {
    ...transfer,
    amount: transfer.amount.toFixed(2),
    transferDate: dateOnly(transfer.transferDate),
    status: transfer.reversedAt ? 'REVERSED' : 'ACTIVE',
  };
}

@Injectable()
export class TreasuryService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listAccounts(auth: AuthContext) {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { companyId: auth.companyId },
      select: { id: true, name: true, openingDate: true, active: true },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    const totals = await this.prisma.accountMovement.groupBy({
      by: ['accountId'],
      where: { companyId: auth.companyId },
      _sum: { amount: true },
    });
    const pending = await this.prisma.bankStatementLine.groupBy({
      by: ['accountId'],
      where: { companyId: auth.companyId, status: 'PENDING' },
      _count: { _all: true },
    });
    const balances = new Map(totals.map((item) => [item.accountId, toDecimal(item._sum.amount)]));
    const pendingCounts = new Map(pending.map((item) => [item.accountId, item._count._all]));
    const mapped = accounts.map((account) => ({
      ...account,
      openingDate: dateOnly(account.openingDate),
      balance: formatAmount(balances.get(account.id) ?? 0),
      pendingReconciliation: pendingCounts.get(account.id) ?? 0,
    }));
    const total = mapped
      .filter((account) => account.active)
      .reduce((sum, account) => sum.plus(account.balance), new Decimal(0));
    return { accounts: mapped, totalBalance: formatAmount(total) };
  }

  async statement(auth: AuthContext, accountId: string, query: StatementQuery) {
    const account = await this.findAccount(auth, accountId);
    const [opening, movements] = await Promise.all([
      this.prisma.accountMovement.aggregate({
        where: { companyId: auth.companyId, accountId, movementDate: { lt: asDate(query.from) } },
        _sum: { amount: true },
      }),
      this.prisma.accountMovement.findMany({
        where: {
          companyId: auth.companyId,
          accountId,
          movementDate: { gte: asDate(query.from), lte: asDate(query.to) },
        },
        include: {
          createdBy: { select: { id: true, name: true } },
          bankStatementLine: { select: { id: true, fitId: true } },
        },
        orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const descriptions = await describeMovements(this.prisma, auth.companyId, movements);
    let running = toDecimal(opening._sum.amount);
    const openingBalance = formatAmount(running);
    let credits = new Decimal(0);
    let debits = new Decimal(0);
    const rows = movements.map((movement) => {
      const value = toDecimal(movement.amount);
      running = running.plus(value);
      if (value.isPositive()) credits = credits.plus(value);
      else debits = debits.plus(value.abs());
      return {
        id: movement.id,
        type: movement.type,
        typeLabel: MOVEMENT_LABELS[movement.type] ?? movement.type,
        description: descriptions.get(movement.id) ?? movement.description,
        sourceId: movement.sourceId,
        movementDate: dateOnly(movement.movementDate),
        amount: formatAmount(value),
        balanceAfter: formatAmount(running),
        reconciled: Boolean(movement.bankStatementLine),
        createdBy: movement.createdBy,
      };
    });

    return {
      account: { id: account.id, name: account.name },
      period: query,
      openingBalance,
      totalCredits: formatAmount(credits),
      totalDebits: formatAmount(debits),
      closingBalance: formatAmount(running),
      movements: rows,
    };
  }

  async listTransfers(auth: AuthContext, query: TransferListQuery) {
    const transfers = await this.prisma.accountTransfer.findMany({
      where: {
        companyId: auth.companyId,
        ...(query.from || query.to
          ? {
              transferDate: {
                ...(query.from ? { gte: asDate(query.from) } : {}),
                ...(query.to ? { lte: asDate(query.to) } : {}),
              },
            }
          : {}),
        ...(query.accountId
          ? { OR: [{ fromAccountId: query.accountId }, { toAccountId: query.accountId }] }
          : {}),
      },
      include: transferInclude,
      orderBy: [{ transferDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return transfers.map(mapTransfer);
  }

  async createTransfer(auth: AuthContext, input: TransferInput) {
    try {
      const transferId = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.accountTransfer.findUnique({
            where: { companyId_idempotencyKey: { companyId: auth.companyId, idempotencyKey: input.idempotencyKey } },
          });
          if (existing) {
            const same =
              existing.fromAccountId === input.fromAccountId &&
              existing.toAccountId === input.toAccountId &&
              existing.amount.toFixed(2) === formatAmount(input.amount) &&
              dateOnly(existing.transferDate) === input.transferDate;
            if (!same) {
              throw new ConflictException({
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'A chave de operação já foi usada com dados diferentes.',
              });
            }
            return existing.id;
          }

          const accounts = await tx.financialAccount.findMany({
            where: { companyId: auth.companyId, active: true, id: { in: [input.fromAccountId, input.toAccountId] } },
            select: { id: true, name: true },
          });
          if (accounts.length !== 2) {
            throw new NotFoundException({
              code: 'FINANCIAL_ACCOUNT_NOT_FOUND',
              message: 'Conta de origem ou destino não encontrada ou inativa nesta empresa.',
            });
          }

          const transfer = await tx.accountTransfer.create({
            data: {
              companyId: auth.companyId,
              fromAccountId: input.fromAccountId,
              toAccountId: input.toAccountId,
              amount: new Prisma.Decimal(input.amount),
              transferDate: asDate(input.transferDate),
              description: input.description,
              idempotencyKey: input.idempotencyKey,
              createdById: auth.userId,
            },
          });
          await tx.accountMovement.createMany({
            data: [
              {
                companyId: auth.companyId,
                accountId: input.fromAccountId,
                type: 'TRANSFER_OUT',
                amount: new Prisma.Decimal(input.amount).negated(),
                movementDate: asDate(input.transferDate),
                sourceId: transfer.id,
                description: input.description,
                createdById: auth.userId,
              },
              {
                companyId: auth.companyId,
                accountId: input.toAccountId,
                type: 'TRANSFER_IN',
                amount: new Prisma.Decimal(input.amount),
                movementDate: asDate(input.transferDate),
                sourceId: transfer.id,
                description: input.description,
                createdById: auth.userId,
              },
            ],
          });
          await tx.auditLog.create({
            data: {
              companyId: auth.companyId,
              actorId: auth.userId,
              action: 'ACCOUNT_TRANSFER_CREATED',
              entity: 'AccountTransfer',
              entityId: transfer.id,
              metadata: {
                fromAccountId: input.fromAccountId,
                toAccountId: input.toAccountId,
                amount: formatAmount(input.amount),
                transferDate: input.transferDate,
              },
            },
          });
          return transfer.id;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.getTransfer(auth, transferId);
    } catch (error) {
      rethrowFinancialConflict(error, 'A transferência não pôde ser registrada por conflito de dados.');
    }
  }

  async reverseTransfer(auth: AuthContext, transferId: string, input: TransferReversalInput) {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const transfer = await tx.accountTransfer.findFirst({
            where: { companyId: auth.companyId, id: transferId },
          });
          if (!transfer) {
            throw new NotFoundException({ code: 'TRANSFER_NOT_FOUND', message: 'Transferência não encontrada.' });
          }
          if (transfer.reversedAt) {
            throw new ConflictException({ code: 'TRANSFER_ALREADY_REVERSED', message: 'Esta transferência já foi estornada.' });
          }
          const reversedAt = new Date();
          await tx.accountTransfer.update({
            where: { id: transfer.id },
            data: { reversedAt, reversedById: auth.userId, reversalReason: input.reason },
          });
          const today = asDate(todayIso(reversedAt));
          await tx.accountMovement.createMany({
            data: [
              {
                companyId: auth.companyId,
                accountId: transfer.fromAccountId,
                type: 'TRANSFER_REVERSAL_OUT',
                amount: transfer.amount,
                movementDate: today,
                sourceId: transfer.id,
                description: `Estorno: ${input.reason}`,
                createdById: auth.userId,
              },
              {
                companyId: auth.companyId,
                accountId: transfer.toAccountId,
                type: 'TRANSFER_REVERSAL_IN',
                amount: transfer.amount.negated(),
                movementDate: today,
                sourceId: transfer.id,
                description: `Estorno: ${input.reason}`,
                createdById: auth.userId,
              },
            ],
          });
          await tx.auditLog.create({
            data: {
              companyId: auth.companyId,
              actorId: auth.userId,
              action: 'ACCOUNT_TRANSFER_REVERSED',
              entity: 'AccountTransfer',
              entityId: transfer.id,
              metadata: { reason: input.reason, amount: transfer.amount.toFixed(2) },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.getTransfer(auth, transferId);
    } catch (error) {
      rethrowFinancialConflict(error, 'O estorno da transferência não pôde ser concluído.');
    }
  }

  private async getTransfer(auth: AuthContext, transferId: string) {
    const transfer = await this.prisma.accountTransfer.findFirstOrThrow({
      where: { companyId: auth.companyId, id: transferId },
      include: transferInclude,
    });
    return mapTransfer(transfer);
  }

  private async findAccount(auth: AuthContext, accountId: string) {
    const account = await this.prisma.financialAccount.findFirst({
      where: { companyId: auth.companyId, id: accountId },
      select: { id: true, name: true },
    });
    if (!account) {
      throw new NotFoundException({ code: 'FINANCIAL_ACCOUNT_NOT_FOUND', message: 'Conta financeira não encontrada.' });
    }
    return account;
  }
}
