import { FormEvent, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';

import { registrationsApi, type RegistrationRecord, type RegistrationsData } from './registrations-api';

type Tab =
  | 'holding' | 'store' | 'supplier' | 'customer' | 'agent'
  | 'account' | 'point' | 'paymentMethod' | 'category'
  | 'documentSpecies' | 'origin';

const tabs: Array<{ key: Tab; label: string }> = [
  { key: 'holding', label: 'Holdings' },
  { key: 'store', label: 'Lojas' },
  { key: 'supplier', label: 'Fornecedores' },
  { key: 'customer', label: 'Clientes' },
  { key: 'agent', label: 'Agentes' },
  { key: 'account', label: 'Contas correntes' },
  { key: 'point', label: 'Caixas' },
  { key: 'paymentMethod', label: 'Formas de entrada' },
  { key: 'category', label: 'Categorias' },
  { key: 'documentSpecies', label: 'Espécies documentais' },
  { key: 'origin', label: 'Origens' },
];

const dataKey: Record<Tab, keyof RegistrationsData> = {
  holding: 'holdings',
  store: 'stores',
  supplier: 'suppliers',
  customer: 'customers',
  agent: 'agents',
  account: 'accounts',
  point: 'points',
  paymentMethod: 'paymentMethods',
  category: 'categories',
  documentSpecies: 'documentSpecies',
  origin: 'origins',
};

export function RegistrationsPage({ canManage = true }: { canManage?: boolean }) {
  const [tab, setTab] = useState<Tab>('holding');
  const [data, setData] = useState<RegistrationsData | null>(null);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  const reload = async () => setData(await registrationsApi.list());

  useEffect(() => {
    void reload().catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os cadastros.'));
  }, []);

  useEffect(() => setFields({}), [tab]);

  const setField = (name: string, value: string) =>
    setFields((current) => ({ ...current, [name]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      let input: Record<string, unknown>;
      if (tab === 'holding') input = { cnpjRoot: fields.cnpjRoot, legalName: fields.name, taxRegime: fields.taxRegime || 'LUCRO REAL' };
      else if (tab === 'store') input = { name: fields.name, holdingId: fields.holdingId };
      else if (tab === 'customer') input = { code: fields.code, name: fields.name, personType: fields.personType || undefined, taxDocument: fields.taxDocument || undefined, holdingName: fields.holdingName || undefined };
      else if (tab === 'agent') input = { name: fields.name, personType: fields.personType || undefined, taxDocument: fields.taxDocument || undefined };
      else if (tab === 'account') input = { name: fields.name, openingDate: fields.openingDate, openingBalance: fields.openingBalance || '0' };
      else if (tab === 'point') input = { lojaId: fields.lojaId, codigo: fields.code, nome: fields.name, descricao: fields.description || undefined };
      else if (tab === 'paymentMethod') input = { lojaId: fields.lojaId || undefined, nome: fields.name, natureza: fields.nature, contaFinanceiraDestinoId: fields.accountId || undefined };
      else if (tab === 'category') input = { name: fields.name, nature: fields.nature };
      else input = { name: fields.name };
      await registrationsApi.create(tab, input);
      setFields({});
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar o cadastro.');
    }
  };

  const toggle = async (entity: Tab, record: RegistrationRecord) => {
    try {
      const active = record.active ?? record.ativo ?? false;
      await registrationsApi.setStatus(entity, record.id, !active);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível alterar o cadastro.');
    }
  };

  const records = data ? data[dataKey[tab]] : [];

  return (
    <>
      <div className="page-head"><div><div className="eyebrow">DADOS MESTRES</div><h1>Cadastros</h1><p>Cadastre e mantenha todas as entidades operacionais do sistema.</p></div></div>
      {error && <div className="login-error">{error}</div>}
      <div className="registrations-tabs">
        {tabs.map((item) => <button key={item.key} className={tab === item.key ? 'active' : ''} onClick={() => setTab(item.key)}>{item.label}</button>)}
      </div>
      <div className="registrations-layout" style={canManage ? undefined : { gridTemplateColumns: '1fr' }}>
        {canManage && <form className="card registrations-form" onSubmit={submit}>
          <h2>Novo cadastro</h2>
          {tab === 'holding' && <>
            <label>Razão social<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Raiz do CNPJ<input required pattern="[0-9]{8}" value={fields.cnpjRoot || ''} onChange={(e) => setField('cnpjRoot', e.target.value)} /></label>
            <label>Regime tributário<input value={fields.taxRegime || ''} onChange={(e) => setField('taxRegime', e.target.value)} /></label>
          </>}
          {tab === 'store' && <>
            <label>Nome da loja<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Holding<select required value={fields.holdingId || ''} onChange={(e) => setField('holdingId', e.target.value)}><option value="">Selecione</option>{data?.holdings.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.legalName}</option>)}</select></label>
          </>}
          {tab === 'customer' && <>
            <label>Código<input required value={fields.code || ''} onChange={(e) => setField('code', e.target.value)} /></label>
            <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Tipo<select value={fields.personType || ''} onChange={(e) => setField('personType', e.target.value)}><option value="">Não informado</option><option value="INDIVIDUAL">Pessoa física</option><option value="LEGAL_ENTITY">Pessoa jurídica</option></select></label>
            <label>CPF/CNPJ<input value={fields.taxDocument || ''} onChange={(e) => setField('taxDocument', e.target.value)} /></label>
            <label>Holding<input value={fields.holdingName || ''} onChange={(e) => setField('holdingName', e.target.value)} /></label>
          </>}
          {tab === 'agent' && <>
            <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Tipo<select value={fields.personType || ''} onChange={(e) => setField('personType', e.target.value)}><option value="">Não informado</option><option value="INDIVIDUAL">Pessoa física</option><option value="LEGAL_ENTITY">Pessoa jurídica</option></select></label>
            <label>CPF/CNPJ<input value={fields.taxDocument || ''} onChange={(e) => setField('taxDocument', e.target.value)} /></label>
          </>}
          {tab === 'account' && <>
            <label>Nome da conta<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Data de abertura<input required type="date" value={fields.openingDate || ''} onChange={(e) => setField('openingDate', e.target.value)} /></label>
            <label>Saldo inicial<input value={fields.openingBalance || '0'} onChange={(e) => setField('openingBalance', e.target.value)} /></label>
          </>}
          {tab === 'point' && <>
            <label>Loja<select required value={fields.lojaId || ''} onChange={(e) => setField('lojaId', e.target.value)}><option value="">Selecione</option>{data?.stores.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>Código<input required value={fields.code || ''} onChange={(e) => setField('code', e.target.value)} /></label>
            <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Descrição<input value={fields.description || ''} onChange={(e) => setField('description', e.target.value)} /></label>
          </>}
          {tab === 'paymentMethod' && <>
            <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Natureza<select required value={fields.nature || ''} onChange={(e) => setField('nature', e.target.value)}><option value="">Selecione</option><option value="ESPECIE_FISICA">Espécie física</option><option value="TRANSFERENCIA_INSTANT">Transferência instantânea</option><option value="CARTAO_DEBITO">Cartão de débito</option><option value="CARTAO_CREDITO">Cartão de crédito</option><option value="VOUCHER_BENEFICIO">Voucher/benefício</option><option value="CARTEIRA_PRAZO">Carteira a prazo</option><option value="CUSTOMIZADO">Customizado</option></select></label>
            <label>Loja<select value={fields.lojaId || ''} onChange={(e) => setField('lojaId', e.target.value)}><option value="">Todas</option>{data?.stores.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>Conta destino<select value={fields.accountId || ''} onChange={(e) => setField('accountId', e.target.value)}><option value="">Nenhuma</option>{data?.accounts.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          </>}
          {tab === 'category' && <>
            <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>
            <label>Natureza<select required value={fields.nature || ''} onChange={(e) => setField('nature', e.target.value)}><option value="">Selecione</option><option value="DEVEDORA">Despesas / devedora</option><option value="CREDORA">Receitas / credora</option></select></label>
          </>}
          {['supplier', 'documentSpecies', 'origin'].includes(tab) && <label>Nome<input required value={fields.name || ''} onChange={(e) => setField('name', e.target.value)} /></label>}
          <button className="primary" type="submit"><Plus size={16} />Adicionar</button>
        </form>}
        <div className="card registrations-list">
          <h2>Cadastros existentes</h2>
          {records.map((record) => {
            const active = record.active ?? record.ativo ?? false;
            const title = record.legalName || record.name || record.nome || record.code || record.codigo || '';
            const subtitle = record.cnpjRoot || record.nature || record.natureza || record.personType || '';
            return <div className="registrations-row" key={record.id}><div><b>{title}</b><small>{subtitle || (active ? 'Ativo' : 'Inativo')}</small></div>{canManage && <button className="secondary" type="button" onClick={() => void toggle(tab, record)}>{active ? 'Inativar' : 'Ativar'}</button>}</div>;
          })}
          {records.length === 0 && <p className="registrations-empty">Nenhum cadastro encontrado.</p>}
        </div>
      </div>
    </>
  );
}
