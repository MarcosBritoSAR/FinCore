import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { addDays, asDate, dateOnly, formatAmount, rethrowFinancialConflict, toDecimal } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';
import { describeMovements } from '../treasury/movement-descriptions';
import { MOVEMENT_LABELS } from '../treasury/treasury.service';
import { DEFAULT_TOLERANCE_DAYS, suggestMatches } from './matching';
import { OfxParseError, parseOfx } from './ofx-parser';
import type {
  AdjustmentInput,
  BulkMatchInput,
  LineQuery,
  MatchInput,
  StatementImportInput,
} from './reconciliation.dto';

@Injectable()
export class ReconciliationService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async importStatement(auth: AuthContext, accountId: string, input: StatementImportInput) {
    await this.findAccount(auth, accountId, true);

    let parsed;
    try {
      parsed = parseOfx(input.content);
    } catch (error) {
      if (error instanceof OfxParseError) {
        throw new BadRequestException({ code: 'OFX_INVALID', message: error.message });
      }
      throw error;
    }
    if (parsed.transactions.length === 0) {
      throw new BadRequestException({ code: 'OFX_EMPTY', message: 'O extrato não possui transações.' });
    }

    const fileHash = createHash('sha256').update(input.content).digest('hex');
    const duplicate = await this.prisma.bankStatement.findUnique({
      where: { companyId_accountId_fileHash: { companyId: auth.companyId, accountId, fileHash } },
      select: { id: true, createdAt: true },
    });
    if (duplicate) {
      throw new ConflictException({
        code: 'STATEMENT_ALREADY_IMPORTED',
        message: `Este arquivo já foi importado para esta conta em ${duplicate.createdAt.toLocaleDateString('pt-BR')}.`,
      });
    }

