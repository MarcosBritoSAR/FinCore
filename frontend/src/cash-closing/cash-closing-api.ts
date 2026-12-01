import { apiClient } from '@/lib/api-client';

export interface CashStore {
  id: string;
  name: string;
}

export interface CashPoint {
  id: string;
  lojaId: string;
  codigo: string;
  nome: string;
  descricao: string | null;
  ordemExibicao: number;
  ativo: boolean;
}

export interface RevenueMethod {
  id: string;
  lojaId: string | null;
  nome: string;
  natureza: 'ESPECIE_FISICA' | 'TRANSFERENCIA_INSTANT' | 'CARTAO_DEBITO' | 'CARTAO_CREDITO' | 'VOUCHER_BENEFICIO' | 'CARTEIRA_PRAZO' | 'CUSTOMIZADO';
  controlaSangriaGaveta: boolean;
  compoeTotalCaixa: boolean;
  permiteMultiplosLotes: boolean;
  obrigatorioNoFechamento: boolean;
  ordemExibicao: number;
  ativo: boolean;
  contaFinanceiraDestinoId: string | null;
}

export interface CashMatrix {
  dataReferencia: string;
  fechamentoDiarioId: string;
  lojaId: string;
  status: 'ABERTO' | 'EM_CONFERENCIA' | 'CONSOLIDADO_FINANCEIRO';
  colunasCaixas: Array<{ sessaoId: string; pontoCaixaId: string; nomeCaixa: string; operador: string | null; identificadorTurno: string; semMovimento: boolean }>;
  linhasMeiosEntrada: Array<{
    meioEntradaId: string;
    nome: string;
    natureza: string;
    controlaSangriaGaveta: boolean;
    compoeTotalCaixa: boolean;
    permiteMultiplosLotes: boolean;
    obrigatorioNoFechamento: boolean;
    valoresPorSessao: Record<string, { sangria: string; fechamento: string; valorTotal: string; valorEsperadoPdv: string | null }>;
    totalDiaModalidade: string;
  }>;
  indicadoresPorSessao: Record<string, Record<string, string>>;
  despesasPorSessao?: Record<string, CashExpense[]>;
  resumoFinanceiroPorModalidade: {
    totalEntradasCaixa: string;
    totalCarteiraPrazo: string;
    faturamentoBrutoGeral: string;
    totalDinheiro?: string;
    totalCartoes?: string;
    totalPix?: string;
    totalVales?: string;
    crediario?: string;
    faturamentoTotalDia?: string;
  };
  relatorioGeralDia?: {
    porCaixa: Array<{
      sessaoId: string;
      nomeCaixa: string;
      operador: string;
      sangrias: string;
      fechamentoEmEspecie: string;
      debito: string;
      credito: string;
      pix: string;
      valeAlimentacao: string;
      crediario: string;
      quebraSobra: string;
    }>;
    consolidado: {
      totalDinheiro: string;
      totalCartoes: string;
      totalPix: string;
      totalVales: string;
      totalCrediario: string;
      faturamentoTotalDia: string;
    };
  };
}

export interface CashExpense {
  id: string;
  valor: string;
  descricao: string;
  documento: string | null;
  createdAt: string;
}

export const cashClosingApi = {
  options: (lojaId?: string) =>
    apiClient.get<{ stores: CashStore[]; points: CashPoint[]; operators: Array<{ id: string; name: string }> }>(
      `/cash-closing/options${lojaId ? `?lojaId=${encodeURIComponent(lojaId)}` : ''}`,
    ),
  getMatrix: (lojaId: string, date: string) =>
    apiClient.get<CashMatrix>(`/fechamento-diario/${encodeURIComponent(date)}/matriz?lojaId=${encodeURIComponent(lojaId)}`),
  createPoint: (lojaId: string, input: Record<string, unknown>) =>
    apiClient.post<CashPoint>(`/cash-closing/points/${lojaId}`, input),
  updatePoint: (id: string, input: Record<string, unknown>) =>
    apiClient.patch<CashPoint>(`/cash-closing/points/${id}`, input),
  reorderPoints: (lojaId: string, ids: string[]) =>
    apiClient.post<{ reordered: number }>(`/cash-closing/points/${lojaId}/reorder`, { ids }),
  createSession: (closingId: string, input: { pontoCaixaId: string; operadorId?: string; identificadorTurno: string }) =>
    apiClient.post<unknown>(`/cash-closing/sessions/${closingId}`, input),
  updateSession: (closingId: string, sessionId: string, input: Record<string, unknown>) =>
    apiClient.patch<unknown>(`/cash-closing/sessions/${closingId}/${sessionId}`, input),
  addSangria: (sessionId: string, input: Record<string, unknown>) =>
    apiClient.post<unknown>(`/cash-closing/sessions/${sessionId}/sangrias`, input),
  addExpense: (sessionId: string, input: { valor: string; descricao: string; documento?: string }) =>
    apiClient.post<CashExpense>(`/cash-closing/sessions/${sessionId}/despesas`, input),
  removeExpense: (sessionId: string, expenseId: string) =>
    apiClient.delete<{ removed: true }>(`/cash-closing/sessions/${sessionId}/despesas/${expenseId}`),
  setDeclaration: (sessionId: string, input: Record<string, unknown>) =>
    apiClient.post<unknown>(`/cash-closing/sessions/${sessionId}/declarations`, input),
  consolidate: (closingId: string) =>
    apiClient.post<unknown>(`/cash-closing/closings/${closingId}/consolidate`, {}),
  reopen: (closingId: string, justificativa: string) =>
    apiClient.post<unknown>(`/cash-closing/closings/${closingId}/reopen`, { justificativa }),
};

export const revenueApi = {
  options: () => apiClient.get<{
    methods: RevenueMethod[];
    stores: CashStore[];
    accounts: Array<{ id: string; name: string }>;
  }>('/revenue-declaration/options'),
  createMethod: (input: Record<string, unknown>) =>
    apiClient.post<RevenueMethod>('/revenue-declaration/methods', input),
  updateMethod: (id: string, input: Record<string, unknown>) =>
    apiClient.patch<RevenueMethod>(`/revenue-declaration/methods/${id}`, input),
  addStandalone: (input: Record<string, unknown>) =>
    apiClient.post<unknown>('/revenue-declaration/standalone', input),
  addDestination: (input: Record<string, unknown>) =>
    apiClient.post<unknown>('/revenue-declaration/treasury-destinations', input),
  consolidated: (lojaId: string, from: string, to: string) =>
    apiClient.get<unknown>(`/revenue-declaration/consolidated?lojaId=${encodeURIComponent(lojaId)}&from=${from}&to=${to}`),
};
