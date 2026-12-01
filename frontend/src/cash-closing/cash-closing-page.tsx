import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Decimal from 'decimal.js';
import { Check, Plus, RefreshCw } from 'lucide-react';

import { cashClosingApi, revenueApi, type CashExpense, type CashMatrix, type CashPoint, type CashStore, type RevenueMethod } from './cash-closing-api';
import './cash-closing.css';

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function money(value: string | number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}

function digitsToDecimal(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '0.00';
  return `${digits.slice(0, -2).replace(/^0+(?=\d)/, '') || '0'}.${digits.slice(-2).padStart(2, '0')}`;
}

function decimalToDigits(value: string | null | undefined): string {
  if (!value) return '';
  const normalized = new Decimal(value || '0').toFixed(2);
  const [whole, cents] = normalized.split('.');
  return `${whole.replace(/\D/g, '')}${cents}`;
}

function MoneyInput({
  label,
  value,
  onSave,
  disabled = false,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(decimalToDigits(value));
  useEffect(() => setDraft(decimalToDigits(value)), [value]);

  const display = draft
    ? (() => {
        const decimal = digitsToDecimal(draft);
        const [whole, cents] = decimal.split('.');
        return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
      })()
    : '';

  return (
    <label>
      {label}
      <input
        type="text"
        inputMode="decimal"
        value={display}
        placeholder="0,00"
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
        onBlur={() => onSave(digitsToDecimal(draft))}
      />
    </label>
  );
}

export function CashClosingPage({ canManage, canReopen }: { canManage: boolean; canReopen: boolean }) {
  const [date, setDate] = useState(today());
  const [storeId, setStoreId] = useState('');
  const [stores, setStores] = useState<CashStore[]>([]);
  const [matrix, setMatrix] = useState<CashMatrix | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [points, setPoints] = useState<CashPoint[]>([]);
  const [operators, setOperators] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedPointId, setSelectedPointId] = useState('');
  const [selectedOperatorId, setSelectedOperatorId] = useState('');
  const [turn, setTurn] = useState('UNICO');
  const [reportOpen, setReportOpen] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    setError('');
    try {
      setMatrix(await cashClosingApi.getMatrix(storeId, date));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o fechamento.');
    } finally {
      setLoading(false);
    }
  }, [storeId, date]);

  useEffect(() => {
    void cashClosingApi.options(storeId || undefined).then((options) => {
      setStores(options.stores);
      setPoints(options.points);
      setOperators(options.operators);
      if (!storeId && options.stores[0]) setStoreId(options.stores[0].id);
      if (!selectedPointId && options.points[0]) setSelectedPointId(options.points[0].id);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as lojas.'));
  }, [storeId, selectedPointId]);

  useEffect(() => { void load(); }, [load]);

  const saveDeclaration = async (sessionId: string, methodId: string, value: string) => {
    if (!canManage) return;
    try {
      await cashClosingApi.setDeclaration(sessionId, {
        meioEntradaId: methodId,
        valorTotal: value,
        subLancamentos: [],
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar a declaração.');
    }
  };

  const consolidate = async () => {
    if (!matrix) return;
    if (!window.confirm('Consolidar o dia? Após consolidar, alterações exigem reabertura com justificativa.')) return;
    try {
      await cashClosingApi.consolidate(matrix.fechamentoDiarioId);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível consolidar o fechamento.');
    }
  };

  const reopen = async () => {
    if (!matrix) return;
    const justificativa = window.prompt('Justificativa obrigatória para reabrir o fechamento:');
    if (!justificativa || justificativa.trim().length < 5) return;
    try {
      await cashClosingApi.reopen(matrix.fechamentoDiarioId, justificativa);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível reabrir o fechamento.');
    }
  };

  const addSession = async () => {
    if (!matrix || !selectedPointId) return;
    try {
      await cashClosingApi.createSession(matrix.fechamentoDiarioId, {
        pontoCaixaId: selectedPointId,
        ...(selectedOperatorId ? { operadorId: selectedOperatorId } : {}),
        identificadorTurno: turn,
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível adicionar o caixa.');
    }
  };

  const saveSessionField = async (
    sessionId: string,
    field: 'suprimentoInicial' | 'fechamentoEmEspecie',
    value: string,
  ) => {
    if (!matrix) return;
    const indicator = matrix.indicadoresPorSessao[sessionId];
    const payload = {
      pontoCaixaId: matrix.colunasCaixas.find((item) => item.sessaoId === sessionId)?.pontoCaixaId,
      identificadorTurno: matrix.colunasCaixas.find((item) => item.sessaoId === sessionId)?.identificadorTurno ?? 'UNICO',
      semMovimento: false,
      suprimentoInicial: field === 'suprimentoInicial' ? value : indicator?.suprimentoInicial ?? '0',
      fechamentoEmEspecie: field === 'fechamentoEmEspecie' ? value : indicator?.fechamentoEmEspecie ?? '0',
      justificativaDif: '',
    };
    try {
      await cashClosingApi.updateSession(matrix.fechamentoDiarioId, sessionId, payload);
      await load();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '';
      if (message.toLowerCase().includes('justificativa')) {
        const justification = window.prompt('Informe a justificativa da sobra ou quebra:');
        if (!justification || justification.trim().length < 5) {
          setError('Justificativa obrigatória para saldo com sobra ou quebra.');
          return;
        }
        await cashClosingApi.updateSession(matrix.fechamentoDiarioId, sessionId, {
          ...payload,
          justificativaDif: justification,
        });
        await load();
      } else {
        setError(message || 'Não foi possível salvar o fechamento do caixa.');
      }
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">CONTROLE OPERACIONAL</div>
          <h1>Fechamento de caixas</h1>
          <p>Auditoria por turno, modalidades dinâmicas e apuração de sobras ou quebras.</p>
        </div>
        {matrix?.status === 'CONSOLIDADO_FINANCEIRO'
          ? canReopen && <button className="secondary" onClick={() => void reopen()}><RefreshCw size={16}/>Reabrir auditado</button>
          : canManage && <button className="primary" onClick={() => void consolidate()}><Check size={16}/>Consolidar dia</button>}
      </div>

      <div className="cash-toolbar">
        <label>Loja
          <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
            {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
        <label>Data
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <span className="cash-status pill">{loading ? 'Atualizando...' : matrix?.status.replaceAll('_', ' ')}</span>
      </div>
      {error && <div className="login-error" role="alert">{error}</div>}

      {matrix && (
        <>
          {canManage && matrix.status !== 'CONSOLIDADO_FINANCEIRO' && (
            <div className="cash-add-session">
              <label>Caixa
                <select value={selectedPointId} onChange={(event) => setSelectedPointId(event.target.value)}>
                  {points.map((point) => <option key={point.id} value={point.id}>{point.codigo} - {point.nome}</option>)}
                </select>
              </label>
              <label>Operador
                <select value={selectedOperatorId} onChange={(event) => setSelectedOperatorId(event.target.value)}>
                  <option value="">Sem operador</option>
                  {operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}</option>)}
                </select>
              </label>
              <label>Turno
                <input value={turn} onChange={(event) => setTurn(event.target.value)} />
              </label>
              <button className="primary" onClick={() => void addSession()}><Plus size={16}/>Adicionar caixa ao dia</button>
            </div>
          )}

          <div className="cash-session-list">
            {matrix.colunasCaixas.length === 0 && (
              <div className="cash-empty">Nenhum caixa lançado hoje. Use “Adicionar caixa ao dia” para começar.</div>
            )}
            {matrix.colunasCaixas.map((column) => {
              const indicator = matrix.indicadoresPorSessao[column.sessaoId];
              const editable = canManage && matrix.status !== 'CONSOLIDADO_FINANCEIRO';
              const expenses = matrix.despesasPorSessao?.[column.sessaoId] ?? [];
              return (
                <section className="cash-session-card" key={column.sessaoId}>
                  <header>
                    <div>
                      <b>{column.nomeCaixa}</b>
                      {canManage && matrix.status !== 'CONSOLIDADO_FINANCEIRO' ? (
                        <select
                          aria-label={`Operador - ${column.nomeCaixa}`}
                          value={operators.find((operator) => operator.name === column.operador)?.id ?? ''}
                          onChange={(event) => {
                            void cashClosingApi.updateSession(matrix.fechamentoDiarioId, column.sessaoId, {
                              pontoCaixaId: column.pontoCaixaId,
                              operadorId: event.target.value || undefined,
                              identificadorTurno: column.identificadorTurno,
                              semMovimento: false,
                              suprimentoInicial: indicator?.suprimentoInicial ?? '0',
                              fechamentoEmEspecie: indicator?.fechamentoEmEspecie ?? '0',
                            }).then(load);
                          }}
                        >
                          <option value="">Operador não informado</option>
                          {operators.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}</option>)}
                        </select>
                      ) : <small>{column.operador ?? 'Operador não informado'} · Turno {column.identificadorTurno}</small>}
                      <small>Turno {column.identificadorTurno}</small>
                    </div>
                    <span className="pill">{column.semMovimento ? 'Sem movimento' : 'Com movimento'}</span>
                  </header>
                  <div className="cash-session-fields">
                    <MoneyInput label="Suprimento inicial" value={indicator?.suprimentoInicial ?? '0'} disabled={!canManage || matrix.status === 'CONSOLIDADO_FINANCEIRO'} onSave={(value) => void saveSessionField(column.sessaoId, 'suprimentoInicial', value)} />
                    <MoneyInput label="Fechamento em espécie" value={indicator?.fechamentoEmEspecie ?? '0'} disabled={!canManage || matrix.status === 'CONSOLIDADO_FINANCEIRO'} onSave={(value) => void saveSessionField(column.sessaoId, 'fechamentoEmEspecie', value)} />
                    <MoneyInput
                      label="Sangria"
                      value="0"
                      disabled={!canManage || matrix.status === 'CONSOLIDADO_FINANCEIRO'}
                      onSave={(value) => {
                        if (new Decimal(value).lte(0)) return;
                        void cashClosingApi.addSangria(column.sessaoId, {
                          valor: value,
                          observacao: 'Sangria registrada no fechamento',
                        }).then(load).catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível registrar a sangria.'));
                      }}
                    />
                    {matrix.linhasMeiosEntrada
                      .filter((method) => method.controlaSangriaGaveta)
                      .map((method) => (
                        <MoneyInput
                          key={method.meioEntradaId}
                          label={`${method.nome} (vendas declaradas)`}
                          value={method.valoresPorSessao[column.sessaoId]?.valorTotal ?? '0'}
                          disabled={!editable}
                          onSave={(value) => void saveDeclaration(column.sessaoId, method.meioEntradaId, value)}
                        />
                      ))}
                    {matrix.linhasMeiosEntrada
                      .filter((method) => ['CARTAO_DEBITO', 'CARTAO_CREDITO', 'TRANSFERENCIA_INSTANT', 'VOUCHER_BENEFICIO', 'CARTEIRA_PRAZO'].includes(method.natureza))
                      .map((method) => {
                        const label = method.natureza === 'CARTAO_DEBITO' ? 'Débito' :
                          method.natureza === 'CARTAO_CREDITO' ? 'Crédito' :
                          method.natureza === 'TRANSFERENCIA_INSTANT' ? 'PIX' :
                          method.natureza === 'VOUCHER_BENEFICIO' ? 'Vale Alimentação' : 'Crediário';
                        const methodValue = method.valoresPorSessao[column.sessaoId];
                        return <MoneyInput key={method.meioEntradaId} label={label} value={methodValue?.valorTotal ?? '0'} disabled={!canManage || matrix.status === 'CONSOLIDADO_FINANCEIRO'} onSave={(value) => void saveDeclaration(column.sessaoId, method.meioEntradaId, value)} />;
                      })}
                  </div>
                  <CashExpenses
                    expenses={expenses}
                    editable={editable}
                    onAdd={async (input) => {
                      try {
                        await cashClosingApi.addExpense(column.sessaoId, input);
                        await load();
                      } catch (reason) {
                        setError(reason instanceof Error ? reason.message : 'Não foi possível registrar a despesa.');
                      }
                    }}
                    onRemove={async (expenseId) => {
                      try {
                        await cashClosingApi.removeExpense(column.sessaoId, expenseId);
                        await load();
                      } catch (reason) {
                        setError(reason instanceof Error ? reason.message : 'Não foi possível remover a despesa.');
                      }
                    }}
                  />
                  {indicator?.justificativaDif && <p className="cash-justification">Justificativa: {indicator.justificativaDif}</p>}
                  <div className="cash-session-totals">
                    <span>Sangrias <b>{money(indicator?.totalSangrias ?? '0')}</b></span>
                    <span>Despesas <b>{money(indicator?.totalDespesas ?? '0')}</b></span>
                    <span>Quebra / sobra <b>{money(indicator?.diferencaCaixa ?? '0')}</b></span>
                    <span>TAC <b>{money(indicator?.totalArrecadadoCaixa ?? '0')}</b></span>
                    <span>Flash <b>{money(indicator?.conferenciaFlash ?? '0')}</b></span>
                    <span>Venda líquida <b>{money(indicator?.vendaLiquidaApurada ?? '0')}</b></span>
                  </div>
                </section>
              );
            })}
          </div>

          <button className="secondary" style={{ marginTop: 16 }} onClick={() => setReportOpen(true)}>
            <Check size={16}/>Relatório geral do dia
          </button>
          {reportOpen && <DailyCashReport matrix={matrix} onClose={() => setReportOpen(false)} />}
        </>
      )}
    </>
  );
}

function CashExpenses({
  expenses,
  editable,
  onAdd,
  onRemove,
}: {
  expenses: CashExpense[];
  editable: boolean;
  onAdd: (input: { valor: string; descricao: string; documento?: string }) => Promise<void>;
  onRemove: (expenseId: string) => Promise<void>;
}) {
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [documento, setDocumento] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = valor.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized) || new Decimal(normalized).lte(0)) return;
    await onAdd({ valor: new Decimal(normalized).toFixed(2), descricao, ...(documento ? { documento } : {}) });
    setValor('');
    setDescricao('');
    setDocumento('');
  };
  return (
    <div className="cash-expenses">
      <b>Despesas pagas com dinheiro do caixa</b>
      {expenses.length === 0 && <small>Nenhuma despesa registrada.</small>}
      {expenses.map((expense) => (
        <div className="cash-expense-row" key={expense.id}>
          <span>{expense.descricao}{expense.documento ? ` · doc. ${expense.documento}` : ''}</span>
          <b>{money(expense.valor)}</b>
          {editable && <button type="button" className="ghost" aria-label={`Remover despesa ${expense.descricao}`} onClick={() => void onRemove(expense.id)}>Remover</button>}
        </div>
      ))}
      {editable && (
        <form className="cash-expense-form" onSubmit={(event) => void submit(event)}>
          <input aria-label="Valor da despesa" placeholder="Valor (ex.: 45,90)" inputMode="decimal" required value={valor} onChange={(event) => setValor(event.target.value)} />
          <input aria-label="Descrição da despesa" placeholder="Descrição" required minLength={3} maxLength={200} value={descricao} onChange={(event) => setDescricao(event.target.value)} />
          <input aria-label="Documento da despesa" placeholder="Nº documento (opcional)" maxLength={80} value={documento} onChange={(event) => setDocumento(event.target.value)} />
          <button className="secondary" type="submit"><Plus size={14}/>Adicionar</button>
        </form>
      )}
    </div>
  );
}

