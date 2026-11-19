import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';

import { cashClosingApi, revenueApi, type CashStore, type RevenueMethod } from './cash-closing-api';
import './cash-closing.css';

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

interface Consolidated {
  porModalidade: Array<{ nome: string; declarado: string; sistema: string; divergencia: string }>;
  porGrupoLiquidez: Array<{ grupo: string; valor: string }>;
  porCaixa: Array<{ nome: string; valor: string }>;
  porOperador: Array<{ nome: string; valor: string }>;
  receitasAvulsas: string;
  destinacoesFisicas: string;
  totalDeclarado: string;
}

export function RevenueTreasuryPage({ canManage }: { canManage: boolean }) {
  const [stores, setStores] = useState<CashStore[]>([]);
  const [storeId, setStoreId] = useState('');
  const [methods, setMethods] = useState<RevenueMethod[]>([]);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [consolidated, setConsolidated] = useState<Consolidated | null>(null);
  const [closingId, setClosingId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      const [cashOptions, revenueOptions, matrix, report] = await Promise.all([
        cashClosingApi.options(storeId),
        revenueApi.options(),
        cashClosingApi.getMatrix(storeId, to),
        revenueApi.consolidated(storeId, from, to),
      ]);
      setStores(cashOptions.stores);
      setMethods(revenueOptions.methods);
      setClosingId(matrix.fechamentoDiarioId);
      setConsolidated(report as Consolidated);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as receitas.');
    }
  }, [storeId, from, to]);

  useEffect(() => {
    void cashClosingApi.options().then((options) => {
      setStores(options.stores);
      if (options.stores[0]) setStoreId(options.stores[0].id);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as lojas.'));
  }, []);

  useEffect(() => { void load(); }, [load]);

  const addStandalone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!closingId) return;
    await revenueApi.addStandalone({
      fechamentoDiarioId: closingId,
      meioEntradaId: form.get('method'),
      valor: String(form.get('value')),
      descricao: String(form.get('description') || ''),
    });
    event.currentTarget.reset();
    await load();
  };

  const addDestination = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!closingId) return;
    await revenueApi.addDestination({
      fechamentoDiarioId: closingId,
      contaDestino: String(form.get('destination')),
      valor: String(form.get('value')),
      observacaoDeposito: String(form.get('description') || ''),
      dataTransferencia: String(form.get('date')),
    });
    event.currentTarget.reset();
    await load();
  };

  const fmt = (value: string) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">TESOURARIA</div><h1>Receitas e conciliação</h1><p>Receitas avulsas, destinos do numerário e comparação declarado versus sistema.</p></div>
      </div>
      {error && <div className="login-error">{error}</div>}
      <div className="cash-toolbar">
        <label>Loja<select value={storeId} onChange={(event) => setStoreId(event.target.value)}>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label>De<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>Até<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      </div>

      {consolidated && (
        <div className="cash-summary-grid">
          <div className="cash-summary"><span>Total declarado</span><strong>{fmt(consolidated.totalDeclarado)}</strong></div>
          <div className="cash-summary"><span>Receitas avulsas</span><strong>{fmt(consolidated.receitasAvulsas)}</strong></div>
          <div className="cash-summary"><span>Destinações físicas</span><strong>{fmt(consolidated.destinacoesFisicas)}</strong></div>
        </div>
      )}

      <div className="cash-drawer">
        {canManage && (
          <form className="card" onSubmit={addStandalone}>
            <h2>Receita avulsa</h2>
            <div className="cash-form-grid" style={{ marginTop: 14 }}>
              <label>Modalidade<select name="method" required>{methods.map((method) => <option key={method.id} value={method.id}>{method.nome}</option>)}</select></label>
              <label>Valor<input name="value" type="number" step="0.01" min="0" required /></label>
              <label style={{ gridColumn: '1 / -1' }}>Descrição<input name="description" /></label>
            </div>
            <button className="primary" style={{ marginTop: 12 }}><Plus size={16}/>Lançar receita</button>
          </form>
        )}
        {canManage && (
          <form className="card" onSubmit={addDestination}>
            <h2>Destinação do numerário</h2>
            <div className="cash-form-grid" style={{ marginTop: 14 }}>
              <label>Destino<select name="destination" required><option>Caixa Interno</option><option>Depósito Bancário</option></select></label>
              <label>Valor<input name="value" type="number" step="0.01" min="0" required /></label>
              <label>Data<input name="date" type="date" defaultValue={today()} required /></label>
              <label>Observação<input name="description" /></label>
            </div>
            <button className="primary" style={{ marginTop: 12 }}><Plus size={16}/>Registrar destinação</button>
          </form>
        )}
      </div>

      {consolidated && (
        <div className="cash-config-grid" style={{ marginTop: 16 }}>
          <div className="cash-config-list">
            <h2>Conciliação por modalidade</h2>
            {consolidated.porModalidade.map((item) => (
              <div className="cash-config-row" key={item.nome}>
                <div><b>{item.nome}</b><small>Declarado {fmt(item.declarado)} · Sistema {fmt(item.sistema)}</small></div>
                <b className={Number(item.divergencia) === 0 ? 'positive' : 'negative'}>{fmt(item.divergencia)}</b>
              </div>
            ))}
          </div>
          <div className="cash-config-list">
            <h2>Grupos de liquidez</h2>
            {consolidated.porGrupoLiquidez.map((item) => (
              <div className="cash-config-row" key={item.grupo}><div><b>{item.grupo}</b></div><b>{fmt(item.valor)}</b></div>
            ))}
            <h2 style={{ marginTop: 16 }}>Por caixa</h2>
            {consolidated.porCaixa.map((item) => (
              <div className="cash-config-row" key={item.nome}><div><b>{item.nome}</b></div><b>{fmt(item.valor)}</b></div>
            ))}
            <h2 style={{ marginTop: 16 }}>Por operador</h2>
            {consolidated.porOperador.map((item) => (
              <div className="cash-config-row" key={item.nome}><div><b>{item.nome}</b></div><b>{fmt(item.valor)}</b></div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
