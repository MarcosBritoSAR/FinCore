import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AuthContext } from '../../common/auth-context';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class RegistrationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(auth: AuthContext) {
    const companyId = auth.companyId;
    const [
      holdings,
      stores,
      suppliers,
      customers,
      agents,
      accounts,
      points,
      paymentMethods,
      categories,
      documentSpecies,
      origins,
    ] = await Promise.all([
      this.prisma.holding.findMany({ where: { companyId }, select: { id: true, cnpjRoot: true, legalName: true, taxRegime: true, active: true }, orderBy: { legalName: 'asc' } }),
      this.prisma.store.findMany({ where: { companyId }, select: { id: true, name: true, holdingId: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.supplier.findMany({ where: { companyId }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.customer.findMany({ where: { companyId }, select: { id: true, code: true, name: true, personType: true, taxDocument: true, holdingName: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.agent.findMany({ where: { companyId }, select: { id: true, name: true, personType: true, taxDocument: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.financialAccount.findMany({ where: { companyId }, select: { id: true, name: true, openingDate: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.pontoCaixa.findMany({ where: { companyId }, select: { id: true, lojaId: true, codigo: true, nome: true, descricao: true, ativo: true }, orderBy: [{ ordemExibicao: 'asc' }, { nome: 'asc' }] }),
      this.prisma.meioEntrada.findMany({ where: { companyId }, select: { id: true, nome: true, natureza: true, lojaId: true, contaFinanceiraDestinoId: true, ativo: true }, orderBy: { nome: 'asc' } }),
      this.prisma.financialCategory.findMany({ where: { companyId }, select: { id: true, name: true, nature: true, active: true }, orderBy: [{ nature: 'asc' }, { name: 'asc' }] }),
      this.prisma.documentSpecies.findMany({ where: { companyId }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.payableOrigin.findMany({ where: { companyId }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
    ]);

    return {
      holdings,
      stores,
      suppliers,
      customers,
      agents,
      accounts,
      points,
      paymentMethods,
      categories,
      documentSpecies,
      origins,
    };
  }

  async createHolding(auth: AuthContext, input: { cnpjRoot: string; legalName: string; taxRegime: string }) {
    return this.prisma.holding.create({
      data: { companyId: auth.companyId, ...input },
    }).catch(() => { throw new BadRequestException('Não foi possível cadastrar a Holding. Verifique os dados duplicados.'); });
  }

  async createStore(auth: AuthContext, input: { name: string; holdingId: string }) {
    const holding = await this.prisma.holding.findFirst({ where: { id: input.holdingId, companyId: auth.companyId, active: true } });
    if (!holding) throw new NotFoundException('Holding não encontrada.');
    return this.prisma.store.create({ data: { companyId: auth.companyId, name: input.name, holdingId: holding.id } })
      .catch(() => { throw new BadRequestException('Já existe uma loja com esse nome.'); });
  }

  async createNamed(auth: AuthContext, entity: 'supplier' | 'documentSpecies' | 'origin', name: string) {
    if (entity === 'supplier') return this.prisma.supplier.create({ data: { companyId: auth.companyId, name } }).catch(() => { throw new BadRequestException('Já existe um fornecedor com esse nome.'); });
    if (entity === 'documentSpecies') return this.prisma.documentSpecies.create({ data: { companyId: auth.companyId, name } }).catch(() => { throw new BadRequestException('Já existe uma espécie documental com esse nome.'); });
    return this.prisma.payableOrigin.create({ data: { companyId: auth.companyId, name } }).catch(() => { throw new BadRequestException('Já existe uma origem com esse nome.'); });
  }

  async createCustomer(auth: AuthContext, input: { code: string; name: string; personType?: 'INDIVIDUAL' | 'LEGAL_ENTITY'; taxDocument?: string; holdingName?: string }) {
    return this.prisma.customer.create({ data: { companyId: auth.companyId, ...input } })
      .catch(() => { throw new BadRequestException('Já existe um cliente com esse código.'); });
  }

  async createAgent(auth: AuthContext, input: { name: string; personType?: 'INDIVIDUAL' | 'LEGAL_ENTITY'; taxDocument?: string }) {
    return this.prisma.agent.create({ data: { companyId: auth.companyId, ...input } })
      .catch(() => { throw new BadRequestException('Já existe um agente com esse nome.'); });
  }

  async createAccount(auth: AuthContext, input: { name: string; openingDate: string; openingBalance: string }) {
    return this.prisma.$transaction(async (transaction) => {
      const account = await transaction.financialAccount.create({
        data: { companyId: auth.companyId, name: input.name, openingDate: new Date(`${input.openingDate}T00:00:00Z`) },
      });
      await transaction.accountMovement.create({
        data: {
          companyId: auth.companyId,
          accountId: account.id,
          type: 'OPENING_BALANCE',
          amount: new Prisma.Decimal(input.openingBalance),
          movementDate: new Date(`${input.openingDate}T00:00:00Z`),
          sourceId: account.id,
          createdById: auth.userId,
        },
      });
      return account;
    }).catch(() => { throw new BadRequestException('Não foi possível cadastrar a conta financeira.'); });
  }

  async createPoint(auth: AuthContext, input: { lojaId: string; codigo: string; nome: string; descricao?: string }) {
    const store = await this.prisma.store.findFirst({ where: { id: input.lojaId, companyId: auth.companyId, active: true } });
    if (!store) throw new NotFoundException('Loja não encontrada.');
    const order = await this.prisma.pontoCaixa.count({ where: { companyId: auth.companyId, lojaId: store.id } });
    return this.prisma.pontoCaixa.create({
      data: { companyId: auth.companyId, lojaId: store.id, codigo: input.codigo, nome: input.nome, descricao: input.descricao, ordemExibicao: order },
    }).catch(() => { throw new BadRequestException('Já existe um caixa com esse código ou nome nesta loja.'); });
  }

  async createPaymentMethod(auth: AuthContext, input: any) {
    const store = input.lojaId
      ? await this.prisma.store.findFirst({ where: { id: input.lojaId, companyId: auth.companyId, active: true } })
      : null;
    return this.prisma.meioEntrada.create({
      data: {
        companyId: auth.companyId,
        lojaId: store?.id,
        nome: input.nome,
        natureza: input.natureza,
        contaFinanceiraDestinoId: input.contaFinanceiraDestinoId,
        controlaSangriaGaveta: input.controlaSangriaGaveta,
        compoeTotalCaixa: input.compoeTotalCaixa,
        permiteMultiplosLotes: input.permiteMultiplosLotes,
        obrigatorioNoFechamento: input.obrigatorioNoFechamento,
      },
    }).catch(() => { throw new BadRequestException('Não foi possível cadastrar a forma de entrada.'); });
  }

  async createCategory(auth: AuthContext, input: { name: string; nature: 'CREDORA' | 'DEVEDORA' }) {
    return this.prisma.financialCategory.create({
      data: { companyId: auth.companyId, name: input.name, nature: input.nature },
    }).catch(() => { throw new BadRequestException('Já existe uma categoria com esse nome e natureza.'); });
  }

  async setStatus(auth: AuthContext, entity: string, id: string, active: boolean) {
    const where = { companyId: auth.companyId, id };
    switch (entity) {
      case 'holding': return this.prisma.holding.updateMany({ where, data: { active } });
      case 'store': return this.prisma.store.updateMany({ where, data: { active } });
      case 'supplier': return this.prisma.supplier.updateMany({ where, data: { active } });
      case 'customer': return this.prisma.customer.updateMany({ where, data: { active } });
      case 'agent': return this.prisma.agent.updateMany({ where, data: { active } });
      case 'account': return this.prisma.financialAccount.updateMany({ where, data: { active } });
      case 'point': return this.prisma.pontoCaixa.updateMany({ where, data: { ativo: active } });
      case 'paymentMethod': return this.prisma.meioEntrada.updateMany({ where, data: { ativo: active } });
      case 'category': return this.prisma.financialCategory.updateMany({ where, data: { active } });
      case 'documentSpecies': return this.prisma.documentSpecies.updateMany({ where, data: { active } });
      case 'origin': return this.prisma.payableOrigin.updateMany({ where, data: { active } });
      default: throw new BadRequestException('Tipo de cadastro inválido.');
    }
  }
}