function DailyCashReport({ matrix, onClose }: { matrix: CashMatrix; onClose: () => void }) {
  const report = matrix.relatorioGeralDia;
  if (!report) return null;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal cash-report-modal" role="dialog" aria-modal="true" aria-label="Relatório geral do dia">
        <div className="modal-head">
          <div><div className="eyebrow">RELATÓRIO DO DIA</div><h2>Fechamento consolidado</h2></div>
          <button className="icon-btn" onClick={onClose}>×</button>
        </div>

        <h3>Detalhamento por caixa</h3>
        <div className="cash-report-table-wrap">
          <table className="cash-report-table">
            <thead>
              <tr>
                <th>Caixa</th><th>Sangrias</th><th>Espécie</th><th>Débito</th><th>Crédito</th>
                <th>PIX</th><th>Vale</th><th>Crediário</th><th>Quebra/Sobra</th>
              </tr>
            </thead>
            <tbody>
              {report.porCaixa.map((item) => (
                <tr key={item.sessaoId}>
                  <td><b>{item.nomeCaixa}</b><small>{item.operador}</small></td>
                  <td>{money(item.sangrias)}</td><td>{money(item.fechamentoEmEspecie)}</td>
                  <td>{money(item.debito)}</td><td>{money(item.credito)}</td>
                  <td>{money(item.pix)}</td><td>{money(item.valeAlimentacao)}</td>
                  <td>{money(item.crediario)}</td><td>{money(item.quebraSobra)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3>Visão geral do faturamento</h3>
        <div className="cash-summary-grid">
          <div className="cash-summary"><span>Dinheiro · sangrias + espécie</span><strong>{money(report.consolidado.totalDinheiro)}</strong></div>
          <div className="cash-summary"><span>Cartões · débito + crédito</span><strong>{money(report.consolidado.totalCartoes)}</strong></div>
          <div className="cash-summary"><span>PIX</span><strong>{money(report.consolidado.totalPix)}</strong></div>
          <div className="cash-summary"><span>Vale Alimentação</span><strong>{money(report.consolidado.totalVales)}</strong></div>
          <div className="cash-summary"><span>Crediário · carteira a prazo</span><strong>{money(report.consolidado.totalCrediario)}</strong></div>
          <div className="cash-summary cash-total"><span>Faturamento total do dia</span><strong>{money(report.consolidado.faturamentoTotalDia)}</strong></div>
        </div>
      </section>
    </div>
  );
}

export function CashConfigurationPage({ canManage }: { canManage: boolean }) {
  const [tab, setTab] = useState<'points' | 'methods'>('points');
  const [stores, setStores] = useState<CashStore[]>([]);
  const [storeId, setStoreId] = useState('');
  const [points, setPoints] = useState<CashPoint[]>([]);
  const [methods, setMethods] = useState<RevenueMethod[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [cashOptions, revenueOptions] = await Promise.all([
        cashClosingApi.options(storeId || undefined),
        revenueApi.options(),
      ]);
      setStores(cashOptions.stores);
      setPoints(cashOptions.points);
      setMethods(revenueOptions.methods);
      if (!storeId && cashOptions.stores[0]) setStoreId(cashOptions.stores[0].id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as configurações.');
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">CONFIGURAÇÕES</div><h1>Caixas e formas de entrada</h1><p>Cadastros dinâmicos por loja e comportamento financeiro.</p></div>
      </div>
      {error && <div className="login-error">{error}</div>}
      <div className="cash-settings-tabs">
        <button className={tab === 'points' ? 'active' : ''} onClick={() => setTab('points')}>Meus caixas</button>
        <button className={tab === 'methods' ? 'active' : ''} onClick={() => setTab('methods')}>Formas de entrada</button>
      </div>
      <label>Loja
        <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
          {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
      </label>
      {tab === 'points' ? (
        <PointConfig storeId={storeId} points={points} canManage={canManage} reload={load} />
      ) : (
        <MethodConfig storeId={storeId} methods={methods} canManage={canManage} reload={load} />
      )}
    </>
  );
}

function PointConfig({ storeId, points, canManage, reload }: { storeId: string; points: CashPoint[]; canManage: boolean; reload: () => Promise<void> }) {
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!storeId || !canManage) return;
    await cashClosingApi.createPoint(storeId, { codigo, nome, ativo: true, ordemExibicao: points.length });
    setCodigo('');
    setNome('');
    await reload();
  };
  return (
    <div className="cash-config-grid">
      <form className="card" onSubmit={submit}>
        <h2>Novo ponto de caixa</h2>
        <div className="cash-form-grid" style={{ marginTop: 14 }}>
          <label>Código<input value={codigo} onChange={(event) => setCodigo(event.target.value)} required /></label>
          <label>Nome<input value={nome} onChange={(event) => setNome(event.target.value)} required /></label>
        </div>
        {canManage && <button className="primary" style={{ marginTop: 12 }}><Plus size={16}/>Adicionar</button>}
      </form>
      <div className="cash-config-list">
        {points.map((point) => (
          <div className="cash-config-row" key={point.id}>
            <div><b>{point.codigo} · {point.nome}</b><small>{point.ativo ? 'Ativo' : 'Inativo'}</small></div>
            {canManage && <button onClick={() => void cashClosingApi.updatePoint(point.id, { codigo: point.codigo, nome: point.nome, ativo: !point.ativo, ordemExibicao: point.ordemExibicao }).then(reload)}>{point.ativo ? 'Inativar' : 'Ativar'}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

function MethodConfig({ storeId, methods, canManage, reload }: { storeId: string; methods: RevenueMethod[]; canManage: boolean; reload: () => Promise<void> }) {
  const [nome, setNome] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;
    await revenueApi.createMethod({
      nome,
      natureza: 'CUSTOMIZADO',
      controlaSangriaGaveta: false,
      compoeTotalCaixa: true,
      permiteMultiplosLotes: true,
      obrigatorioNoFechamento: false,
      ordemExibicao: methods.length,
      ativo: true,
      lojaId: storeId,
    });
    setNome('');
    await reload();
  };
  return (
    <div className="cash-config-grid">
      <form className="card" onSubmit={submit}>
        <h2>Nova modalidade</h2>
        <label style={{ display: 'grid', gap: 6, marginTop: 14 }}>Nome<input value={nome} onChange={(event) => setNome(event.target.value)} required /></label>
        {canManage && <button className="primary" style={{ marginTop: 12 }}><Plus size={16}/>Adicionar</button>}
      </form>
      <div className="cash-config-list">
        {methods.map((method) => (
          <div className="cash-config-row" key={method.id}>
            <div><b>{method.nome}</b><small>{method.natureza} · {method.ativo ? 'Ativa' : 'Inativa'}</small></div>
            {canManage && <button onClick={() => void revenueApi.updateMethod(method.id, { nome: method.nome, natureza: method.natureza, controlaSangriaGaveta: method.controlaSangriaGaveta, compoeTotalCaixa: method.compoeTotalCaixa, permiteMultiplosLotes: method.permiteMultiplosLotes, obrigatorioNoFechamento: method.obrigatorioNoFechamento, ordemExibicao: method.ordemExibicao, ativo: !method.ativo, lojaId: method.lojaId }).then(reload)}>{method.ativo ? 'Inativar' : 'Ativar'}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
