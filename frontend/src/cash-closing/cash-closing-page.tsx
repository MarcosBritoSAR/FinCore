import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Decimal from 'decimal.js';
import { Check, Plus, RefreshCw } from 'lucide-react';

import { cashClosingApi, revenueApi, type CashMatrix, type CashPoint, type CashStore, type RevenueMethod } from './cash-closing-api';
import './cash-closing.css';

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function money(value: string | number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}

export function CashClosingPage({ canManage, canReopen }: { canManage: boolean; canReopen: boolean }) {
  const [date, setDate] = useState(today());
  const [storeId, setStoreId] = useState('');
  const [stores, setStores] = useState<CashStore[]>([]);
  const [matrix, setMatrix] = useState<CashMatrix | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    void cashClosingApi.options().then((options) => {
      setStores(options.stores);
      if (options.stores[0]) setStoreId(options.stores[0].id);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as lojas.'));
  }, []);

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
    await cashClosingApi.consolidate(matrix.fechamentoDiarioId);
    await load();
  };

  const reopen = async () => {
    if (!matrix) return;
    const justificativa = window.prompt('Justificativa obrigatória para reabrir o fechamento:');
    if (!justificativa || justificativa.trim().length < 5) return;
    await cashClosingApi.reopen(matrix.fechamentoDiarioId, justificativa);
    await load();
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
          <div className="cash-matrix-wrap">
            <table className="cash-matrix">
              <thead>
                <tr>
                  <th>Modalidade</th>
                  {matrix.colunasCaixas.map((column) => (
                    <th key={column.sessaoId}>
                      {column.nomeCaixa}<br/><small>{column.operador ?? 'Sem operador'}</small>
                    </th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {matrix.linhasMeiosEntrada.map((method) => (
                  <tr key={method.meioEntradaId}>
                    <td>
                      <div className="cash-method"><b>{method.nome}</b><small>{method.natureza}</small></div>
                    </td>
                    {matrix.colunasCaixas.map((column) => {
                      const value = method.valoresPorSessao[column.sessaoId];
                      return (
                        <td key={column.sessaoId}>
                          {method.controlaSangriaGaveta && (
                            <small>Fechamento: {money(value?.fechamento ?? '0')}</small>
                          )}
                          <input
                            aria-label={`${method.nome} - ${column.nomeCaixa}`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={value?.valorTotal ?? '0.00'}
                            disabled={!canManage || matrix.status === 'CONSOLIDADO_FINANCEIRO'}
                            onBlur={(event) => void saveDeclaration(column.sessaoId, method.meioEntradaId, new Decimal(event.target.value || '0').toFixed(2))}
                          />
                        </td>
                      );
                    })}
                    <td><b>{money(method.totalDiaModalidade)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="cash-indicators">
            {matrix.colunasCaixas.map((column) => {
              const indicator = matrix.indicadoresPorSessao[column.sessaoId];
              return (
                <div className="cash-indicator" key={column.sessaoId}>
                  <b>{column.nomeCaixa}</b>
                  <span>TAC: {money(indicator?.totalArrecadadoCaixa ?? '0')}</span>
                  <span>Flash: {money(indicator?.conferenciaFlash ?? '0')}</span>
                  <span>Venda líquida: {money(indicator?.vendaLiquidaApurada ?? '0')}</span>
                  <span>Diferença: {money(indicator?.diferencaCaixa ?? '0')}</span>
                </div>
              );
            })}
          </div>

          <div className="cash-summary-grid">
            <div className="cash-summary"><span>Entradas no caixa</span><strong>{money(matrix.resumoFinanceiroPorModalidade.totalEntradasCaixa)}</strong></div>
            <div className="cash-summary"><span>Carteira a prazo</span><strong>{money(matrix.resumoFinanceiroPorModalidade.totalCarteiraPrazo)}</strong></div>
            <div className="cash-summary"><span>Faturamento bruto</span><strong>{money(matrix.resumoFinanceiroPorModalidade.faturamentoBrutoGeral)}</strong></div>
          </div>
        </>
      )}
    </>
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
