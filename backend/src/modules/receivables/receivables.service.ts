import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { todayIso } from '../../common/finance';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ReceivableCancelInput,
  ReceivableListQuery,
  ReceivableRenegotiationInput,
  ReceivableReversalInput,
  ReceivableSettlementInput,
  ReceivableTitleInput,
} from './receivables.dto';

const listInclude = {
  customer: { select: { id: true, code: true, name: true, personType: true, taxDocument: true, holdingName: true } },
  store: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true, personType: true } },
  category: { select: { id: true, name: true, nature: true } },
  documentSpecies: { select: { id: true, name: true } },
  settlements: {
    where: { reversal: null },
    orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    select: { amount: true, remainingAfter: true, paymentDate: true, paymentMethod: true },
  },
} satisfies Prisma.ReceivableTitleInclude;

const detailInclude = {
  customer: { select: { id: true, code: true, name: true, personType: true, taxDocument: true, holdingName: true } },
  store: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true, personType: true } },
  category: { select: { id: true, name: true, nature: true } },
  documentSpecies: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  settlements: {
    orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    include: {
      account: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      reversal: { include: { createdBy: { select: { id: true, name: true, email: true } } } },
    },
  },
} satisfies Prisma.ReceivableTitleInclude;

type ReceivableListRow = Prisma.ReceivableTitleGetPayload<{ include: typeof listInclude }>;

function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateString(value: Date | null): string | null {
  return value?.toISOString().slice(0, 10) ?? null;
}

function amount(value: Decimal.Value): string {
  return new Decimal(value).toFixed(2);
}

function documentKey(value: string): string {
  return value.normalize('NFKC').trim().toLocaleUpperCase('pt-BR');
}

function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function outstandingBalance(
  nominal: Prisma.Decimal,
  settlements: readonly { amount: Prisma.Decimal }[],
): Decimal {
  return settlements.reduce(
    (balance, settlement) => balance.minus(settlement.amount.toString()),
    new Decimal(nominal.toString()),
  );
}

function mapListTitle(title: ReceivableListRow) {
  const { settlements, ...data } = title;
  return {
    ...data,
    storeName: title.store?.name ?? null,
    agentName: title.agent?.name ?? null,
    agentPersonType: title.agent?.personType ?? null,
    categoryName: title.category.name,
    documentSpeciesName: title.documentSpecies?.name ?? null,
    nominalAmount: title.nominalAmount.toFixed(2),
    outstandingBalance: outstandingBalance(title.nominalAmount, settlements).toFixed(2),
  };
}

