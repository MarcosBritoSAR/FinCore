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
import {
  calculateOutstandingBalance,
  calculateSettlementBalance,
  type SettlementAmounts,
} from './payables.calculations';
import type {
  FinancialAccountInput,
  PayableCancelInput,
  PayableCatalogInput,
  PayableListQuery,
  PayableRenegotiationInput,
  PayableReversalInput,
  PayableSettlementInput,
  PayableTitleInput,
  HoldingInput,
  StoreInput,
} from './payables.dto';

const payableListInclude = {
  supplier: { select: { id: true, name: true } },
  store: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true, personType: true } },
  category: { select: { id: true, name: true } },
  documentSpecies: { select: { id: true, name: true } },
  origin: { select: { id: true, name: true } },
  settlements: {
    where: { reversal: null },
    select: {
      amount: true,
      additions: true,
      fine: true,
      interest: true,
      discount: true,
      remainingAfter: true,
    },
  },
} satisfies Prisma.PayableTitleInclude;

const payableDetailInclude = {
  supplier: { select: { id: true, name: true } },
  store: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true, personType: true } },
  category: { select: { id: true, name: true } },
  documentSpecies: { select: { id: true, name: true } },
  origin: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  settlements: {
    orderBy: { paymentDate: 'desc' },
    include: {
      account: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      reversal: {
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
        },
      },
    },
  },
} satisfies Prisma.PayableTitleInclude;

type PayableTitleRow = Prisma.PayableTitleGetPayload<{ include: typeof payableListInclude }>;
type PayableTitleDetail = Prisma.PayableTitleGetPayload<{ include: typeof payableDetailInclude }>;

function asDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatAmount(value: Decimal.Value): string {
  return new Decimal(value).toFixed(2);
}

function normalizedDocumentKey(value: string): string {
  return value.normalize('NFKC').trim().toLocaleUpperCase('pt-BR');
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code
  );
}

function toSettlementAmounts(
  settlements: readonly {
    amount: Prisma.Decimal;
    additions: Prisma.Decimal;
    fine: Prisma.Decimal;
    interest: Prisma.Decimal;
    discount: Prisma.Decimal;
  }[],
): SettlementAmounts[] {
  return settlements.map((settlement) => ({
    amount: settlement.amount.toString(),
    additions: settlement.additions.toString(),
    fine: settlement.fine.toString(),
    interest: settlement.interest.toString(),
    discount: settlement.discount.toString(),
  }));
}

function mapTitleRow(title: PayableTitleRow) {
  const { settlements, ...data } = title;
  const outstandingBalance = calculateOutstandingBalance(
    title.nominalAmount.toString(),
    toSettlementAmounts(settlements),
  );

  return {
    ...data,
    nominalAmount: title.nominalAmount.toFixed(2),
    outstandingBalance: outstandingBalance.toFixed(2),
    hasPartialSettlement: settlements.some((settlement) =>
      new Decimal(settlement.remainingAfter.toString()).gt(0),
    ),
  };
}

function getDateFilter(from?: string, to?: string): Prisma.DateTimeFilter<'PayableTitle'> | undefined {
  if (!from && !to) {
    return undefined;
  }

  return {
    ...(from ? { gte: asDate(from) } : {}),
    ...(to ? { lte: asDate(to) } : {}),
  };
}

