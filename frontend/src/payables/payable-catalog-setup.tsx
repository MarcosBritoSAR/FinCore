import { useState, type FormEvent } from 'react';

import { ApiClientError } from '@/lib/api-client';
import { createPayableCatalogEntry, type PayableCatalogType } from './payables-api';
import './payable-catalog-setup.css';

const catalogLabels: Record<PayableCatalogType, string> = {
  supplier: 'Fornecedor',
  category: 'Categoria de despesa',
  documentSpecies: 'Espécie do documento',
};

export function PayableCatalogSetup({
  onCreated,
}: {
  onCreated: (type: PayableCatalogType, name: string) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [type, setType] = useState<PayableCatalogType>('category');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const entry = await createPayableCatalogEntry(type, { name: name.trim() });
      await onCreated(type, entry.name);
      setName('');
      setExpanded(false);
    } catch (saveError) {
      setError(saveError instanceof ApiClientError || saveError instanceof Error
        ? saveError.message
        : 'Não foi possível cadastrar o atributo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="payable-catalog-setup">
      <button className="secondary" type="button" onClick={() => setExpanded((current) => !current)}>
        {expanded ? 'Cancelar cadastro' : 'Cadastrar fornecedor, categoria ou espécie'}
      </button>
      {expanded && (
        <form className="payable-catalog-setup-fields" onSubmit={(event) => void save(event)}>
          <label>Tipo de cadastro
            <select value={type} onChange={(event) => setType(event.target.value as PayableCatalogType)}>
              {Object.entries(catalogLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label>Nome
            <input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" type="submit" disabled={busy || name.trim().length < 2}>
            {busy ? 'Salvando…' : `Salvar ${catalogLabels[type].toLocaleLowerCase('pt-BR')}`}
          </button>
        </form>
      )}
    </section>
  );
}