@Injectable()
export class ReceivablesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listOptions(auth: AuthContext) {
    const companyId = auth.companyId;
    const [
      customers,
      stores,
      agents,
      documentSpecies,
      categories,
      costCenters,
      holdings,
      origins,
      accounts,
      financialHoldings,
    ] = await Promise.all([
      this.prisma.customer.findMany({
        where: { companyId, active: true },
        select: { id: true, code: true, name: true, personType: true, taxDocument: true, holdingName: true },
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.store.findMany({
        where: { companyId, active: true, holdingId: { not: null } },
        select: { id: true, name: true, holdingId: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.agent.findMany({
        where: { companyId, active: true },
        select: { name: true },
        orderBy: { name: 'asc' },
      }).then((items) => items.map((item) => item.name)),
      this.prisma.documentSpecies.findMany({
        where: { companyId, active: true },
        select: { name: true },
        orderBy: { name: 'asc' },
      }).then((items) => items.map((item) => item.name)),
      this.prisma.financialCategory.findMany({
        where: { companyId, active: true, nature: 'CREDORA' },
        select: { name: true },
        orderBy: { name: 'asc' },
      }).then((items) => items.map((item) => item.name)),
      this.distinctOption('costCenterName', companyId),
      this.prisma.customer.findMany({
        where: { companyId, active: true, holdingName: { not: null } },
        select: { holdingName: true },
        distinct: ['holdingName'],
        orderBy: { holdingName: 'asc' },
      }),
      this.distinctOption('documentOriginName', companyId),
      this.listAccounts(auth),
      this.prisma.holding.findMany({
        where: { companyId, active: true },
        select: { id: true, cnpjRoot: true, legalName: true },
        orderBy: { legalName: 'asc' },
      }),
    ]);

    return {
      customers,
      stores,
      agents,
      documentSpecies,
      categories,
      costCenters,
      holdings: holdings.map((entry) => entry.holdingName).filter((value): value is string => Boolean(value)),
      financialHoldings,
      origins,
      accounts,
      paymentMethods: ['PIX', 'Dinheiro em espécie', 'Cheque', 'Transferência entre bancos', 'Cartão', 'Outros'],
    };
  }

  private async distinctOption(
    field: 'costCenterName' | 'documentOriginName',
    companyId: string,
  ): Promise<string[]> {
    switch (field) {
      case 'costCenterName': {
        const rows = await this.prisma.receivableTitle.findMany({
          where: { companyId, costCenterName: { not: null } },
          select: { costCenterName: true },
          distinct: ['costCenterName'],
          orderBy: { costCenterName: 'asc' },
        });
        return rows.flatMap(({ costCenterName }) => costCenterName ? [costCenterName] : []);
      }
      case 'documentOriginName': {
        const rows = await this.prisma.receivableTitle.findMany({
          where: { companyId, documentOriginName: { not: null } },
          select: { documentOriginName: true },
          distinct: ['documentOriginName'],
          orderBy: { documentOriginName: 'asc' },
        });
        return rows.flatMap(({ documentOriginName }) => documentOriginName ? [documentOriginName] : []);
      }
    }
  }

  async listAccounts(auth: AuthContext) {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { companyId: auth.companyId, active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const ids = accounts.map((account) => account.id);
    const totals = ids.length
      ? await this.prisma.accountMovement.groupBy({
          by: ['accountId'],
          where: { companyId: auth.companyId, accountId: { in: ids } },
          _sum: { amount: true },
        })
      : [];
    const balances = new Map(totals.map((entry) => [entry.accountId, entry._sum.amount?.toFixed(2) ?? '0.00']));
    return accounts.map((account) => ({ ...account, balance: balances.get(account.id) ?? '0.00' }));
  }

  async list(auth: AuthContext, query: ReceivableListQuery) {
    const where: Prisma.ReceivableTitleWhereInput = { companyId: auth.companyId };
    const customerFilters: Prisma.ReceivableTitleWhereInput[] = [];
    if (query.status?.length) where.status = { in: [...query.status] };
    if (query.type) where.type = query.type;
    if (query.store) where.store = { is: { name: { contains: query.store, mode: 'insensitive' } } };
    if (query.agent) where.agent = { is: { name: { contains: query.agent, mode: 'insensitive' } } };
    if (query.documentSpecies) {
      where.documentSpecies = { is: { name: { contains: query.documentSpecies, mode: 'insensitive' } } };
    }
    if (query.category) where.category = { is: { name: { contains: query.category, mode: 'insensitive' } } };
    if (query.costCenter) where.costCenterName = { contains: query.costCenter, mode: 'insensitive' };
    if (query.origin) where.documentOriginName = { contains: query.origin, mode: 'insensitive' };
    if (query.customer) {
      customerFilters.push({
        customer: { is: {
          OR: [
            { name: { contains: query.customer, mode: 'insensitive' } },
            { code: { contains: query.customer, mode: 'insensitive' } },
          ],
        } },
      });
    }
    if (query.holding) {
      customerFilters.push({
        customer: { is: { holdingName: { contains: query.holding, mode: 'insensitive' } } },
      });
    }
    if (customerFilters.length) where.AND = customerFilters;

    const issuedAt = this.dateFilter(query.issuedFrom, query.issuedTo);
    const dueAt = this.dateFilter(query.dueFrom, query.dueTo);
    if (issuedAt) where.issuedAt = issuedAt;
    if (dueAt) where.dueAt = dueAt;
    if (query.paymentFrom || query.paymentTo) {
      where.settlements = {
        some: {
          reversal: null,
          paymentDate: this.dateFilter(query.paymentFrom, query.paymentTo),
        },
      };
    }
    if (query.q) {
      where.OR = [
        { documentNumber: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        { customer: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
        { customer: { is: { code: { contains: query.q, mode: 'insensitive' } } } },
      ];
    }

    const orderBy = this.orderBy(query.sort, query.order);
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await Promise.all([
      this.prisma.receivableTitle.findMany({
        where,
        include: listInclude,
        orderBy,
        skip,
        take: query.pageSize,
      }),
      this.prisma.receivableTitle.count({ where }),
    ]);
    return {
      items: rows.map(mapListTitle),
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    };
  }

  async getById(auth: AuthContext, id: string) {
    const title = await this.prisma.receivableTitle.findFirst({
      where: { id, companyId: auth.companyId },
      include: detailInclude,
    });
    if (!title) throw this.notFound();
    const activeSettlements = title.settlements.filter((entry) => !entry.reversal);
    return {
      ...title,
      storeName: title.store?.name ?? null,
      agentName: title.agent?.name ?? null,
      agentPersonType: title.agent?.personType ?? null,
      categoryName: title.category.name,
      documentSpeciesName: title.documentSpecies?.name ?? null,
      issuedAt: dateString(title.issuedAt),
      competenceAt: dateString(title.competenceAt),
      dueAt: dateString(title.dueAt),
      lastSettlementAt: dateString(title.lastSettlementAt),
      nominalAmount: title.nominalAmount.toFixed(2),
      outstandingBalance: outstandingBalance(title.nominalAmount, activeSettlements).toFixed(2),
      settlements: title.settlements.map((entry) => ({
        ...entry,
        paymentDate: dateString(entry.paymentDate),
        amount: entry.amount.toFixed(2),
        remainingAfter: entry.remainingAfter.toFixed(2),
      })),
    };
  }

  async create(auth: AuthContext, input: ReceivableTitleInput) {
    try {
      const id = await this.prisma.$transaction(async (transaction) => {
        const customer = await transaction.customer.upsert({
          where: { companyId_code: { companyId: auth.companyId, code: input.customerCode } },
          create: {
            companyId: auth.companyId,
            code: input.customerCode,
            name: input.customerName,
            personType: input.customerPersonType,
            taxDocument: input.customerTaxDocument,
            holdingName: input.holdingName,
          },
          update: {
            name: input.customerName,
            personType: input.customerPersonType,
            taxDocument: input.customerTaxDocument,
            holdingName: input.holdingName,
            active: true,
          },
          select: { id: true },
        });
        const references = await this.resolveTitleReferences(transaction, auth.companyId, input);
        const title = await transaction.receivableTitle.create({
          data: {
            companyId: auth.companyId,
            documentNumber: input.documentNumber,
            activeDocumentKey: documentKey(input.documentNumber),
            description: input.description,
            type: input.type,
            issuedAt: asDate(input.issuedAt),
            competenceAt: asDate(input.competenceAt),
            dueAt: asDate(input.dueAt),
            nominalAmount: new Prisma.Decimal(input.nominalAmount),
            customerId: customer.id,
            ...references,
            costCenterName: input.costCenterName,
            documentOriginName: input.documentOriginName,
            ourNumber: input.ourNumber,
            notes: input.notes,
            createdById: auth.userId,
            updatedById: auth.userId,
          },
          select: { id: true },
        });
        await this.audit(transaction, auth, 'RECEIVABLE_CREATED', 'ReceivableTitle', title.id, {
          documentNumber: input.documentNumber,
          nominalAmount: input.nominalAmount,
          customerCode: input.customerCode,
        });
        return title.id;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return this.getById(auth, id);
    } catch (error) {
      this.throwForConflict(error, 'Já existe um título ativo com esse documento ou código de cliente.');
    }
  }

  async update(auth: AuthContext, id: string, input: ReceivableTitleInput) {
    try {
      const updatedId = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.receivableTitle.findFirst({
          where: { id, companyId: auth.companyId },
          include: { _count: { select: { settlements: true } } },
        });
        if (!current) throw this.notFound();
        if (current.status !== 'OPEN' || current._count.settlements > 0) {
          throw new ConflictException({
            code: 'RECEIVABLE_NOT_EDITABLE',
            message: 'Somente títulos abertos e sem recebimentos podem ser editados.',
          });
        }
        const customer = await transaction.customer.upsert({
          where: { companyId_code: { companyId: auth.companyId, code: input.customerCode } },
          create: {
            companyId: auth.companyId,
            code: input.customerCode,
            name: input.customerName,
            personType: input.customerPersonType,
            taxDocument: input.customerTaxDocument,
            holdingName: input.holdingName,
          },
          update: {
            name: input.customerName,
            personType: input.customerPersonType,
            taxDocument: input.customerTaxDocument,
            holdingName: input.holdingName,
            active: true,
          },
          select: { id: true },
        });
        const references = await this.resolveTitleReferences(transaction, auth.companyId, input);
        const updated = await transaction.receivableTitle.update({
          where: { id: current.id },
          data: {
            documentNumber: input.documentNumber,
            activeDocumentKey: documentKey(input.documentNumber),
            description: input.description,
            type: input.type,
            issuedAt: asDate(input.issuedAt),
            competenceAt: asDate(input.competenceAt),
            dueAt: asDate(input.dueAt),
            nominalAmount: new Prisma.Decimal(input.nominalAmount),
            customerId: customer.id,
            ...references,
            costCenterName: input.costCenterName,
            documentOriginName: input.documentOriginName,
            ourNumber: input.ourNumber,
            notes: input.notes,
            updatedById: auth.userId,
          },
          select: { id: true },
        });
        await this.audit(transaction, auth, 'RECEIVABLE_UPDATED', 'ReceivableTitle', updated.id, {
          documentNumber: input.documentNumber,
          nominalAmount: input.nominalAmount,
          customerCode: input.customerCode,
        });
        return updated.id;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return this.getById(auth, updatedId);
    } catch (error) {
      this.throwForConflict(error, 'Já existe um título ativo com esse documento ou código de cliente.');
    }
  }

  async receive(auth: AuthContext, titleId: string, input: ReceivableSettlementInput) {
    try {
      const receivedTitleId = await this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.receivableSettlement.findUnique({
          where: { companyId_idempotencyKey: { companyId: auth.companyId, idempotencyKey: input.idempotencyKey } },
        });
        if (existing) {
          if (existing.titleId !== titleId || existing.accountId !== input.accountId || !this.sameReceipt(existing, input)) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'A chave já foi utilizada com dados diferentes.',
            });
          }
          return existing.titleId;
        }

        const title = await transaction.receivableTitle.findFirst({
          where: { id: titleId, companyId: auth.companyId, status: { in: ['OPEN', 'PARTIALLY_SETTLED'] } },
        });
        if (!title) throw new ConflictException({
          code: 'RECEIVABLE_NOT_SETTLEABLE',
          message: 'Título não encontrado nesta empresa ou não está aberto para recebimento.',
        });
        const account = await transaction.financialAccount.findFirst({
          where: { id: input.accountId, companyId: auth.companyId, active: true },
          select: { id: true },
        });
        if (!account) throw new NotFoundException({
          code: 'FINANCIAL_ACCOUNT_NOT_FOUND',
          message: 'Conta financeira ativa não encontrada nesta empresa.',
        });

        const snapshot = await this.balanceSnapshot(transaction, auth.companyId, title.id, title.nominalAmount);
        const remaining = snapshot.balance.minus(input.amount);
        if (remaining.isNegative()) throw new BadRequestException({
          code: 'RECEIPT_EXCEEDS_BALANCE',
          message: 'O valor recebido excede o saldo pendente do título.',
        });

        const receipt = await transaction.receivableSettlement.create({
          data: {
            companyId: auth.companyId,
            titleId: title.id,
            accountId: account.id,
            paymentDate: asDate(input.paymentDate),
            paymentMethod: input.paymentMethod,
            amount: new Prisma.Decimal(input.amount),
            remainingAfter: remaining,
            idempotencyKey: input.idempotencyKey,
            createdById: auth.userId,
          },
        });
        await transaction.accountMovement.create({
          data: {
            companyId: auth.companyId,
            accountId: account.id,
            type: 'RECEIVABLE_SETTLEMENT',
            amount: new Prisma.Decimal(input.amount),
            movementDate: asDate(input.paymentDate),
            sourceId: receipt.id,
            idempotencyKey: input.idempotencyKey,
            createdById: auth.userId,
          },
        });
        const status = remaining.isZero() ? 'SETTLED' : 'PARTIALLY_SETTLED';
        await transaction.receivableTitle.update({
          where: { id: title.id },
          data: { status, lastSettlementAt: asDate(input.paymentDate), updatedById: auth.userId },
        });
        await this.audit(transaction, auth, 'RECEIVABLE_RECEIVED', 'ReceivableSettlement', receipt.id, {
          titleId: title.id,
          previousBalance: snapshot.balance.toFixed(2),
          remainingBalance: remaining.toFixed(2),
          amount: input.amount,
          accountId: account.id,
          paymentDate: input.paymentDate,
          paymentMethod: input.paymentMethod,
        });
        return title.id;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return this.getById(auth, receivedTitleId);
    } catch (error) {
      this.throwForConflict(error, 'O recebimento não pôde ser concluído por conflito de dados.');
    }
  }

  async cancel(auth: AuthContext, id: string, input: ReceivableCancelInput) {
    return this.prisma.$transaction(async (transaction) => {
      const title = await transaction.receivableTitle.findFirst({ where: { id, companyId: auth.companyId } });
      if (!title) throw this.notFound();
      if (title.status !== 'OPEN') throw new ConflictException({
        code: 'RECEIVABLE_NOT_CANCELLABLE',
        message: 'Somente títulos abertos podem ser cancelados.',
      });
      const canceled = await transaction.receivableTitle.update({
        where: { id },
        data: { status: 'CANCELED', activeDocumentKey: null, updatedById: auth.userId },
      });
      await this.audit(transaction, auth, 'RECEIVABLE_CANCELED', 'ReceivableTitle', id, {
        reason: input.reason,
        previousStatus: title.status,
      });
      return { id: canceled.id, status: canceled.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async renegotiate(auth: AuthContext, id: string, input: ReceivableRenegotiationInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const title = await transaction.receivableTitle.findFirst({
          where: { id, companyId: auth.companyId, status: 'OPEN' },
        });
        if (!title) throw new ConflictException({
          code: 'RECEIVABLE_NOT_RENEGOTIABLE',
          message: 'Somente títulos abertos podem ser renegociados.',
        });
        await transaction.receivableTitle.update({
          where: { id },
          data: { status: 'RENEGOTIATED', activeDocumentKey: null, updatedById: auth.userId },
        });
        const replacement = await transaction.receivableTitle.create({
          data: {
            companyId: auth.companyId,
            documentNumber: title.documentNumber,
            activeDocumentKey: documentKey(title.documentNumber),
            description: title.description,
            type: title.type,
            issuedAt: title.issuedAt,
            competenceAt: title.competenceAt,
            dueAt: asDate(input.dueAt),
            nominalAmount: new Prisma.Decimal(input.nominalAmount),
            customerId: title.customerId,
            storeId: title.storeId,
            agentId: title.agentId,
            categoryId: title.categoryId,
            documentSpeciesId: title.documentSpeciesId,
            costCenterName: title.costCenterName,
            documentOriginName: title.documentOriginName,
            ourNumber: title.ourNumber,
            notes: title.notes,
            replacesTitleId: title.id,
            createdById: auth.userId,
            updatedById: auth.userId,
          },
          select: { id: true, documentNumber: true, status: true, nominalAmount: true },
        });
        await this.audit(transaction, auth, 'RECEIVABLE_RENEGOTIATED', 'ReceivableTitle', title.id, {
          reason: input.reason,
          replacementTitleId: replacement.id,
          replacementAmount: input.nominalAmount,
          replacementDueAt: input.dueAt,
        });
        return {
          ...replacement,
          nominalAmount: replacement.nominalAmount.toFixed(2),
          outstandingBalance: replacement.nominalAmount.toFixed(2),
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForConflict(error, 'Já existe um título ativo com esse documento.');
    }
  }

  async reverseSettlement(auth: AuthContext, settlementId: string, input: ReceivableReversalInput) {
    try {
      const titleId = await this.prisma.$transaction(async (transaction) => {
        const duplicate = await transaction.receivableReversal.findUnique({
          where: { companyId_idempotencyKey: { companyId: auth.companyId, idempotencyKey: input.idempotencyKey } },
        });
        if (duplicate) {
          if (duplicate.settlementId !== settlementId || duplicate.reason !== input.reason) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'A chave já foi utilizada com dados diferentes.',
            });
          }
          const previous = await transaction.receivableSettlement.findFirst({
            where: { id: settlementId, companyId: auth.companyId },
            select: { titleId: true },
          });
          if (!previous) throw this.notFound();
          return previous.titleId;
        }
        const receipt = await transaction.receivableSettlement.findFirst({
          where: { id: settlementId, companyId: auth.companyId },
          include: { reversal: true },
        });
        if (!receipt) throw new NotFoundException({
          code: 'RECEIVABLE_SETTLEMENT_NOT_FOUND',
          message: 'Recebimento não encontrado.',
        });
        if (receipt.reversal) throw new ConflictException({
          code: 'RECEIVABLE_SETTLEMENT_ALREADY_REVERSED',
          message: 'Este recebimento já foi estornado.',
        });

        const reversal = await transaction.receivableReversal.create({
          data: {
            companyId: auth.companyId,
            settlementId: receipt.id,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            createdById: auth.userId,
          },
        });
        await transaction.accountMovement.create({
          data: {
            companyId: auth.companyId,
            accountId: receipt.accountId,
            type: 'RECEIVABLE_REVERSAL',
            amount: receipt.amount.negated(),
            movementDate: asDate(todayIso()),
            sourceId: reversal.id,
            idempotencyKey: input.idempotencyKey,
            createdById: auth.userId,
          },
        });

        const title = await transaction.receivableTitle.findFirstOrThrow({
          where: { id: receipt.titleId, companyId: auth.companyId },
        });
        const snapshot = await this.balanceSnapshot(transaction, auth.companyId, title.id, title.nominalAmount);
        const status = snapshot.activeReceiptCount === 0
          ? 'OPEN'
          : snapshot.balance.isZero()
            ? 'SETTLED'
            : 'PARTIALLY_SETTLED';
        const latest = await transaction.receivableSettlement.findFirst({
          where: { companyId: auth.companyId, titleId: title.id, reversal: null },
          orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
          select: { paymentDate: true },
        });
        await transaction.receivableTitle.update({
          where: { id: title.id },
          data: { status, lastSettlementAt: latest?.paymentDate ?? null, updatedById: auth.userId },
        });
        await this.audit(transaction, auth, 'RECEIVABLE_SETTLEMENT_REVERSED', 'ReceivableReversal', reversal.id, {
          titleId: title.id,
          settlementId: receipt.id,
          reason: input.reason,
          amount: receipt.amount.toFixed(2),
          remainingBalance: snapshot.balance.toFixed(2),
          status,
        });
        return title.id;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return this.getById(auth, titleId);
    } catch (error) {
      this.throwForConflict(error, 'O estorno não pôde ser concluído por conflito de dados.');
    }
  }

  private async resolveTitleReferences(
    transaction: Prisma.TransactionClient,
    companyId: string,
    input: ReceivableTitleInput,
  ) {
    const store = await transaction.store.findFirst({
      where: { companyId, name: input.storeName, active: true, holdingId: { not: null } },
      select: { id: true },
    });
    if (!store) {
      throw new BadRequestException({
        code: 'STORE_NOT_FOUND',
        message: 'Selecione uma Loja ativa vinculada a uma Holding.',
      });
    }

    const category = await transaction.financialCategory.upsert({
      where: { companyId_name_nature: { companyId, name: input.categoryName, nature: 'CREDORA' } },
      create: { companyId, name: input.categoryName, nature: 'CREDORA' },
      update: { active: true },
      select: { id: true },
    });
    const agent = input.agentName
      ? await transaction.agent.upsert({
          where: { companyId_name: { companyId, name: input.agentName } },
          create: {
            companyId,
            name: input.agentName,
            personType: input.agentPersonType,
          },
          update: {
            active: true,
            personType: input.agentPersonType,
          },
          select: { id: true },
        })
      : null;
    const documentSpecies = input.documentSpeciesName
      ? await transaction.documentSpecies.upsert({
          where: { companyId_name: { companyId, name: input.documentSpeciesName } },
          create: { companyId, name: input.documentSpeciesName },
          update: { active: true },
          select: { id: true },
        })
      : null;

    return {
      storeId: store.id,
      agentId: agent?.id ?? null,
      categoryId: category.id,
      documentSpeciesId: documentSpecies?.id ?? null,
    };
  }

  private dateFilter(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
    if (!from && !to) return undefined;
    return {
      ...(from ? { gte: asDate(from) } : {}),
      ...(to ? { lte: asDate(to) } : {}),
    };
  }

  private orderBy(sort: ReceivableListQuery['sort'], order: ReceivableListQuery['order']): Prisma.ReceivableTitleOrderByWithRelationInput {
    switch (sort) {
      case 'ISSUE_DATE': return { issuedAt: order };
      case 'CLIENT_CODE': return { customer: { code: order } };
      case 'CLIENT_NAME': return { customer: { name: order } };
      case 'PAYMENT_DATE': return { lastSettlementAt: order };
      case 'AMOUNT': return { nominalAmount: order };
      default: return { dueAt: order };
    }
  }

  private async balanceSnapshot(
    transaction: Prisma.TransactionClient,
    companyId: string,
    titleId: string,
    nominal: Prisma.Decimal,
  ) {
    const aggregate = await transaction.receivableSettlement.aggregate({
      where: { companyId, titleId, reversal: null },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return {
      balance: new Decimal(nominal.toString()).minus(aggregate._sum.amount?.toString() ?? '0'),
      activeReceiptCount: aggregate._count._all,
    };
  }

  private sameReceipt(
    existing: { paymentDate: Date; paymentMethod: string; amount: Prisma.Decimal },
    input: ReceivableSettlementInput,
  ): boolean {
    return existing.paymentDate.toISOString().slice(0, 10) === input.paymentDate
      && existing.paymentMethod === input.paymentMethod
      && existing.amount.toFixed(2) === amount(input.amount);
  }

  private async audit(
    transaction: Prisma.TransactionClient,
    auth: AuthContext,
    action: string,
    entity: string,
    entityId: string,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    await transaction.auditLog.create({
      data: { companyId: auth.companyId, actorId: auth.userId, action, entity, entityId, metadata },
    });
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      code: 'RECEIVABLE_NOT_FOUND',
      message: 'Título não encontrado nesta empresa.',
    });
  }

  private throwForConflict(error: unknown, message: string): never {
    if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) {
      throw error;
    }
    if (isPrismaError(error, 'P2002')) {
      throw new ConflictException({ code: 'DUPLICATE_FINANCIAL_OPERATION', message });
    }
    if (isPrismaError(error, 'P2034')) {
      throw new ConflictException({
        code: 'CONCURRENT_FINANCIAL_OPERATION',
        message: 'Outra operação alterou este título simultaneamente. Atualize os dados e tente novamente.',
      });
    }
    throw error;
  }
}