@Injectable()
export class PayablesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listOptions(auth: AuthContext) {
    const [suppliers, stores, agents, categories, documentSpecies, origins, accounts, holdings] =
      await Promise.all([
        this.prisma.supplier.findMany({
          where: { companyId: auth.companyId, active: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.store.findMany({
          where: { companyId: auth.companyId, active: true, holdingId: { not: null } },
          select: { id: true, name: true, holdingId: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.agent.findMany({
          where: { companyId: auth.companyId, active: true },
          select: { id: true, name: true, personType: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.financialCategory.findMany({
          where: { companyId: auth.companyId, active: true, nature: 'DEVEDORA' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.documentSpecies.findMany({
          where: { companyId: auth.companyId, active: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.payableOrigin.findMany({
          where: { companyId: auth.companyId, active: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.listAccounts(auth),
        this.prisma.holding.findMany({
          where: { companyId: auth.companyId, active: true },
          select: { id: true, cnpjRoot: true, legalName: true },
          orderBy: { legalName: 'asc' },
        }),
      ]);

    return {
      suppliers,
      stores,
      agents,
      categories,
      documentSpecies,
      origins,
      accounts,
      holdings,
      paymentMethods: ['Cheque', 'Dinheiro em espécie', 'PIX', 'Transferência entre bancos', 'Outros'],
    };
  }

  async createHolding(auth: AuthContext, input: HoldingInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const holding = await transaction.holding.create({
          data: {
            companyId: auth.companyId,
            cnpjRoot: input.cnpjRoot,
            legalName: input.legalName,
            taxRegime: input.taxRegime,
          },
        });
        await this.audit(transaction, auth, 'HOLDING_CREATED', 'Holding', holding.id, {
          cnpjRoot: holding.cnpjRoot,
          legalName: holding.legalName,
          taxRegime: holding.taxRegime,
        });
        return holding;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForDatabaseConflict(error, 'A Holding não pôde ser cadastrada.');
    }
  }

  async createStore(auth: AuthContext, input: StoreInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        let holdingId = input.holdingId;
        if (!holdingId) {
          if (!input.cnpjRoot || !input.legalName) {
            throw new BadRequestException({
              code: 'HOLDING_REQUIRED',
              message: 'Informe os dados da Holding para cadastrar a Loja.',
            });
          }
          const createdHolding = await transaction.holding.create({
            data: {
              companyId: auth.companyId,
              cnpjRoot: input.cnpjRoot,
              legalName: input.legalName,
            },
          });
          holdingId = createdHolding.id;
          await this.audit(transaction, auth, 'HOLDING_CREATED', 'Holding', createdHolding.id, {
            cnpjRoot: createdHolding.cnpjRoot,
            legalName: createdHolding.legalName,
            taxRegime: createdHolding.taxRegime,
          });
        }
        const holding = await transaction.holding.findFirst({
          where: { id: holdingId, companyId: auth.companyId, active: true },
          select: { id: true },
        });
        if (!holding) {
          throw new NotFoundException({
            code: 'HOLDING_NOT_FOUND',
            message: 'Holding ativa não encontrada nesta empresa.',
          });
        }
        const store = await transaction.store.create({
          data: {
            companyId: auth.companyId,
            holdingId: holding.id,
            name: input.name,
          },
        });
        await this.audit(transaction, auth, 'STORE_CREATED', 'Store', store.id, {
          name: store.name,
          holdingId: holding.id,
        });
        return store;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe uma Loja com esse nome.');
    }
  }

  async createSupplier(auth: AuthContext, input: PayableCatalogInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const supplier = await transaction.supplier.create({
          data: { companyId: auth.companyId, name: input.name },
          select: { id: true, name: true },
        });
        await this.audit(transaction, auth, 'PAYABLE_SUPPLIER_CREATED', 'Supplier', supplier.id, {
          name: supplier.name,
        });
        return supplier;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe um fornecedor com esse nome.');
    }
  }

  async createCategory(auth: AuthContext, input: PayableCatalogInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const category = await transaction.financialCategory.create({
          data: { companyId: auth.companyId, name: input.name, nature: 'DEVEDORA' },
          select: { id: true, name: true },
        });
        await this.audit(transaction, auth, 'PAYABLE_CATEGORY_CREATED', 'FinancialCategory', category.id, {
          name: category.name,
          nature: 'DEVEDORA',
        });
        return category;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe uma categoria de despesa com esse nome.');
    }
  }

  async createDocumentSpecies(auth: AuthContext, input: PayableCatalogInput) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const documentSpecies = await transaction.documentSpecies.create({
          data: { companyId: auth.companyId, name: input.name },
          select: { id: true, name: true },
        });
        await this.audit(transaction, auth, 'PAYABLE_DOCUMENT_SPECIES_CREATED', 'DocumentSpecies', documentSpecies.id, {
          name: documentSpecies.name,
        });
        return documentSpecies;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe uma espécie de documento com esse nome.');
    }
  }

  async listAccounts(auth: AuthContext) {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { companyId: auth.companyId, active: true },
      select: { id: true, name: true, openingDate: true },
      orderBy: { name: 'asc' },
    });

    const accountIds = accounts.map((account) => account.id);
    const movementTotals = accountIds.length
      ? await this.prisma.accountMovement.groupBy({
          by: ['accountId'],
          where: { companyId: auth.companyId, accountId: { in: accountIds } },
          _sum: { amount: true },
        })
      : [];
    const balances = new Map(
      movementTotals.map((item) => [item.accountId, item._sum.amount?.toString() ?? '0.00']),
    );

    return accounts.map((account) => ({
      ...account,
      balance: formatAmount(balances.get(account.id) ?? '0'),
    }));
  }

  async listAccountMovements(auth: AuthContext, accountId: string) {
    const account = await this.prisma.financialAccount.findFirst({
      where: { id: accountId, companyId: auth.companyId },
      select: { id: true, name: true },
    });

    if (!account) {
      throw new NotFoundException({ code: 'FINANCIAL_ACCOUNT_NOT_FOUND', message: 'Conta financeira não encontrada.' });
    }

    const movements = await this.prisma.accountMovement.findMany({
      where: { companyId: auth.companyId, accountId },
      include: { createdBy: { select: { id: true, name: true } } },
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
    });

    return {
      account,
      movements: movements.map((movement) => ({
        ...movement,
        amount: movement.amount.toFixed(2),
      })),
    };
  }

  async createFinancialAccount(auth: AuthContext, input: FinancialAccountInput) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const account = await transaction.financialAccount.create({
            data: {
              companyId: auth.companyId,
              name: input.name,
              openingDate: asDate(input.openingDate),
            },
          });
          const openingMovement = await transaction.accountMovement.create({
            data: {
              companyId: auth.companyId,
              accountId: account.id,
              type: 'OPENING_BALANCE',
              amount: new Prisma.Decimal(input.openingBalance),
              movementDate: asDate(input.openingDate),
              sourceId: account.id,
              createdById: auth.userId,
            },
          });
          await this.audit(transaction, auth, 'FINANCIAL_ACCOUNT_CREATED', 'FinancialAccount', account.id, {
            name: account.name,
            openingBalance: input.openingBalance,
            openingMovementId: openingMovement.id,
          });

          return {
            ...account,
            balance: openingMovement.amount.toFixed(2),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe uma conta financeira com esse nome.');
    }
  }

  async list(auth: AuthContext, query: PayableListQuery) {
    const where: Prisma.PayableTitleWhereInput = { companyId: auth.companyId };

    if (query.status?.length) {
      where.status = { in: [...query.status] };
    }
    if (query.type) {
      where.type = query.type;
    }
    if (query.minAmount || query.maxAmount) {
      where.nominalAmount = {
        ...(query.minAmount ? { gte: new Prisma.Decimal(query.minAmount) } : {}),
        ...(query.maxAmount ? { lte: new Prisma.Decimal(query.maxAmount) } : {}),
      };
    }
    if (query.nfAccessKey) {
      where.nfAccessKey = query.nfAccessKey;
    }
    if (query.supplier) {
      where.supplier = { is: { name: { contains: query.supplier, mode: 'insensitive' } } };
    }
    if (query.store) {
      where.store = { is: { name: { contains: query.store, mode: 'insensitive' } } };
    }
    if (query.supplierIds?.length) {
      where.supplierId = { in: query.supplierIds };
    }
    if (query.storeIds?.length) {
      where.storeId = { in: query.storeIds };
    }
    if (query.documentSpecies) {
      where.documentSpecies = {
        is: { name: { contains: query.documentSpecies, mode: 'insensitive' } },
      };
    }
    if (query.origin) {
      where.origin = { is: { name: { contains: query.origin, mode: 'insensitive' } } };
    }

    const issuedAt = getDateFilter(query.issuedFrom, query.issuedTo);
    const competenceAt = getDateFilter(query.competenceFrom, query.competenceTo);
    const dueAt = getDateFilter(query.dueFrom, query.dueTo);
    if (issuedAt) where.issuedAt = issuedAt;
    if (competenceAt) where.competenceAt = competenceAt;
    if (dueAt) where.dueAt = dueAt;
    if (query.settlementFrom || query.settlementTo) {
      where.settlements = {
        some: {
          reversal: null,
          paymentDate: {
            ...(query.settlementFrom ? { gte: asDate(query.settlementFrom) } : {}),
            ...(query.settlementTo ? { lte: asDate(query.settlementTo) } : {}),
          },
        },
      };
    }
    if (query.q) {
      where.OR = [
        { documentNumber: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        { supplier: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
        { category: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
        { store: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
      ];
    }

    const orderBy: Prisma.PayableTitleOrderByWithRelationInput = this.orderBy(query.sort, query.order);
    const skip = (query.page - 1) * query.pageSize;
    const [rows, total] = await Promise.all([
      this.prisma.payableTitle.findMany({
        where,
        include: payableListInclude,
        orderBy,
        skip,
        take: query.pageSize,
      }),
      this.prisma.payableTitle.count({ where }),
    ]);

    return {
      items: rows.map(mapTitleRow),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async getById(auth: AuthContext, titleId: string) {
    const title = await this.prisma.payableTitle.findFirst({
      where: { id: titleId, companyId: auth.companyId },
      include: payableDetailInclude,
    });

    if (!title) {
      throw this.titleNotFound();
    }

    const activeSettlements = title.settlements.filter((settlement) => !settlement.reversal);
    const outstandingBalance = calculateOutstandingBalance(
      title.nominalAmount.toString(),
      toSettlementAmounts(activeSettlements),
    );

    return {
      ...title,
      nominalAmount: title.nominalAmount.toFixed(2),
      outstandingBalance: outstandingBalance.toFixed(2),
      hasPartialSettlement: activeSettlements.some((settlement) =>
        new Decimal(settlement.remainingAfter.toString()).gt(0),
      ),
      settlements: title.settlements.map((settlement) => ({
        ...settlement,
        amount: settlement.amount.toFixed(2),
        additions: settlement.additions.toFixed(2),
        fine: settlement.fine.toFixed(2),
        interest: settlement.interest.toFixed(2),
        discount: settlement.discount.toFixed(2),
        remainingAfter: settlement.remainingAfter.toFixed(2),
      })),
    };
  }

  async create(auth: AuthContext, input: PayableTitleInput) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const references = await this.resolveCatalogs(transaction, auth.companyId, input);
          const title = await transaction.payableTitle.create({
            data: {
              companyId: auth.companyId,
              documentNumber: input.documentNumber,
              activeDocumentKey: normalizedDocumentKey(input.documentNumber),
              description: input.description,
              type: input.type,
              issuedAt: asDate(input.issuedAt),
              competenceAt: asDate(input.competenceAt),
              dueAt: asDate(input.dueAt),
              nominalAmount: new Prisma.Decimal(input.nominalAmount),
              nfAccessKey: input.nfAccessKey,
              ...references,
              createdById: auth.userId,
              updatedById: auth.userId,
            },
            include: payableDetailInclude,
          });
          await this.audit(transaction, auth, 'PAYABLE_CREATED', 'PayableTitle', title.id, {
            documentNumber: title.documentNumber,
            nominalAmount: input.nominalAmount,
            status: title.status,
          });

          return {
            ...title,
            nominalAmount: title.nominalAmount.toFixed(2),
            outstandingBalance: title.nominalAmount.toFixed(2),
            hasPartialSettlement: false,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe um título ativo com esse número de documento.');
    }
  }

  async update(auth: AuthContext, titleId: string, input: PayableTitleInput) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const current = await transaction.payableTitle.findFirst({
            where: { id: titleId, companyId: auth.companyId },
            include: { _count: { select: { settlements: true } } },
          });

          if (!current) throw this.titleNotFound();
          if (current.status !== 'OPEN' || current._count.settlements > 0) {
            throw new ConflictException({
              code: 'PAYABLE_NOT_EDITABLE',
              message: 'Um título com liquidações ou situação diferente de aberto não pode ser editado.',
            });
          }

          const references = await this.resolveCatalogs(transaction, auth.companyId, input);
          const updated = await transaction.payableTitle.update({
            where: { id: current.id },
            data: {
              documentNumber: input.documentNumber,
              activeDocumentKey: normalizedDocumentKey(input.documentNumber),
              description: input.description,
              type: input.type,
              issuedAt: asDate(input.issuedAt),
              competenceAt: asDate(input.competenceAt),
              dueAt: asDate(input.dueAt),
              nominalAmount: new Prisma.Decimal(input.nominalAmount),
              nfAccessKey: input.nfAccessKey,
              ...references,
              updatedById: auth.userId,
            },
            include: payableDetailInclude,
          });
          await this.audit(transaction, auth, 'PAYABLE_UPDATED', 'PayableTitle', updated.id, {
            previous: {
              documentNumber: current.documentNumber,
              description: current.description,
              type: current.type,
              issuedAt: current.issuedAt.toISOString(),
              competenceAt: current.competenceAt.toISOString(),
              dueAt: current.dueAt.toISOString(),
              nominalAmount: current.nominalAmount.toFixed(2),
              nfAccessKey: current.nfAccessKey,
            },
            next: {
              documentNumber: updated.documentNumber,
              description: updated.description,
              type: updated.type,
              issuedAt: input.issuedAt,
              competenceAt: input.competenceAt,
              dueAt: input.dueAt,
              nominalAmount: input.nominalAmount,
              nfAccessKey: input.nfAccessKey ?? null,
              supplierName: input.supplierName,
              storeName: input.storeName ?? null,
              categoryName: input.categoryName,
              documentSpeciesName: input.documentSpeciesName ?? null,
              originName: input.originName ?? null,
            },
          });

          return {
            ...updated,
            nominalAmount: updated.nominalAmount.toFixed(2),
            outstandingBalance: updated.nominalAmount.toFixed(2),
            hasPartialSettlement: false,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe um título ativo com esse número de documento.');
    }
  }

  async settle(
    auth: AuthContext,
    titleId: string,
    input: PayableSettlementInput,
  ) {
    try {
      const settledTitleId = await this.prisma.$transaction(
        async (transaction) => {
          const existing = await transaction.payableSettlement.findUnique({
            where: {
              companyId_idempotencyKey: {
                companyId: auth.companyId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });
          if (existing) {
            if (
              existing.titleId !== titleId ||
              existing.accountId !== input.accountId ||
              !this.sameSettlement(existing, input)
            ) {
              throw new ConflictException({
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'A chave de operação já foi usada com dados diferentes.',
              });
            }

            return existing.titleId;
          }

          const title = await transaction.payableTitle.findFirst({
            where: {
              id: titleId,
              companyId: auth.companyId,
              status: { in: ['OPEN', 'PARTIALLY_SETTLED'] },
            },
          });
          if (!title) throw this.titleNotFoundOrNotSettleable();

          const account = await transaction.financialAccount.findFirst({
            where: { id: input.accountId, companyId: auth.companyId, active: true },
            select: { id: true },
          });
          if (!account) {
            throw new NotFoundException({
              code: 'FINANCIAL_ACCOUNT_NOT_FOUND',
              message: 'Conta financeira ativa não encontrada nesta empresa.',
            });
          }

          const before = await this.balanceSnapshot(transaction, auth.companyId, title.id, title.nominalAmount);
          const settlementValues = this.settlementAmounts(input);
          const remaining = calculateSettlementBalance(before.balance, settlementValues);
          if (remaining.isNegative()) {
            throw new BadRequestException({
              code: 'SETTLEMENT_EXCEEDS_BALANCE',
              message: 'O valor da liquidação excede o saldo do título após os ajustes.',
            });
          }

          const settlement = await transaction.payableSettlement.create({
            data: {
              companyId: auth.companyId,
              titleId: title.id,
              accountId: account.id,
              paymentDate: asDate(input.paymentDate),
              paymentMethod: input.paymentMethod,
              amount: new Prisma.Decimal(input.amount),
              additions: new Prisma.Decimal(input.additions),
              fine: new Prisma.Decimal(input.fine),
              interest: new Prisma.Decimal(input.interest),
              discount: new Prisma.Decimal(input.discount),
              remainingAfter: remaining,
              idempotencyKey: input.idempotencyKey,
              createdById: auth.userId,
            },
          });
          await transaction.accountMovement.create({
            data: {
              companyId: auth.companyId,
              accountId: account.id,
              type: 'PAYABLE_SETTLEMENT',
              amount: new Prisma.Decimal(input.amount).negated(),
              movementDate: asDate(input.paymentDate),
              sourceId: settlement.id,
              idempotencyKey: input.idempotencyKey,
              createdById: auth.userId,
            },
          });
          const status = remaining.isZero() ? 'SETTLED' : 'PARTIALLY_SETTLED';
          await transaction.payableTitle.update({
            where: { id: title.id },
            data: {
              status,
              lastSettlementAt: asDate(input.paymentDate),
              updatedById: auth.userId,
            },
          });
          await this.audit(transaction, auth, 'PAYABLE_SETTLED', 'PayableSettlement', settlement.id, {
            titleId: title.id,
            previousBalance: before.balance.toFixed(2),
            remainingBalance: remaining.toFixed(2),
            status,
            amount: input.amount,
            additions: input.additions,
            fine: input.fine,
            interest: input.interest,
            discount: input.discount,
            accountId: account.id,
            paymentDate: input.paymentDate,
            paymentMethod: input.paymentMethod,
          });

          return title.id;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.getById(auth, settledTitleId);
    } catch (error) {
      this.throwForDatabaseConflict(error, 'A liquidação não pôde ser concluída por conflito de dados.');
    }
  }

  async cancel(auth: AuthContext, titleId: string, input: PayableCancelInput) {
    return this.prisma.$transaction(
      async (transaction) => {
        const title = await transaction.payableTitle.findFirst({
          where: { id: titleId, companyId: auth.companyId },
        });
        if (!title) throw this.titleNotFound();
        if (title.status !== 'OPEN') {
          throw new ConflictException({
            code: 'PAYABLE_NOT_CANCELLABLE',
            message: 'Somente títulos em aberto podem ser cancelados.',
          });
        }

        const canceled = await transaction.payableTitle.update({
          where: { id: title.id },
          data: { status: 'CANCELED', activeDocumentKey: null, updatedById: auth.userId },
        });
        await this.audit(transaction, auth, 'PAYABLE_CANCELED', 'PayableTitle', title.id, {
          reason: input.reason,
          previousStatus: title.status,
          status: canceled.status,
        });

        return { id: canceled.id, status: canceled.status };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async renegotiate(auth: AuthContext, titleId: string, input: PayableRenegotiationInput) {
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const title = await transaction.payableTitle.findFirst({
            where: {
              id: titleId,
              companyId: auth.companyId,
              status: 'OPEN',
            },
            include: payableDetailInclude,
          });
          if (!title) throw this.titleNotFoundOrNotRenegotiable();

          const snapshot = await this.balanceSnapshot(
            transaction,
            auth.companyId,
            title.id,
            title.nominalAmount,
          );
          const newAmount = snapshot.balance
            .plus(input.additions)
            .minus(input.discount);
          if (!newAmount.isPositive()) {
            throw new BadRequestException({
              code: 'INVALID_RENEGOTIATED_AMOUNT',
              message: 'O valor do novo título precisa ser maior que zero.',
            });
          }

          await transaction.payableTitle.update({
            where: { id: title.id },
            data: {
              status: 'RENEGOTIATED',
              activeDocumentKey: null,
              updatedById: auth.userId,
            },
          });
          const replacement = await transaction.payableTitle.create({
            data: {
              companyId: auth.companyId,
              documentNumber: title.documentNumber,
              activeDocumentKey: normalizedDocumentKey(title.documentNumber),
              description: title.description,
              type: title.type,
              status: 'OPEN',
              issuedAt: title.issuedAt,
              competenceAt: title.competenceAt,
              dueAt: asDate(input.dueAt),
              nominalAmount: newAmount,
              nfAccessKey: title.nfAccessKey,
              supplierId: title.supplierId,
              storeId: title.storeId,
              agentId: title.agentId,
              categoryId: title.categoryId,
              documentSpeciesId: title.documentSpeciesId,
              originId: title.originId,
              replacesTitleId: title.id,
              createdById: auth.userId,
              updatedById: auth.userId,
            },
          });
          await this.audit(transaction, auth, 'PAYABLE_RENEGOTIATED', 'PayableTitle', title.id, {
            reason: input.reason,
            replacementTitleId: replacement.id,
            previousBalance: snapshot.balance.toFixed(2),
            additions: input.additions,
            discount: input.discount,
            replacementAmount: newAmount.toFixed(2),
            replacementDueAt: input.dueAt,
          });

          return {
            id: replacement.id,
            replacesTitleId: title.id,
            documentNumber: replacement.documentNumber,
            status: replacement.status,
            nominalAmount: replacement.nominalAmount.toFixed(2),
            outstandingBalance: replacement.nominalAmount.toFixed(2),
            dueAt: replacement.dueAt,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwForDatabaseConflict(error, 'Já existe um título ativo com esse número de documento.');
    }
  }

  async reverseSettlement(
    auth: AuthContext,
    settlementId: string,
    input: PayableReversalInput,
  ) {
    try {
      const reversedTitleId = await this.prisma.$transaction(
        async (transaction) => {
          const existingReversal = await transaction.payableReversal.findUnique({
            where: {
              companyId_idempotencyKey: {
                companyId: auth.companyId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });
          if (existingReversal) {
            if (existingReversal.settlementId !== settlementId || existingReversal.reason !== input.reason) {
              throw new ConflictException({
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'A chave de operação já foi usada com dados diferentes.',
              });
            }

            const prior = await transaction.payableSettlement.findFirst({
              where: { id: settlementId, companyId: auth.companyId },
              select: { titleId: true },
            });
            if (!prior) throw this.titleNotFound();
            return prior.titleId;
          }

          const settlement = await transaction.payableSettlement.findFirst({
            where: { id: settlementId, companyId: auth.companyId },
            include: { reversal: true },
          });
          if (!settlement) {
            throw new NotFoundException({ code: 'SETTLEMENT_NOT_FOUND', message: 'Liquidação não encontrada.' });
          }
          if (settlement.reversal) {
            throw new ConflictException({
              code: 'SETTLEMENT_ALREADY_REVERSED',
              message: 'Esta liquidação já foi estornada.',
            });
          }

          const reversal = await transaction.payableReversal.create({
            data: {
              companyId: auth.companyId,
              settlementId: settlement.id,
              reason: input.reason,
              idempotencyKey: input.idempotencyKey,
              createdById: auth.userId,
            },
          });
          await transaction.accountMovement.create({
            data: {
              companyId: auth.companyId,
              accountId: settlement.accountId,
              type: 'PAYABLE_REVERSAL',
              amount: settlement.amount,
              movementDate: asDate(todayIso()),
              sourceId: reversal.id,
              idempotencyKey: input.idempotencyKey,
              createdById: auth.userId,
            },
          });

          const snapshot = await this.balanceSnapshot(
            transaction,
            auth.companyId,
            settlement.titleId,
            (await transaction.payableTitle.findFirstOrThrow({
              where: { id: settlement.titleId, companyId: auth.companyId },
              select: { nominalAmount: true },
            })).nominalAmount,
          );
          const latest = await transaction.payableSettlement.findFirst({
            where: { companyId: auth.companyId, titleId: settlement.titleId, reversal: null },
            orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
            select: { paymentDate: true },
          });
          const nextStatus = snapshot.activeSettlementCount === 0
            ? 'OPEN'
            : snapshot.balance.isZero()
              ? 'SETTLED'
              : 'PARTIALLY_SETTLED';
          await transaction.payableTitle.update({
            where: { id: settlement.titleId },
            data: {
              status: nextStatus,
              lastSettlementAt: latest?.paymentDate ?? null,
              updatedById: auth.userId,
            },
          });
          await this.audit(transaction, auth, 'PAYABLE_SETTLEMENT_REVERSED', 'PayableReversal', reversal.id, {
            settlementId: settlement.id,
            titleId: settlement.titleId,
            reason: input.reason,
            amount: settlement.amount.toFixed(2),
            status: nextStatus,
            remainingBalance: snapshot.balance.toFixed(2),
          });

          return settlement.titleId;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return this.getById(auth, reversedTitleId);
    } catch (error) {
      this.throwForDatabaseConflict(error, 'O estorno não pôde ser concluído por conflito de dados.');
    }
  }

  private orderBy(
    sort: PayableListQuery['sort'],
    order: PayableListQuery['order'],
  ): Prisma.PayableTitleOrderByWithRelationInput {
    switch (sort) {
      case 'ISSUE_DATE':
        return { issuedAt: order };
      case 'SETTLEMENT_DATE':
        return { lastSettlementAt: order };
      case 'DOCUMENT_NUMBER':
        return { documentNumber: order };
      case 'AMOUNT':
        return { nominalAmount: order };
      case 'STORE':
        return { store: { name: order } };
      case 'SUPPLIER':
        return { supplier: { name: order } };
      default:
        return { dueAt: order };
    }
  }

  private async resolveCatalogs(
    transaction: Prisma.TransactionClient,
    companyId: string,
    input: PayableTitleInput,
  ) {
    const supplier = await transaction.supplier.findFirst({
      where: { companyId, name: input.supplierName, active: true },
      select: { id: true },
    });
    if (!supplier) {
      throw new BadRequestException({
        code: 'SUPPLIER_NOT_FOUND',
        message: 'Selecione um fornecedor cadastrado.',
      });
    }
    const category = await transaction.financialCategory.findFirst({
      where: { companyId, name: input.categoryName, nature: 'DEVEDORA', active: true },
      select: { id: true },
    });
    if (!category) {
      throw new BadRequestException({
        code: 'FINANCIAL_CATEGORY_NOT_FOUND',
        message: 'Selecione uma categoria de despesa cadastrada.',
      });
    }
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

    const agent = input.agentName
      ? await transaction.agent.upsert({
          where: { companyId_name: { companyId, name: input.agentName } },
          create: { companyId, name: input.agentName, personType: input.agentPersonType },
          update: { active: true, personType: input.agentPersonType },
          select: { id: true },
        })
      : null;
    const documentSpecies = input.documentSpeciesName
      ? await transaction.documentSpecies.findFirst({
          where: { companyId, name: input.documentSpeciesName, active: true },
          select: { id: true },
        })
      : null;
    if (input.documentSpeciesName && !documentSpecies) {
      throw new BadRequestException({
        code: 'DOCUMENT_SPECIES_NOT_FOUND',
        message: 'Selecione uma espécie de documento cadastrada.',
      });
    }
    const origin = input.originName
      ? await transaction.payableOrigin.upsert({
          where: { companyId_name: { companyId, name: input.originName } },
          create: { companyId, name: input.originName },
          update: { active: true },
          select: { id: true },
        })
      : null;

    return {
      supplierId: supplier.id,
      storeId: store.id,
      agentId: agent?.id ?? null,
      categoryId: category.id,
      documentSpeciesId: documentSpecies?.id ?? null,
      originId: origin?.id ?? null,
    };
  }

  private async balanceSnapshot(
    transaction: Prisma.TransactionClient,
    companyId: string,
    titleId: string,
    nominalAmount: Prisma.Decimal,
  ) {
    const aggregate = await transaction.payableSettlement.aggregate({
      where: { companyId, titleId, reversal: null },
      _sum: {
        amount: true,
        additions: true,
        fine: true,
        interest: true,
        discount: true,
      },
      _count: { _all: true },
    });
    const balance = calculateOutstandingBalance(nominalAmount.toString(), [
      {
        amount: aggregate._sum.amount?.toString() ?? '0',
        additions: aggregate._sum.additions?.toString() ?? '0',
        fine: aggregate._sum.fine?.toString() ?? '0',
        interest: aggregate._sum.interest?.toString() ?? '0',
        discount: aggregate._sum.discount?.toString() ?? '0',
      },
    ]);

    return { balance, activeSettlementCount: aggregate._count._all };
  }

  private settlementAmounts(input: PayableSettlementInput): SettlementAmounts {
    return {
      amount: input.amount,
      additions: input.additions,
      fine: input.fine,
      interest: input.interest,
      discount: input.discount,
    };
  }

  private sameSettlement(
    existing: {
      paymentDate: Date;
      paymentMethod: string;
      amount: Prisma.Decimal;
      additions: Prisma.Decimal;
      fine: Prisma.Decimal;
      interest: Prisma.Decimal;
      discount: Prisma.Decimal;
    },
    input: PayableSettlementInput,
  ): boolean {
    return (
      existing.paymentDate.toISOString().slice(0, 10) === input.paymentDate &&
      existing.paymentMethod === input.paymentMethod &&
      existing.amount.toFixed(2) === formatAmount(input.amount) &&
      existing.additions.toFixed(2) === formatAmount(input.additions) &&
      existing.fine.toFixed(2) === formatAmount(input.fine) &&
      existing.interest.toFixed(2) === formatAmount(input.interest) &&
      existing.discount.toFixed(2) === formatAmount(input.discount)
    );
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
      data: {
        companyId: auth.companyId,
        actorId: auth.userId,
        action,
        entity,
        entityId,
        metadata,
      },
    });
  }

  private titleNotFound(): NotFoundException {
    return new NotFoundException({ code: 'PAYABLE_NOT_FOUND', message: 'Título não encontrado nesta empresa.' });
  }

  private titleNotFoundOrNotSettleable(): ConflictException {
    return new ConflictException({
      code: 'PAYABLE_NOT_SETTLEABLE',
      message: 'Título não encontrado nesta empresa ou não está aberto para liquidação.',
    });
  }

  private titleNotFoundOrNotRenegotiable(): ConflictException {
    return new ConflictException({
      code: 'PAYABLE_NOT_RENEGOTIABLE',
      message: 'Título não encontrado nesta empresa ou não está aberto para renegociação.',
    });
  }

  private throwForDatabaseConflict(error: unknown, message: string): never {
    if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) {
      throw error;
    }
    if (isPrismaError(error, 'P2002')) {
      throw new ConflictException({
        code: 'DUPLICATE_FINANCIAL_OPERATION',
        message,
      });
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
