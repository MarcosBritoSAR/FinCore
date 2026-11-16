import { useState } from 'react';

import {
  createFinancialStore,
  type FinancialHolding,
  type FinancialStore,
} from './financial-structure-api';
import './financial-structure.css';

export function FinancialStructureSetup({
  holdings,
  onCreated,
}: {
  holdings: FinancialHolding[];
  onCreated: (store: FinancialStore) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [holdingId, setHoldingId] = useState('');
  const [cnpjRoot, setCnpjRoot] = useState('');
  const [legalName, setLegalName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const store = await createFinancialStore({
        name: storeName,
        ...(holdingId ? { holdingId } : { cnpjRoot, legalName }),
      });
      await onCreated(store);
      setStoreName('');
      setCnpjRoot('');
      setLegalName('');
      if (store.holdingId) setHoldingId(store.holdingId);
      setExpanded(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível cadastrar a Loja.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="financial-structure-setup">
      <button className="secondary" type="button" onClick={() => setExpanded((current) => !current)}>
        {expanded ? 'Cancelar cadastro de Loja' : 'Cadastrar Holding / Loja'}
      </button>
      {expanded && <div className="financial-structure-setup-fields">
        <label>Holding
          <select value={holdingId} onChange={(event) => setHoldingId(event.target.value)}>
            <option value="">Cadastrar nova Holding</option>
            {holdings.map((holding) => <option key={holding.id} value={holding.id}>{holding.legalName} · {holding.cnpjRoot}</option>)}
          </select>
        </label>
        {!holdingId && <>
          <label>Raiz do CNPJ (8 dígitos)<input inputMode="numeric" maxLength={8} required value={cnpjRoot} onChange={(event) => setCnpjRoot(event.target.value)} /></label>
          <label>Razão social<input required minLength={2} maxLength={160} value={legalName} onChange={(event) => setLegalName(event.target.value)} /></label>
        </>}
        <label>Nome da Loja<input required minLength={2} maxLength={120} value={storeName} onChange={(event) => setStoreName(event.target.value)} /></label>
        {error && <p className="financial-structure-setup-error" role="alert">{error}</p>}
        <button
          className="primary"
          type="button"
          disabled={busy || storeName.trim().length < 2 || (!holdingId && (!/^\d{8}$/.test(cnpjRoot) || legalName.trim().length < 2))}
          onClick={() => void save()}
        >
          {busy ? 'Salvando…' : 'Salvar Holding e Loja'}
        </button>
      </div>}
    </section>
  );
}