    const dates = parsed.transactions.map((transaction) => transaction.postedAt).sort();
    const firstDate = dates[0] as string;
    const lastDate = dates[dates.length - 1] as string;
    try {
      const statement = await this.prisma.$transaction(
        async (tx) => {
          const created = await tx.bankStatement.create({
            data: {
              companyId: auth.companyId,
              accountId,
              fileName: input.fileName,
              fileHash,
              bankId: parsed.bankId,
              bankAccount: parsed.accountId,
              periodStart: asDate(parsed.periodStart ?? firstDate),
              periodEnd: asDate(parsed.periodEnd ?? lastDate),
              ledgerBalance: parsed.ledgerBalance ? new Prisma.Decimal(parsed.ledgerBalance) : null,
              totalLines: parsed.transactions.length,
              importedById: auth.userId,
            },
          });
          // FITID idempotency: lines already imported for this account (from any file) are skipped.
          const inserted = await tx.bankStatementLine.createMany({
            data: parsed.transactions.map((transaction) => ({
              companyId: auth.companyId,
              statementId: created.id,
              accountId,
              fitId: transaction.fitId,
              postedAt: asDate(transaction.postedAt),
              amount: new Prisma.Decimal(transaction.amount),
              transactionType: transaction.type,
              description: transaction.description,
            })),
            skipDuplicates: true,
          });
          const updated = await tx.bankStatement.update({
            where: { id: created.id },
            data: { newLines: inserted.count },
          });
          await tx.auditLog.create({
            data: {
              companyId: auth.companyId,
              actorId: auth.userId,
              action: 'BANK_STATEMENT_IMPORTED',
              entity: 'BankStatement',
              entityId: created.id,
              metadata: {
                accountId,
                fileName: input.fileName,
                totalLines: parsed.transactions.length,
                newLines: inserted.count,
              },
            },
          });
          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return {
        ...statement,
        ledgerBalance: statement.ledgerBalance?.toFixed(2) ?? null,
        periodStart: statement.periodStart ? dateOnly(statement.periodStart) : null,
        periodEnd: statement.periodEnd ? dateOnly(statement.periodEnd) : null,
        duplicatedLines: statement.totalLines - statement.newLines,
      };
    } catch (error) {
      rethrowFinancialConflict(error, 'Este arquivo já foi importado para esta conta.');
    }
  }

  async listStatements(auth: AuthContext, accountId: string) {
    await this.findAccount(auth, accountId);
    const statements = await this.prisma.bankStatement.findMany({
      where: { companyId: auth.companyId, accountId },
      include: { importedBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return statements.map((statement) => ({
      ...statement,
      ledgerBalance: statement.ledgerBalance?.toFixed(2) ?? null,
      periodStart: statement.periodStart ? dateOnly(statement.periodStart) : null,
      periodEnd: statement.periodEnd ? dateOnly(statement.periodEnd) : null,
    }));
  }

  /** Bank lines with suggestions, plus unreconciled book movements of the same period. */
  async workspace(auth: AuthContext, accountId: string, query: LineQuery) {
    const account = await this.findAccount(auth, accountId);
    const lines = await this.prisma.bankStatementLine.findMany({
      where: {
        companyId: auth.companyId,
        accountId,
        ...(query.status === 'ALL' ? {} : { status: query.status }),
        ...(query.from || query.to
          ? {
              postedAt: {
                ...(query.from ? { gte: asDate(query.from) } : {}),
                ...(query.to ? { lte: asDate(query.to) } : {}),
              },
            }
          : {}),
      },
      include: {
        movement: { select: { id: true, type: true, sourceId: true, description: true, movementDate: true, amount: true } },
        reconciledBy: { select: { id: true, name: true } },
      },
      orderBy: [{ postedAt: 'asc' }, { createdAt: 'asc' }],
      take: 2000,
    });

    const pendingLines = lines.filter((line) => line.status === 'PENDING');
    const window = this.movementWindow(pendingLines.map((line) => dateOnly(line.postedAt)), query);
    const openMovements = window
      ? await this.prisma.accountMovement.findMany({
          where: {
            companyId: auth.companyId,
            accountId,
            // Adjustments only exist because of a bank line, so they are never offered as candidates.
            type: { notIn: ['OPENING_BALANCE', 'BANK_ADJUSTMENT'] },
            bankStatementLine: null,
            movementDate: { gte: asDate(window.from), lte: asDate(window.to) },
          },
          orderBy: [{ movementDate: 'asc' }, { createdAt: 'asc' }],
          take: 2000,
        })
      : [];

    const describedMovements = [...openMovements, ...lines.flatMap((line) => (line.movement ? [line.movement] : []))];
    const descriptions = await describeMovements(this.prisma, auth.companyId, describedMovements);
    const suggestions = suggestMatches(
      pendingLines.map((line) => ({ id: line.id, postedAt: dateOnly(line.postedAt), amount: line.amount.toFixed(2) })),
      openMovements.map((movement) => ({
        id: movement.id,
        movementDate: dateOnly(movement.movementDate),
        amount: movement.amount.toFixed(2),
      })),
    );
    const suggestionByLine = new Map(suggestions.map((suggestion) => [suggestion.lineId, suggestion]));
    const movementById = new Map(openMovements.map((movement) => [movement.id, movement]));

    const mapMovement = (movement: { id: string; type: string; movementDate: Date; amount: Prisma.Decimal }) => ({
      id: movement.id,
      type: movement.type,
      typeLabel: MOVEMENT_LABELS[movement.type] ?? movement.type,
      description: descriptions.get(movement.id) ?? '',
      movementDate: dateOnly(movement.movementDate),
      amount: movement.amount.toFixed(2),
    });

    const summary = await this.summary(auth, accountId);

    return {
      account,
      summary,
      toleranceDays: DEFAULT_TOLERANCE_DAYS,
      lines: lines.map((line) => {
        const suggestion = suggestionByLine.get(line.id);
        const suggested = suggestion ? movementById.get(suggestion.movementId) : undefined;
        return {
          id: line.id,
          fitId: line.fitId,
          postedAt: dateOnly(line.postedAt),
          amount: line.amount.toFixed(2),
          transactionType: line.transactionType,
          description: line.description,
          status: line.status,
          reconciledAt: line.reconciledAt,
          reconciledBy: line.reconciledBy,
          movement: line.movement ? mapMovement(line.movement) : null,
          suggestion:
            suggestion && suggested
              ? { ...mapMovement(suggested), confidence: suggestion.confidence, dayDistance: suggestion.dayDistance }
              : null,
        };
      }),
      unmatchedMovements: openMovements.map(mapMovement),
    };
  }

  async match(auth: AuthContext, lineId: string, input: MatchInput) {
    await this.runSerializable(async (tx) => this.matchInTransaction(tx, auth, lineId, input.movementId));
    return this.lineResult(auth, lineId);
  }

  async bulkMatch(auth: AuthContext, input: BulkMatchInput) {
    await this.runSerializable(async (tx) => {
      for (const pair of input.pairs) {
        await this.matchInTransaction(tx, auth, pair.lineId, pair.movementId);
      }
    });
    return { reconciled: input.pairs.length };
  }

  async unmatch(auth: AuthContext, lineId: string) {
    await this.runSerializable(async (tx) => {
      const line = await this.lockLine(tx, auth, lineId);
      if (line.status !== 'RECONCILED' || !line.movementId) {
        throw new ConflictException({ code: 'LINE_NOT_RECONCILED', message: 'A linha do extrato não está conciliada.' });
      }
      const movement = await tx.accountMovement.findFirstOrThrow({ where: { companyId: auth.companyId, id: line.movementId } });
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: 'PENDING', movementId: null, reconciledAt: null, reconciledById: null },
      });
      await this.audit(tx, auth, 'BANK_LINE_UNMATCHED', line.id, {
        movementId: line.movementId,
        wasAdjustment: movement.type === 'BANK_ADJUSTMENT',
      });
      // Adjustments exist only because of the bank line; undoing the match also removes their effect.
      if (movement.type === 'BANK_ADJUSTMENT') {
        await tx.accountMovement.create({
          data: {
            companyId: auth.companyId,
            accountId: movement.accountId,
            type: 'BANK_ADJUSTMENT',
            amount: movement.amount.negated(),
            movementDate: movement.movementDate,
            sourceId: `${line.id}:undo:${Date.now()}`,
            description: `Desfazer ajuste: ${movement.description ?? ''}`.trim(),
            createdById: auth.userId,
          },
        });
      }
    });
    return this.lineResult(auth, lineId);
  }

  async ignore(auth: AuthContext, lineId: string) {
    await this.runSerializable(async (tx) => {
      const line = await this.lockLine(tx, auth, lineId);
      if (line.status !== 'PENDING') {
        throw new ConflictException({ code: 'LINE_NOT_PENDING', message: 'Somente linhas pendentes podem ser ignoradas.' });
      }
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: 'IGNORED', reconciledAt: new Date(), reconciledById: auth.userId },
      });
      await this.audit(tx, auth, 'BANK_LINE_IGNORED', line.id, {});
    });
    return this.lineResult(auth, lineId);
  }

  async restore(auth: AuthContext, lineId: string) {
    await this.runSerializable(async (tx) => {
      const line = await this.lockLine(tx, auth, lineId);
      if (line.status !== 'IGNORED') {
        throw new ConflictException({ code: 'LINE_NOT_IGNORED', message: 'A linha não está ignorada.' });
      }
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: 'PENDING', reconciledAt: null, reconciledById: null },
      });
      await this.audit(tx, auth, 'BANK_LINE_RESTORED', line.id, {});
    });
    return this.lineResult(auth, lineId);
  }

  /** Books a bank-only entry (fees, interest, IOF) and reconciles the line with it. */
  async createAdjustment(auth: AuthContext, lineId: string, input: AdjustmentInput) {
    await this.runSerializable(async (tx) => {
      const line = await this.lockLine(tx, auth, lineId);
      if (line.status !== 'PENDING') {
        throw new ConflictException({ code: 'LINE_NOT_PENDING', message: 'Somente linhas pendentes podem gerar ajuste.' });
      }
      const movement = await tx.accountMovement.create({
        data: {
          companyId: auth.companyId,
          accountId: line.accountId,
          type: 'BANK_ADJUSTMENT',
          amount: line.amount,
          movementDate: line.postedAt,
          sourceId: line.id,
          description: input.description,
          createdById: auth.userId,
        },
      });
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: 'RECONCILED', movementId: movement.id, reconciledAt: new Date(), reconciledById: auth.userId },
      });
      await this.audit(tx, auth, 'BANK_ADJUSTMENT_CREATED', line.id, {
        movementId: movement.id,
        amount: line.amount.toFixed(2),
        description: input.description,
      });
    });
    return this.lineResult(auth, lineId);
  }

  async summary(auth: AuthContext, accountId: string) {
    const [book, lastStatement, counts] = await Promise.all([
      this.prisma.accountMovement.aggregate({ where: { companyId: auth.companyId, accountId }, _sum: { amount: true } }),
      this.prisma.bankStatement.findFirst({
        where: { companyId: auth.companyId, accountId, ledgerBalance: { not: null } },
        orderBy: [{ periodEnd: 'desc' }, { createdAt: 'desc' }],
        select: { periodEnd: true, ledgerBalance: true, fileName: true },
      }),
      this.prisma.bankStatementLine.groupBy({
        by: ['status'],
        where: { companyId: auth.companyId, accountId },
        _count: { _all: true },
      }),
    ]);
    const count = (status: string) => counts.find((item) => item.status === status)?._count._all ?? 0;
    let bookAtStatementEnd: Decimal | null = null;
    if (lastStatement?.periodEnd) {
      const aggregate = await this.prisma.accountMovement.aggregate({
        where: { companyId: auth.companyId, accountId, movementDate: { lte: lastStatement.periodEnd } },
        _sum: { amount: true },
      });
      bookAtStatementEnd = toDecimal(aggregate._sum.amount);
    }
    const bankBalance = lastStatement?.ledgerBalance ? toDecimal(lastStatement.ledgerBalance) : null;
    return {
      bookBalance: formatAmount(toDecimal(book._sum.amount)),
      lastStatementEnd: lastStatement?.periodEnd ? dateOnly(lastStatement.periodEnd) : null,
      bankBalance: bankBalance ? formatAmount(bankBalance) : null,
      bookBalanceAtStatementEnd: bookAtStatementEnd ? formatAmount(bookAtStatementEnd) : null,
      difference: bankBalance && bookAtStatementEnd ? formatAmount(bankBalance.minus(bookAtStatementEnd)) : null,
      pending: count('PENDING'),
      reconciled: count('RECONCILED'),
      ignored: count('IGNORED'),
    };
  }

  private async matchInTransaction(tx: Prisma.TransactionClient, auth: AuthContext, lineId: string, movementId: string) {
    const line = await this.lockLine(tx, auth, lineId);
    if (line.status !== 'PENDING') {
      throw new ConflictException({ code: 'LINE_NOT_PENDING', message: 'A linha do extrato já foi tratada.' });
    }
    const movement = await tx.accountMovement.findFirst({
      where: { companyId: auth.companyId, id: movementId },
      include: { bankStatementLine: { select: { id: true } } },
    });
    if (!movement || movement.accountId !== line.accountId) {
      throw new NotFoundException({ code: 'MOVEMENT_NOT_FOUND', message: 'Movimento não encontrado nesta conta.' });
    }
    if (movement.bankStatementLine) {
      throw new ConflictException({ code: 'MOVEMENT_ALREADY_RECONCILED', message: 'Este movimento já está conciliado com outra linha.' });
    }
    if (!movement.amount.equals(line.amount)) {
      throw new BadRequestException({
        code: 'AMOUNT_MISMATCH',
        message: `Valor divergente: extrato ${line.amount.toFixed(2)} × movimento ${movement.amount.toFixed(2)}.`,
      });
    }
    await tx.bankStatementLine.update({
      where: { id: line.id },
      data: { status: 'RECONCILED', movementId: movement.id, reconciledAt: new Date(), reconciledById: auth.userId },
    });
    await this.audit(tx, auth, 'BANK_LINE_MATCHED', line.id, {
      movementId: movement.id,
      amount: line.amount.toFixed(2),
      dayDistance: Math.abs(line.postedAt.getTime() - movement.movementDate.getTime()) / 86_400_000,
    });
  }

  private movementWindow(dates: string[], query: LineQuery): { from: string; to: string } | null {
    if (!dates.length && !query.from && !query.to) return null;
    const sorted = [...dates].sort();
    const from = query.from ?? sorted[0];
    const to = query.to ?? sorted[sorted.length - 1];
    if (!from || !to) return null;
    return { from: addDays(from, -DEFAULT_TOLERANCE_DAYS), to: addDays(to, DEFAULT_TOLERANCE_DAYS) };
  }

  private async lockLine(tx: Prisma.TransactionClient, auth: AuthContext, lineId: string) {
    const line = await tx.bankStatementLine.findFirst({ where: { companyId: auth.companyId, id: lineId } });
    if (!line) throw new NotFoundException({ code: 'BANK_LINE_NOT_FOUND', message: 'Linha do extrato não encontrada.' });
    return line;
  }

  private async lineResult(auth: AuthContext, lineId: string) {
    const line = await this.prisma.bankStatementLine.findFirstOrThrow({
      where: { companyId: auth.companyId, id: lineId },
    });
    return { ...line, amount: line.amount.toFixed(2), postedAt: dateOnly(line.postedAt) };
  }

  private async runSerializable(work: (tx: Prisma.TransactionClient) => Promise<void>) {
    try {
      await this.prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      rethrowFinancialConflict(error, 'O movimento já está conciliado com outra linha do extrato.');
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    auth: AuthContext,
    action: string,
    lineId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await tx.auditLog.create({
      data: { companyId: auth.companyId, actorId: auth.userId, action, entity: 'BankStatementLine', entityId: lineId, metadata },
    });
  }

  private async findAccount(auth: AuthContext, accountId: string, mustBeActive = false) {
    const account = await this.prisma.financialAccount.findFirst({
      where: { companyId: auth.companyId, id: accountId, ...(mustBeActive ? { active: true } : {}) },
      select: { id: true, name: true },
    });
    if (!account) {
      throw new NotFoundException({ code: 'FINANCIAL_ACCOUNT_NOT_FOUND', message: 'Conta financeira não encontrada.' });
    }
    return account;
  }
}
