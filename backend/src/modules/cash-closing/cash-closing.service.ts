import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import Decimal from 'decimal.js';

import type { AuthContext } from '../../common/auth-context';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '@prisma/client';

import type {
  CashExpenseInput,
  CashPointInput,
  CashSessionInput,
  ClosingCreateInput,
  CashSessionCreateInput,
  DeclarationInput,
  ReopeningInput,
  SangriaInput,
} from './cash-closing.dto';
import { calculateCashDifference, calculateIndicators } from './cash-calculations';

function dateAt(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function decimalString(value: Decimal.Value): string {
  return new Decimal(value).toFixed(2);
}

@Injectable()
export class CashClosingService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listOptions(auth: AuthContext, lojaId?: string) {
    const stores = await this.prisma.store.findMany({
      where: { companyId: auth.companyId, active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const points = await this.prisma.pontoCaixa.findMany({
      where: {
        companyId: auth.companyId,
        ...(lojaId ? { lojaId } : {}),
      },
      orderBy: [{ ordemExibicao: 'asc' }, { nome: 'asc' }],
    });
    const operators = await this.prisma.membership.findMany({
      where: { companyId: auth.companyId, active: true },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { user: { name: 'asc' } },
    });
    return {
      stores,
      points,
      operators: operators.map((item) => item.user),
    };
  }

  async createPoint(auth: AuthContext, lojaId: string, input: CashPointInput) {
    return this.prisma.pontoCaixa.create({
      data: { companyId: auth.companyId, lojaId, ...input },
    });
  }

  async updatePoint(auth: AuthContext, id: string, input: CashPointInput) {
    const point = await this.prisma.pontoCaixa.findFirst({
      where: { companyId: auth.companyId, id },
    });
    if (!point) throw new NotFoundException('Ponto de caixa nao encontrado.');
    return this.prisma.pontoCaixa.update({
      where: { id },
      data: input,
    });
  }

  async reorderPoints(auth: AuthContext, lojaId: string, ids: string[]) {
    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.pontoCaixa.updateMany({
          where: { companyId: auth.companyId, lojaId, id },
          data: { ordemExibicao: index },
        }),
      ),
    );
    return { reordered: ids.length };
  }

  async createSession(
    auth: AuthContext,
    closingId: string,
    input: CashSessionCreateInput,
  ) {
    const closing = await this.prisma.fechamentoDiario.findFirst({
      where: { companyId: auth.companyId, id: closingId },
    });
    if (!closing) throw new NotFoundException('Fechamento diario nao encontrado.');
    await this.ensureEditable(closing.status);

    const point = await this.prisma.pontoCaixa.findFirst({
      where: { companyId: auth.companyId, lojaId: closing.lojaId, id: input.pontoCaixaId, ativo: true },
    });
    if (!point) throw new NotFoundException('Ponto de caixa nao encontrado ou inativo.');

    if (input.operadorId) {
      const operator = await this.prisma.membership.findFirst({
        where: { companyId: auth.companyId, active: true, userId: input.operadorId },
      });
      if (!operator) throw new NotFoundException('Operador nao encontrado.');
    }

    try {
      const session = await this.prisma.sessaoCaixa.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: closingId,
          pontoCaixaId: input.pontoCaixaId,
          operadorId: input.operadorId,
          identificadorTurno: input.identificadorTurno,
        },
        include: { pontoCaixa: true, operador: { select: { id: true, name: true } } },
      });
      await this.prisma.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: closingId,
          entidade: 'SessaoCaixa',
          campoAlterado: 'created',
          valorNovo: `${point.nome} - ${input.identificadorTurno}`,
          usuarioId: auth.userId,
        },
      });
      return session;
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new BadRequestException('Este caixa ja foi adicionado com o mesmo turno neste dia.');
      }
      throw error;
    }
  }

  async getOrCreateClosing(auth: AuthContext, input: ClosingCreateInput) {
    const store = await this.prisma.store.findFirst({
      where: { companyId: auth.companyId, id: input.lojaId, active: true },
    });
    if (!store) throw new NotFoundException('Loja nao encontrada.');

    return this.prisma.fechamentoDiario.upsert({
      where: {
        companyId_lojaId_dataReferencia: {
          companyId: auth.companyId,
          lojaId: input.lojaId,
          dataReferencia: dateAt(input.dataReferencia),
        },
      },
      create: {
        companyId: auth.companyId,
        lojaId: input.lojaId,
        dataReferencia: dateAt(input.dataReferencia),
      },
      update: {},
      include: { sessoesCaixa: true },
    });
  }

  async matrix(auth: AuthContext, dataReferencia: string, lojaId: string) {
    const closing = await this.getOrCreateClosing(auth, { lojaId, dataReferencia });
    const [points, methods, sessions] = await Promise.all([
      this.prisma.pontoCaixa.findMany({
        where: { companyId: auth.companyId, lojaId, ativo: true },
        orderBy: [{ ordemExibicao: 'asc' }, { nome: 'asc' }],
      }),
      this.prisma.meioEntrada.findMany({
        where: {
          companyId: auth.companyId,
          ativo: true,
          OR: [{ lojaId: null }, { lojaId }],
        },
        orderBy: [{ ordemExibicao: 'asc' }, { nome: 'asc' }],
        include: { declaracoesAvulsas: false },
      }),
      this.prisma.sessaoCaixa.findMany({
        where: { companyId: auth.companyId, fechamentoDiarioId: closing.id },
        include: {
          pontoCaixa: true,
          operador: { select: { id: true, name: true } },
          sangrias: true,
          despesas: { orderBy: { createdAt: 'asc' } },
          declaracoes: {
            include: { subLancamentos: true, meioEntrada: true },
          },
        },
        orderBy: [{ pontoCaixa: { ordemExibicao: 'asc' } }, { identificadorTurno: 'asc' }],
      }),
    ]);

    const refreshed = sessions;

    const colunasCaixas = refreshed.map((session) => ({
      sessaoId: session.id,
      pontoCaixaId: session.pontoCaixaId,
      nomeCaixa: session.pontoCaixa.nome,
      operador: session.operador?.name ?? null,
      identificadorTurno: session.identificadorTurno,
      semMovimento: session.semMovimento,
    }));

    const linhasMeiosEntrada = methods.map((method) => {
      const valoresPorSessao: Record<string, {
        sangria: string;
        fechamento: string;
        valorTotal: string;
        valorEsperadoPdv: string | null;
      }> = {};
      let totalDia = new Decimal(0);

      for (const session of refreshed) {
        const declaration = session.declaracoes.find((item) => item.meioEntradaId === method.id);
        const sangria = method.controlaSangriaGaveta
          ? session.sangrias.reduce((sum, item) => sum.plus(item.valor.toString()), new Decimal(0))
          : new Decimal(0);
        const fechamento = method.controlaSangriaGaveta
          ? new Decimal(session.fechamentoEmEspecie.toString())
          : new Decimal(0);
        const valorTotal = declaration ? new Decimal(declaration.valorTotal.toString()) : new Decimal(0);
        valoresPorSessao[session.id] = {
          sangria: decimalString(sangria),
          fechamento: decimalString(fechamento),
          valorTotal: decimalString(valorTotal),
          valorEsperadoPdv: declaration?.valorEsperadoPdv?.toFixed(2) ?? null,
        };
        totalDia = totalDia.plus(valorTotal);
      }

      return {
        meioEntradaId: method.id,
        nome: method.nome,
        natureza: method.natureza,
        controlaSangriaGaveta: method.controlaSangriaGaveta,
        compoeTotalCaixa: method.compoeTotalCaixa,
        permiteMultiplosLotes: method.permiteMultiplosLotes,
        obrigatorioNoFechamento: method.obrigatorioNoFechamento,
        valoresPorSessao,
        totalDiaModalidade: decimalString(totalDia),
      };
    });

    const indicadoresPorSessao: Record<string, Record<string, string>> = {};
    const despesasPorSessao: Record<string, Array<{ id: string; valor: string; descricao: string; documento: string | null; createdAt: Date }>> = {};
    let totalDespesasDia = new Decimal(0);
    let totalDinheiro = new Decimal(0);
    let totalCartoes = new Decimal(0);
    let totalPix = new Decimal(0);
    let totalVales = new Decimal(0);
    let totalCarteiraPrazo = new Decimal(0);
    const caixasRelatorio: Array<Record<string, string>> = [];

    for (const session of refreshed) {
      const declarations = session.declaracoes;
      let tac = new Decimal(0);
      let prazo = new Decimal(0);
      let sangrias = new Decimal(0);
      let debito = new Decimal(0);
      let credito = new Decimal(0);
      let pix = new Decimal(0);
      let vale = new Decimal(0);
      let fechamentoEspecie = new Decimal(session.fechamentoEmEspecie.toString());

      for (const declaration of declarations) {
        const value = new Decimal(declaration.valorTotal.toString());
        if (declaration.meioEntrada.compoeTotalCaixa) tac = tac.plus(value);
        if (declaration.meioEntrada.natureza === 'CARTEIRA_PRAZO') prazo = prazo.plus(value);
        if (declaration.meioEntrada.natureza === 'CARTAO_DEBITO') debito = debito.plus(value);
        if (declaration.meioEntrada.natureza === 'CARTAO_CREDITO') credito = credito.plus(value);
        if (declaration.meioEntrada.natureza === 'TRANSFERENCIA_INSTANT') pix = pix.plus(value);
        if (declaration.meioEntrada.natureza === 'VOUCHER_BENEFICIO') vale = vale.plus(value);
      }
      sangrias = session.sangrias.reduce(
        (sum, item) => sum.plus(item.valor.toString()),
        new Decimal(0),
      );
      const despesas = session.despesas.reduce(
        (sum, item) => sum.plus(item.valor.toString()),
        new Decimal(0),
      );
      totalDespesasDia = totalDespesasDia.plus(despesas);
      despesasPorSessao[session.id] = session.despesas.map((item) => ({
        id: item.id,
        valor: decimalString(item.valor.toString()),
        descricao: item.descricao,
        documento: item.documento,
        createdAt: item.createdAt,
      }));
      totalCarteiraPrazo = totalCarteiraPrazo.plus(prazo);
      totalDinheiro = totalDinheiro.plus(fechamentoEspecie).plus(sangrias).plus(despesas);
      totalCartoes = totalCartoes.plus(debito).plus(credito);
      totalPix = totalPix.plus(pix);
      totalVales = totalVales.plus(vale);

      const diferenca = new Decimal(session.diferencaCaixa.toString());
      const indicators = calculateIndicators({
        tac,
        prazo,
        sangrias,
        diferenca,
      });

      indicadoresPorSessao[session.id] = {
        totalArrecadadoCaixa: decimalString(tac),
        conferenciaFlash: decimalString(indicators.conferenciaFlash),
        vendaLiquidaApurada: decimalString(indicators.vendaLiquidaApurada),
        diferencaCaixa: decimalString(diferenca),
        suprimentoInicial: decimalString(session.suprimentoInicial),
        totalSangrias: decimalString(sangrias),
        totalDespesas: decimalString(despesas),
        fechamentoEmEspecie: decimalString(session.fechamentoEmEspecie),
        justificativaDif: session.justificativaDif ?? '',
      };

      caixasRelatorio.push({
        sessaoId: session.id,
        nomeCaixa: session.pontoCaixa.nome,
        operador: session.operador?.name ?? '',
        sangrias: decimalString(sangrias),
        despesas: decimalString(despesas),
        fechamentoEmEspecie: decimalString(fechamentoEspecie),
        debito: decimalString(debito),
        credito: decimalString(credito),
        pix: decimalString(pix),
        valeAlimentacao: decimalString(vale),
        crediario: decimalString(prazo),
        quebraSobra: decimalString(diferenca),
      });
    }

    const faturamentoTotal =
      totalDinheiro.plus(totalCartoes).plus(totalPix).plus(totalVales);

    return {
      dataReferencia,
      fechamentoDiarioId: closing.id,
      lojaId,
      status: closing.status,
      colunasCaixas,
      linhasMeiosEntrada,
      indicadoresPorSessao,
      despesasPorSessao,
      resumoFinanceiroPorModalidade: {
        totalEntradasCaixa: decimalString(faturamentoTotal),
        totalCarteiraPrazo: decimalString(totalCarteiraPrazo),
        faturamentoBrutoGeral: decimalString(faturamentoTotal),
        totalDinheiro: decimalString(totalDinheiro),
        totalCartoes: decimalString(totalCartoes),
        totalPix: decimalString(totalPix),
        totalVales: decimalString(totalVales),
        crediario: decimalString(totalCarteiraPrazo),
        faturamentoTotalDia: decimalString(faturamentoTotal),
      },
      relatorioGeralDia: {
        porCaixa: caixasRelatorio,
        consolidado: {
          totalDinheiro: decimalString(totalDinheiro),
          totalCartoes: decimalString(totalCartoes),
          totalPix: decimalString(totalPix),
          totalVales: decimalString(totalVales),
          totalCrediario: decimalString(totalCarteiraPrazo),
          totalDespesasPagasNoCaixa: decimalString(totalDespesasDia),
          faturamentoTotalDia: decimalString(faturamentoTotal),
        },
      },
    };
  }

  async updateSession(auth: AuthContext, closingId: string, sessionId: string, input: CashSessionInput) {
    const session = await this.prisma.sessaoCaixa.findFirst({
      where: { id: sessionId, companyId: auth.companyId, fechamentoDiarioId: closingId },
      include: { fechamentoDiario: true },
    });
    if (!session) throw new NotFoundException('Sessao de caixa nao encontrada.');
    await this.ensureEditable(session.fechamentoDiario.status);

    return this.prisma.$transaction(async (tx) => {
      const declarations = await tx.declaracaoReceitaSessao.findMany({
        where: { companyId: auth.companyId, sessaoCaixaId: sessionId },
        include: { meioEntrada: true },
      });
      const sangrias = await tx.registroSangria.aggregate({
        where: { companyId: auth.companyId, sessaoCaixaId: sessionId },
        _sum: { valor: true },
      });
      const totalSangrias = new Decimal(sangrias._sum.valor?.toString() ?? '0');
      const cashDeclaration = declarations
        .filter((item) => item.meioEntrada.controlaSangriaGaveta)
        .reduce((sum, item) => sum.plus(item.valorTotal.toString()), new Decimal(0));
      const diferenca = calculateCashDifference({
        cashDeclaration,
        closingCash: input.fechamentoEmEspecie,
        totalSangrias,
        initialSupply: input.suprimentoInicial,
        paidExpenses: await this.sumExpenses(tx, auth.companyId, sessionId),
      });
      if (!diferenca.isZero() && !input.justificativaDif?.trim()) {
        throw new BadRequestException('Informe a justificativa da sobra ou quebra.');
      }

      const updated = await tx.sessaoCaixa.update({
        where: { id: sessionId },
        data: {
          pontoCaixaId: input.pontoCaixaId,
          operadorId: input.operadorId,
          identificadorTurno: input.identificadorTurno,
          semMovimento: input.semMovimento,
          suprimentoInicial: new Decimal(input.suprimentoInicial),
          fechamentoEmEspecie: new Decimal(input.fechamentoEmEspecie),
          totalSangrias,
          diferencaCaixa: diferenca,
          justificativaDif: diferenca.isZero() ? null : input.justificativaDif,
          valorEsperadoPdv: input.valorEsperadoPdv ? new Decimal(input.valorEsperadoPdv) : null,
        },
      });
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: closingId,
          entidade: 'SessaoCaixa',
          campoAlterado: 'sessao',
          valorAnterior: null,
          valorNovo: JSON.stringify({
            diferencaCaixa: diferenca.toFixed(2),
            semMovimento: input.semMovimento,
          }),
          usuarioId: auth.userId,
          justificativa: input.justificativaDif,
        },
      });
      return updated;
    });
  }

  async addExpense(auth: AuthContext, sessionId: string, input: CashExpenseInput) {
    const session = await this.prisma.sessaoCaixa.findFirst({
      where: { id: sessionId, companyId: auth.companyId },
      include: { fechamentoDiario: true },
    });
    if (!session) throw new NotFoundException('Sessao de caixa nao encontrada.');
    await this.ensureEditable(session.fechamentoDiario.status);

    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.despesaCaixa.create({
        data: {
          companyId: auth.companyId,
          sessaoCaixaId: sessionId,
          valor: new Decimal(input.valor),
          descricao: input.descricao,
          documento: input.documento,
          createdById: auth.userId,
        },
      });
      await this.recalculateDifference(tx, auth.companyId, sessionId);
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: session.fechamentoDiarioId,
          entidade: 'DespesaCaixa',
          campoAlterado: 'created',
          valorNovo: `${input.valor} - ${input.descricao}`,
          usuarioId: auth.userId,
        },
      });
      return { ...expense, valor: expense.valor.toFixed(2) };
    });
  }

  async removeExpense(auth: AuthContext, sessionId: string, expenseId: string) {
    const expense = await this.prisma.despesaCaixa.findFirst({
      where: { id: expenseId, companyId: auth.companyId, sessaoCaixaId: sessionId },
      include: { sessaoCaixa: { include: { fechamentoDiario: true } } },
    });
    if (!expense) throw new NotFoundException('Despesa de caixa nao encontrada.');
    await this.ensureEditable(expense.sessaoCaixa.fechamentoDiario.status);

    return this.prisma.$transaction(async (tx) => {
      await tx.despesaCaixa.delete({ where: { id: expenseId } });
      await this.recalculateDifference(tx, auth.companyId, sessionId);
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: expense.sessaoCaixa.fechamentoDiarioId,
          entidade: 'DespesaCaixa',
          campoAlterado: 'deleted',
          valorAnterior: `${expense.valor.toFixed(2)} - ${expense.descricao}`,
          usuarioId: auth.userId,
        },
      });
      return { removed: true };
    });
  }

  private async sumExpenses(tx: Prisma.TransactionClient, companyId: string, sessionId: string): Promise<Decimal> {
    const aggregate = await tx.despesaCaixa.aggregate({
      where: { companyId, sessaoCaixaId: sessionId },
      _sum: { valor: true },
    });
    return new Decimal(aggregate._sum.valor?.toString() ?? '0');
  }

  /** Recomputes the stored cash difference after sangrias or expenses change. */
  private async recalculateDifference(tx: Prisma.TransactionClient, companyId: string, sessionId: string) {
    const session = await tx.sessaoCaixa.findFirstOrThrow({ where: { companyId, id: sessionId } });
    const declarations = await tx.declaracaoReceitaSessao.findMany({
      where: { companyId, sessaoCaixaId: sessionId, meioEntrada: { controlaSangriaGaveta: true } },
      select: { valorTotal: true },
    });
    const sangrias = await tx.registroSangria.aggregate({
      where: { companyId, sessaoCaixaId: sessionId },
      _sum: { valor: true },
    });
    const totalSangrias = new Decimal(sangrias._sum.valor?.toString() ?? '0');
    const diferenca = calculateCashDifference({
      cashDeclaration: declarations.reduce((sum, item) => sum.plus(item.valorTotal.toString()), new Decimal(0)),
      closingCash: session.fechamentoEmEspecie.toString(),
      totalSangrias,
      initialSupply: session.suprimentoInicial.toString(),
      paidExpenses: await this.sumExpenses(tx, companyId, sessionId),
    });
    await tx.sessaoCaixa.update({
      where: { id: sessionId },
      data: { totalSangrias, diferencaCaixa: diferenca },
    });
  }

  async addSangria(auth: AuthContext, sessionId: string, input: SangriaInput) {
    const session = await this.prisma.sessaoCaixa.findFirst({
      where: { id: sessionId, companyId: auth.companyId },
      include: { fechamentoDiario: true },
    });
    if (!session) throw new NotFoundException('Sessao de caixa nao encontrada.');
    await this.ensureEditable(session.fechamentoDiario.status);

    return this.prisma.$transaction(async (tx) => {
      const sangria = await tx.registroSangria.create({
        data: {
          companyId: auth.companyId,
          sessaoCaixaId: sessionId,
          valor: new Decimal(input.valor),
          observacao: input.observacao,
          dataHora: input.dataHora ? new Date(input.dataHora) : new Date(),
        },
      });
      await this.recalculateDifference(tx, auth.companyId, sessionId);
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: session.fechamentoDiarioId,
          entidade: 'RegistroSangria',
          campoAlterado: 'valor',
          valorAnterior: null,
          valorNovo: input.valor,
          usuarioId: auth.userId,
          justificativa: input.observacao,
        },
      });
      return sangria;
    });
  }

  async setDeclaration(auth: AuthContext, sessionId: string, input: DeclarationInput) {
    const session = await this.prisma.sessaoCaixa.findFirst({
      where: { id: sessionId, companyId: auth.companyId },
      include: { fechamentoDiario: true },
    });
    if (!session) throw new NotFoundException('Sessao de caixa nao encontrada.');
    await this.ensureEditable(session.fechamentoDiario.status);

    const method = await this.prisma.meioEntrada.findFirst({
      where: { companyId: auth.companyId, id: input.meioEntradaId, ativo: true },
    });
    if (!method) throw new NotFoundException('Modalidade de entrada nao encontrada.');
    const subTotal = input.subLancamentos.reduce(
      (sum, item) => sum.plus(item.valor),
      new Decimal(0),
    );
    if (input.subLancamentos.length && subTotal.toFixed(2) !== new Decimal(input.valorTotal).toFixed(2)) {
      throw new BadRequestException('A soma dos sub-lancamentos deve ser igual ao valor declarado.');
    }
    if (!method.permiteMultiplosLotes && input.subLancamentos.length > 1) {
      throw new BadRequestException('Esta modalidade nao permite multiplos lotes.');
    }

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.declaracaoReceitaSessao.findUnique({
        where: {
          companyId_sessaoCaixaId_meioEntradaId: {
            companyId: auth.companyId,
            sessaoCaixaId: sessionId,
            meioEntradaId: input.meioEntradaId,
          },
        },
      });
      const declaration = await tx.declaracaoReceitaSessao.upsert({
        where: {
          companyId_sessaoCaixaId_meioEntradaId: {
            companyId: auth.companyId,
            sessaoCaixaId: sessionId,
            meioEntradaId: input.meioEntradaId,
          },
        },
        create: {
          companyId: auth.companyId,
          sessaoCaixaId: sessionId,
          meioEntradaId: input.meioEntradaId,
          valorTotal: new Decimal(input.valorTotal),
          valorEsperadoPdv: input.valorEsperadoPdv ? new Decimal(input.valorEsperadoPdv) : null,
        },
        update: {
          valorTotal: new Decimal(input.valorTotal),
          valorEsperadoPdv: input.valorEsperadoPdv ? new Decimal(input.valorEsperadoPdv) : null,
        },
      });
      await tx.itemDeclaracaoReceitaSessao.deleteMany({
        where: { companyId: auth.companyId, declaracaoReceitaSessaoId: declaration.id },
      });
      if (input.subLancamentos.length) {
        await tx.itemDeclaracaoReceitaSessao.createMany({
          data: input.subLancamentos.map((item) => ({
            companyId: auth.companyId,
            declaracaoReceitaSessaoId: declaration.id,
            valor: new Decimal(item.valor),
            identificadorOrigem: item.identificadorOrigem,
          })),
        });
      }
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: session.fechamentoDiarioId,
          entidade: 'DeclaracaoReceitaSessao',
          campoAlterado: 'valorTotal',
          valorAnterior: previous?.valorTotal.toFixed(2) ?? null,
          valorNovo: input.valorTotal,
          usuarioId: auth.userId,
        },
      });
      if (method.controlaSangriaGaveta) {
        await this.recalculateDifference(tx, auth.companyId, sessionId);
      }
      return declaration;
    });
  }

  async consolidate(auth: AuthContext, closingId: string) {
    const closing = await this.prisma.fechamentoDiario.findFirst({
      where: { companyId: auth.companyId, id: closingId },
    });
    if (!closing) throw new NotFoundException('Fechamento nao encontrado.');
    await this.ensureEditable(closing.status);
    const unjustified = await this.prisma.sessaoCaixa.findMany({
      where: {
        companyId: auth.companyId,
        fechamentoDiarioId: closingId,
        semMovimento: false,
        NOT: { diferencaCaixa: 0 },
        OR: [{ justificativaDif: null }, { justificativaDif: '' }],
      },
      include: { pontoCaixa: { select: { nome: true } } },
    });
    if (unjustified.length) {
      throw new BadRequestException({
        code: 'CASH_DIFFERENCE_UNJUSTIFIED',
        message: `Justifique a sobra ou quebra antes de consolidar: ${unjustified.map((item) => `${item.pontoCaixa.nome} (${item.identificadorTurno})`).join(', ')}.`,
      });
    }
    return this.setClosingStatus(auth, closingId, 'CONSOLIDADO_FINANCEIRO');
  }

  async reopen(auth: AuthContext, closingId: string, input: ReopeningInput) {
    const closing = await this.prisma.fechamentoDiario.findFirst({
      where: { companyId: auth.companyId, id: closingId },
    });
    if (!closing) throw new NotFoundException('Fechamento nao encontrado.');
    if (closing.status !== 'CONSOLIDADO_FINANCEIRO') {
      throw new BadRequestException('Somente fechamentos consolidados podem ser reabertos.');
    }
    if (!auth.permissions.includes('cash_closing:reopen')) {
      throw new ForbiddenException('Permissao especifica necessaria para reabrir o fechamento.');
    }
    return this.setClosingStatus(auth, closingId, 'EM_CONFERENCIA', input.justificativa);
  }

  private async setClosingStatus(
    auth: AuthContext,
    closingId: string,
    status: 'ABERTO' | 'EM_CONFERENCIA' | 'CONSOLIDADO_FINANCEIRO',
    justificativa?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const closing = await tx.fechamentoDiario.findFirst({
        where: { companyId: auth.companyId, id: closingId },
      });
      if (!closing) throw new NotFoundException('Fechamento nao encontrado.');
      const updated = await tx.fechamentoDiario.update({
        where: { id: closingId },
        data: { status },
      });
      await tx.historicoFechamento.create({
        data: {
          companyId: auth.companyId,
          fechamentoDiarioId: closingId,
          entidade: 'FechamentoDiario',
          campoAlterado: 'status',
          valorAnterior: closing.status,
          valorNovo: status,
          usuarioId: auth.userId,
          justificativa,
        },
      });
      return updated;
    });
  }

  private async ensureEditable(status: 'ABERTO' | 'EM_CONFERENCIA' | 'CONSOLIDADO_FINANCEIRO') {
    if (status === 'CONSOLIDADO_FINANCEIRO') {
      throw new ForbiddenException('Fechamento consolidado bloqueado para edicao livre.');
    }
  }
}
