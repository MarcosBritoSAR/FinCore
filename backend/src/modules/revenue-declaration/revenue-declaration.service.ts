import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  RevenueMethodInput,
  StandaloneRevenueInput,
  TreasuryDestinationInput,
} from './revenue-declaration.dto';

function dateAt(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

@Injectable()
export class RevenueDeclarationService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async options(auth: AuthContext) {
    const [methods, stores, accounts, points] = await Promise.all([
      this.prisma.meioEntrada.findMany({
        where: { companyId: auth.companyId },
        orderBy: [{ ordemExibicao: 'asc' }, { nome: 'asc' }],
      }),
      this.prisma.store.findMany({
        where: { companyId: auth.companyId, active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.financialAccount.findMany({
        where: { companyId: auth.companyId, active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.pontoCaixa.findMany({
        where: { companyId: auth.companyId, ativo: true },
        select: { id: true, lojaId: true, nome: true },
        orderBy: { nome: 'asc' },
      }),
    ]);
    return { methods, stores, accounts, points };
  }

  async createMethod(auth: AuthContext, input: RevenueMethodInput) {
    return this.prisma.meioEntrada.create({
      data: {
        companyId: auth.companyId,
        lojaId: input.lojaId,
        nome: input.nome,
        natureza: input.natureza,
        controlaSangriaGaveta: input.controlaSangriaGaveta,
        compoeTotalCaixa: input.compoeTotalCaixa,
        permiteMultiplosLotes: input.permiteMultiplosLotes,
        obrigatorioNoFechamento: input.obrigatorioNoFechamento,
        ordemExibicao: input.ordemExibicao,
        ativo: input.ativo,
        contaFinanceiraDestinoId: input.contaFinanceiraDestinoId,
      },
    });
  }

  async updateMethod(auth: AuthContext, id: string, input: RevenueMethodInput) {
    const existing = await this.prisma.meioEntrada.findFirst({
      where: { companyId: auth.companyId, id },
    });
    if (!existing) throw new NotFoundException('Modalidade nao encontrada.');
    return this.prisma.meioEntrada.update({
      where: { id },
      data: {
        lojaId: input.lojaId,
        nome: input.nome,
        natureza: input.natureza,
        controlaSangriaGaveta: input.controlaSangriaGaveta,
        compoeTotalCaixa: input.compoeTotalCaixa,
        permiteMultiplosLotes: input.permiteMultiplosLotes,
        obrigatorioNoFechamento: input.obrigatorioNoFechamento,
        ordemExibicao: input.ordemExibicao,
        ativo: input.ativo,
        contaFinanceiraDestinoId: input.contaFinanceiraDestinoId,
      },
    });
  }

  async addStandalone(auth: AuthContext, input: StandaloneRevenueInput) {
    const closing = await this.prisma.fechamentoDiario.findFirst({
      where: { companyId: auth.companyId, id: input.fechamentoDiarioId },
    });
    if (!closing) throw new NotFoundException('Fechamento diario nao encontrado.');
    if (closing.status === 'CONSOLIDADO_FINANCEIRO') {
      throw new NotFoundException('Fechamento consolidado bloqueado para novas receitas avulsas.');
    }
    const method = await this.prisma.meioEntrada.findFirst({
      where: { companyId: auth.companyId, id: input.meioEntradaId, ativo: true },
    });
    if (!method) throw new NotFoundException('Modalidade nao encontrada.');
    return this.prisma.declaracaoReceitaAvulsa.create({
      data: {
        companyId: auth.companyId,
        fechamentoDiarioId: input.fechamentoDiarioId,
        meioEntradaId: input.meioEntradaId,
        valor: new Decimal(input.valor),
        descricao: input.descricao,
      },
    });
  }

  async addDestination(auth: AuthContext, input: TreasuryDestinationInput) {
    const closing = await this.prisma.fechamentoDiario.findFirst({
      where: { companyId: auth.companyId, id: input.fechamentoDiarioId },
    });
    if (!closing) throw new NotFoundException('Fechamento diario nao encontrado.');
    return this.prisma.destinacaoTesouraria.create({
      data: {
        companyId: auth.companyId,
        fechamentoDiarioId: input.fechamentoDiarioId,
        contaDestino: input.contaDestino,
        valor: new Decimal(input.valor),
        observacaoDeposito: input.observacaoDeposito,
        dataTransferencia: dateAt(input.dataTransferencia),
      },
    });
  }

  async consolidated(auth: AuthContext, lojaId: string, from: string, to: string) {
    const closings = await this.prisma.fechamentoDiario.findMany({
      where: {
        companyId: auth.companyId,
        lojaId,
        dataReferencia: {
          gte: dateAt(from),
          lte: dateAt(to),
        },
      },
      include: {
        receitasAvulsas: { include: { meioEntrada: true } },
        destinacoesEspecie: true,
        sessoesCaixa: {
          include: {
            pontoCaixa: true,
            operador: { select: { id: true, name: true } },
            sangrias: true,
            declaracoes: { include: { meioEntrada: true } },
          },
        },
      },
      orderBy: { dataReferencia: 'asc' },
    });

    const byMethod = new Map<string, {
      meioEntradaId: string;
      nome: string;
      natureza: string;
      declarado: Decimal;
      sistema: Decimal;
    }>();
    const byLiquidity = new Map<string, Decimal>();
    const byCashier = new Map<string, { pontoCaixaId: string; nome: string; valor: Decimal }>();
    const byOperator = new Map<string, { operadorId: string; nome: string; valor: Decimal }>();
    let standaloneTotal = new Decimal(0);
    let physicalDestinations = new Decimal(0);

    for (const closing of closings) {
      for (const standalone of closing.receitasAvulsas) {
        standaloneTotal = standaloneTotal.plus(standalone.valor.toString());
        this.accumulateMethod(byMethod, standalone.meioEntrada, standalone.valor.toString());
      }
      for (const destination of closing.destinacoesEspecie) {
        physicalDestinations = physicalDestinations.plus(destination.valor.toString());
      }
      for (const session of closing.sessoesCaixa) {
        for (const declaration of session.declaracoes) {
          const value = new Decimal(declaration.valorTotal.toString());
          const method = declaration.meioEntrada;
          this.accumulateMethod(byMethod, method, value.toString(), declaration.valorEsperadoPdv?.toString());

          const liquidity = this.liquidityGroup(method.natureza);
          byLiquidity.set(liquidity, (byLiquidity.get(liquidity) ?? new Decimal(0)).plus(value));

          const cashierKey = session.pontoCaixaId;
          const cashier = byCashier.get(cashierKey) ?? {
            pontoCaixaId: session.pontoCaixaId,
            nome: session.pontoCaixa.nome,
            valor: new Decimal(0),
          };
          cashier.valor = cashier.valor.plus(value);
          byCashier.set(cashierKey, cashier);

          if (session.operador) {
            const operatorKey = session.operador.id;
            const operator = byOperator.get(operatorKey) ?? {
              operadorId: session.operador.id,
              nome: session.operador.name,
              valor: new Decimal(0),
            };
            operator.valor = operator.valor.plus(value);
            byOperator.set(operatorKey, operator);
          }
        }
      }
    }

    const porModalidade = [...byMethod.values()].map((item) => ({
      ...item,
      declarado: item.declarado.toFixed(2),
      sistema: item.sistema.toFixed(2),
      divergencia: item.declarado.minus(item.sistema).toFixed(2),
    }));

    return {
      periodo: { from, to },
      porModalidade,
      porGrupoLiquidez: [...byLiquidity.entries()].map(([grupo, valor]) => ({
        grupo,
        valor: valor.toFixed(2),
      })),
      porCaixa: [...byCashier.values()].map((item) => ({
        ...item,
        valor: item.valor.toFixed(2),
      })),
      porOperador: [...byOperator.values()].map((item) => ({
        ...item,
        valor: item.valor.toFixed(2),
      })),
      receitasAvulsas: standaloneTotal.toFixed(2),
      destinacoesFisicas: physicalDestinations.toFixed(2),
      totalDeclarado: porModalidade
        .reduce((sum, item) => sum.plus(item.declarado), new Decimal(0))
        .toFixed(2),
    };
  }

  private accumulateMethod(
    map: Map<string, { meioEntradaId: string; nome: string; natureza: string; declarado: Decimal; sistema: Decimal }>,
    method: { id: string; nome: string; natureza: string },
    declarado: string,
    sistema?: string,
  ) {
    const entry = map.get(method.id) ?? {
      meioEntradaId: method.id,
      nome: method.nome,
      natureza: method.natureza,
      declarado: new Decimal(0),
      sistema: new Decimal(0),
    };
    entry.declarado = entry.declarado.plus(declarado);
    entry.sistema = entry.sistema.plus(sistema ?? declarado);
    map.set(method.id, entry);
  }

  private liquidityGroup(natureza: string): string {
    if (natureza === 'ESPECIE_FISICA') return 'Entrada financeira imediata - especie';
    if (natureza === 'TRANSFERENCIA_INSTANT') return 'Entrada financeira imediata - transferencia';
    if (['CARTAO_DEBITO', 'CARTAO_CREDITO', 'VOUCHER_BENEFICIO'].includes(natureza)) {
      return 'Meios eletronicos conciliaveis';
    }
    if (natureza === 'CARTEIRA_PRAZO') return 'Valores a receber - carteira a prazo';
    return 'Outros';
  }
}
