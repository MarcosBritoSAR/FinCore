import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Decimal from 'decimal.js';
import {
  ArrowDownLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  LoaderCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

import { ApiClientError } from '@/lib/api-client';
import { FinancialStructureSetup } from '@/financial-structure/financial-structure-setup';
import {
  cancelReceivableTitle,
  createReceivableTitle,
  fetchAllReceivableTitles,
  fetchReceivableOptions,
  fetchReceivableTitle,
  fetchReceivableTitles,
  initialReceivableFilters,
  renegotiateReceivableTitle,
  reverseReceivableSettlement,
  settleReceivableTitle,
  updateReceivableTitle,
  type ReceivableFilters,
  type ReceivableOptions,
  type ReceivableSettlement,
  type ReceivableStatus,
  type ReceivableTitle,
} from './receivables-api';
import './receivables.css';

const today = (): string => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function money(value: string): string {
  const [whole, cents] = new Decimal(value || '0').toFixed(2).split('.');
  return `R$ ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
}

function dateLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR').format(new Date(`${value.slice(0, 10)}T12:00:00`));
}

function errorText(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  return error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
}

function decimalInput(value: string): string {
  const normalized = value.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  return normalized.includes(',')
    ? normalized.replace(/\./g, '').replace(',', '.')
    : normalized;
}

type ValidationIssue = { path: string; message: string };

function validationIssues(error: unknown): ValidationIssue[] {
  if (!(error instanceof ApiClientError) || error.code !== 'VALIDATION_ERROR' || !Array.isArray(error.details)) {
    return [];
  }
  return error.details.flatMap((detail): ValidationIssue[] => {
    if (
      typeof detail === 'object'
      && detail !== null
      && 'path' in detail
      && typeof detail.path === 'string'
      && 'message' in detail
      && typeof detail.message === 'string'
    ) {
      return [{ path: detail.path, message: detail.message }];
    }
    return [];
  });
}

const statusNames: Record<ReceivableStatus, string> = {
  OPEN: 'Aberto',
  PARTIALLY_SETTLED: 'Parcialmente liquidado',
  SETTLED: 'Liquidado',
  RENEGOTIATED: 'Renegociado',
  CANCELED: 'Cancelado',
};

type ReportFormat = 'ANALYTICAL' | 'SYNTHETIC' | 'CONSOLIDATED';
type ReportGroup =
  | 'ISSUE_DATE'
  | 'STORE'
  | 'AGENT'
  | 'COST_CENTER'
  | 'DUE_DATE'
  | 'CUSTOMER'
  | 'DOCUMENT_SPECIES'
  | 'DOCUMENT_ORIGIN'
  | 'PAYMENT_DATE'
  | 'HOLDING'
  | 'CATEGORY';

const reportGroupNames: Record<ReportGroup, string> = {
  ISSUE_DATE: 'Emissão',
  STORE: 'Loja',
  AGENT: 'Agente',
  COST_CENTER: 'Centro de custo',
  DUE_DATE: 'Vencimento',
  CUSTOMER: 'Cliente',
  DOCUMENT_SPECIES: 'Espécie de documento',
  DOCUMENT_ORIGIN: 'Origem do documento',
  PAYMENT_DATE: 'Pagamento',
  HOLDING: 'Holding do cliente',
  CATEGORY: 'Categoria',
};

function reportGroupValue(title: ReceivableTitle, group: ReportGroup): string {
  switch (group) {
    case 'ISSUE_DATE': return title.issuedAt;
    case 'STORE': return title.storeName || 'Sem loja';
    case 'AGENT': return title.agentName || 'Sem agente';
    case 'COST_CENTER': return title.costCenterName || 'Sem centro de custo';
    case 'DUE_DATE': return title.dueAt;
    case 'CUSTOMER': return `${title.customer.code} · ${title.customer.name}`;
    case 'DOCUMENT_SPECIES': return title.documentSpeciesName || 'Sem espécie';
    case 'DOCUMENT_ORIGIN': return title.documentOriginName || 'Sem origem';
    case 'PAYMENT_DATE': return title.lastSettlementAt || 'Sem pagamento';
    case 'HOLDING': return title.customer.holdingName || 'Sem holding';
    case 'CATEGORY': return title.categoryName;
  }
}

function printReport({
  items,
  format,
  group,
  summary,
  showOurNumber,
  showNotes,
  showPaymentMethod,
}: {
  items: ReceivableTitle[];
  format: ReportFormat;
  group: ReportGroup;
  summary: 'PRINT' | 'NO_PRINT' | 'SUMMARY_ONLY';
  showOurNumber: boolean;
  showNotes: boolean;
  showPaymentMethod: boolean;
}): void {
  const reportWindow = window.open('', '_blank');
  if (!reportWindow) throw new Error('O navegador bloqueou a janela do relatório.');
  reportWindow.opener = null;
  const doc = reportWindow.document;
  doc.title = 'Relatório de Contas a Receber';
  const style = doc.createElement('style');
  style.textContent = 'body{font:12px Arial,sans-serif;color:#172033;padding:28px}h1{font-size:20px}p{color:#64748b}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{text-align:left;padding:7px;border-bottom:1px solid #dbe3ec}th{background:#f1f5f9}.total{font-weight:bold}.group{background:#e8eef5;font-weight:bold}';
  doc.head.append(style);

  const heading = doc.createElement('h1');
  heading.textContent = 'Relatório de Contas a Receber';
  doc.body.append(heading);
  const metadata = doc.createElement('p');
  metadata.textContent = `${new Intl.DateTimeFormat('pt-BR').format(new Date())} · ${format === 'ANALYTICAL' ? 'Analítico' : format === 'SYNTHETIC' ? 'Sintético' : 'Consolidado'} · Quebra por ${reportGroupNames[group]} · ${items.length} título(s)`;
  doc.body.append(metadata);

  const totalNominal = items.reduce((total, item) => total.plus(item.nominalAmount), new Decimal(0));
  const totalOpen = items.reduce((total, item) => total.plus(item.outstandingBalance), new Decimal(0));
  if (summary !== 'NO_PRINT') {
    const summaryLine = doc.createElement('p');
    summaryLine.className = 'total';
    summaryLine.textContent = `Valor nominal total: ${money(totalNominal.toFixed(2))} · Saldo em aberto: ${money(totalOpen.toFixed(2))}`;
    doc.body.append(summaryLine);
  }
  if (summary === 'SUMMARY_ONLY') {
    reportWindow.focus();
    reportWindow.print();
    return;
  }

  const table = doc.createElement('table');
  const head = doc.createElement('thead');
  const header = doc.createElement('tr');
  const columns = format === 'CONSOLIDATED'
    ? [reportGroupNames[group], 'Títulos', 'Valor nominal', 'Saldo em aberto']
    : format === 'SYNTHETIC'
      ? ['Documento', 'Cliente', 'Vencimento', 'Valor nominal', 'Saldo em aberto']
      : ['Documento', 'Cliente', 'Emissão', 'Vencimento', 'Pagamento', 'Valor nominal', 'Saldo', ...(showOurNumber ? ['Nosso número'] : []), ...(showPaymentMethod ? ['Forma de pagamento'] : []), ...(showNotes ? ['Observações'] : [])];
  for (const column of columns) {
    const cell = doc.createElement('th');
    cell.textContent = column;
    header.append(cell);
  }
  head.append(header);
  table.append(head);
  const body = doc.createElement('tbody');

  if (format === 'CONSOLIDATED') {
    const grouped = new Map<string, { count: number; nominal: Decimal; open: Decimal }>();
    for (const item of items) {
      const key = reportGroupValue(item, group);
      const current = grouped.get(key) ?? { count: 0, nominal: new Decimal(0), open: new Decimal(0) };
      current.count += 1;
      current.nominal = current.nominal.plus(item.nominalAmount);
      current.open = current.open.plus(item.outstandingBalance);
      grouped.set(key, current);
    }
    for (const [key, values] of [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right, 'pt-BR'))) {
      const row = doc.createElement('tr');
      for (const value of [key, String(values.count), money(values.nominal.toFixed(2)), money(values.open.toFixed(2))]) {
        const cell = doc.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
  } else {
    const sorted = [...items].sort((left, right) =>
      reportGroupValue(left, group).localeCompare(reportGroupValue(right, group), 'pt-BR'),
    );
    let activeGroup = '';
    for (const item of sorted) {
      const groupName = reportGroupValue(item, group);
      if (groupName !== activeGroup) {
        activeGroup = groupName;
        const groupRow = doc.createElement('tr');
        groupRow.className = 'group';
        const groupCell = doc.createElement('td');
        groupCell.colSpan = columns.length;
        groupCell.textContent = `${reportGroupNames[group]}: ${groupName}`;
        groupRow.append(groupCell);
        body.append(groupRow);
      }
      const row = doc.createElement('tr');
      const values = format === 'SYNTHETIC'
        ? [
          item.documentNumber,
          `${item.customer.code} · ${item.customer.name}`,
          dateLabel(item.dueAt),
          money(item.nominalAmount),
          money(item.outstandingBalance),
        ]
        : [
          item.documentNumber,
          `${item.customer.code} · ${item.customer.name}`,
          dateLabel(item.issuedAt),
          dateLabel(item.dueAt),
          dateLabel(item.lastSettlementAt),
          money(item.nominalAmount),
          money(item.outstandingBalance),
          ...(showOurNumber ? [item.ourNumber || '—'] : []),
          ...(showPaymentMethod ? [item.settlements?.find((entry) => !entry.reversal)?.paymentMethod ?? '—'] : []),
          ...(showNotes ? [item.notes || '—'] : []),
        ];
      for (const value of values) {
        const cell = doc.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
  }
  table.append(body);
  doc.body.append(table);
  reportWindow.focus();
  reportWindow.print();
}

type ModalKind = 'title' | 'receive' | 'cancel' | 'renegotiate' | 'reverse' | 'details' | null;

export function ReceivablesPage({ canManage }: { canManage: boolean }) {
  const [filters, setFilters] = useState(initialReceivableFilters);
  const [draft, setDraft] = useState(initialReceivableFilters);
  const [options, setOptions] = useState<ReceivableOptions | null>(null);
  const [items, setItems] = useState<ReceivableTitle[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<ModalKind>(null);
  const [selected, setSelected] = useState<ReceivableTitle | null>(null);
  const [selectedSettlement, setSelectedSettlement] = useState<ReceivableSettlement | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [toast, setToast] = useState('');
  const [format, setFormat] = useState<ReportFormat>('ANALYTICAL');
  const [group, setGroup] = useState<ReportGroup>('DUE_DATE');
  const [summary, setSummary] = useState<'PRINT' | 'NO_PRINT' | 'SUMMARY_ONLY'>('PRINT');
  const [showOurNumber, setShowOurNumber] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [showPaymentMethod, setShowPaymentMethod] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [titleFieldErrors, setTitleFieldErrors] = useState<Record<string, string>>({});
  const [titleFormError, setTitleFormError] = useState('');
  const [titleStoreName, setTitleStoreName] = useState('');

  const loadTitles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchReceivableTitles(filters);
      setItems(result.items);
      setPagination(result.pagination);
    } catch (loadError) {
      setItems([]);
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadOptions = useCallback(async () => {
    try {
      setOptions(await fetchReceivableOptions());
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, []);

  useEffect(() => { void loadOptions(); }, [loadOptions]);
  useEffect(() => { void loadTitles(); }, [loadTitles]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3500);
  };
  const updateDraft = <K extends keyof ReceivableFilters>(key: K, value: ReceivableFilters[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilters({ ...draft, page: 1 });
  };
  const refresh = async (message?: string) => {
    await Promise.all([loadTitles(), loadOptions()]);
    if (message) notify(message);
  };
  const openDetails = async (item: ReceivableTitle) => {
    setError('');
    try {
      setSelected(await fetchReceivableTitle(item.id));
      setModal('details');
    } catch (loadError) {
      setError(errorText(loadError));
    }
  };

  const pageTotals = useMemo(() => ({
    open: items.filter((item) => ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status))
      .reduce((total, item) => total.plus(item.outstandingBalance), new Decimal(0)),
    overdue: items.filter((item) => item.dueAt < today() && ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status))
      .reduce((total, item) => total.plus(item.outstandingBalance), new Decimal(0)),
    received: items.flatMap((item) => item.settlements ?? [])
      .filter((entry) => !entry.reversal && entry.paymentDate.slice(0, 7) === today().slice(0, 7))
      .reduce((total, entry) => total.plus(entry.amount), new Decimal(0)),
  }), [items]);

  const submitTitle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTitleFieldErrors({});
    setTitleFormError('');
    const data = new FormData(event.currentTarget);
    const optional = (key: string) => String(data.get(key) ?? '').trim() || undefined;
    const input = {
      documentNumber: String(data.get('documentNumber') ?? '').trim(),
      description: String(data.get('description') ?? '').trim(),
      type: String(data.get('type') ?? 'EFFECTIVE'),
      issuedAt: String(data.get('issuedAt') ?? ''),
      competenceAt: String(data.get('competenceAt') ?? ''),
      dueAt: String(data.get('dueAt') ?? ''),
      nominalAmount: decimalInput(String(data.get('nominalAmount') ?? '')),
      customerCode: String(data.get('customerCode') ?? '').trim(),
      customerName: String(data.get('customerName') ?? '').trim(),
      customerPersonType: String(data.get('customerPersonType') ?? ''),
      customerTaxDocument: optional('customerTaxDocument'),
      holdingName: optional('holdingName'),
      storeName: optional('storeName'),
      agentName: optional('agentName'),
      agentPersonType: optional('agentPersonType'),
      categoryName: String(data.get('categoryName') ?? '').trim(),
      costCenterName: optional('costCenterName'),
      documentSpeciesName: optional('documentSpeciesName'),
      documentOriginName: optional('documentOriginName'),
      ourNumber: optional('ourNumber'),
      notes: optional('notes'),
    };
    try {
      if (selected) await updateReceivableTitle(selected.id, input);
      else await createReceivableTitle(input);
      setModal(null);
      setSelected(null);
      await refresh(selected ? 'Título atualizado.' : 'Título cadastrado.');
    } catch (submitError) {
      const issues = validationIssues(submitError);
      if (issues.length > 0) {
        const fieldErrors: Record<string, string> = {};
        const generalErrors: string[] = [];
        for (const issue of issues) {
          if (issue.path) fieldErrors[issue.path] = issue.message;
          else generalErrors.push(issue.message);
        }
        setTitleFieldErrors(fieldErrors);
        setTitleFormError(
          generalErrors.join(' ') || 'Revise os campos destacados e tente novamente.',
        );
      } else {
        setTitleFormError(errorText(submitError));
      }
    }
  };

  const titleFieldProps = (name: string) => ({
    'aria-invalid': Boolean(titleFieldErrors[name]),
    'aria-describedby': titleFieldErrors[name] ? `${name}-error` : undefined,
    onChange: () => {
      setTitleFieldErrors((current) => {
        if (!(name in current)) return current;
        const next = { ...current };
        delete next[name];
        return next;
      });
      setTitleFormError('');
    },
  });

  const submitOperation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !modal) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    try {
      if (modal === 'receive') {
        const amount = decimalInput(value('amount'));
        await settleReceivableTitle(selected.id, {
          paymentDate: value('paymentDate'),
          paymentMethod: value('paymentMethod'),
          accountId: value('accountId'),
          amount,
          idempotencyKey: window.crypto.randomUUID(),
        });
        await refresh('Recebimento registrado e saldo da conta atualizado.');
      } else if (modal === 'cancel') {
        await cancelReceivableTitle(selected.id, value('reason'));
        await refresh('Título cancelado com registro de auditoria.');
      } else if (modal === 'renegotiate') {
        await renegotiateReceivableTitle(selected.id, {
          dueAt: value('dueAt'),
          nominalAmount: decimalInput(value('nominalAmount')),
          reason: value('reason'),
        });
        await refresh('Renegociação registrada; o título original foi preservado.');
      } else if (modal === 'reverse' && selectedSettlement) {
        await reverseReceivableSettlement(selectedSettlement.id, {
          reason: value('reason'),
          idempotencyKey: window.crypto.randomUUID(),
        });
        await refresh('Estorno registrado no histórico e na conta financeira.');
      }
      setModal(null);
      setSelectedSettlement(null);
      if (selected) setSelected(await fetchReceivableTitle(selected.id));
    } catch (operationError) {
      setError(errorText(operationError));
    }
  };

  const exportPdf = async () => {
    setExporting(true);
    setError('');
    try {
      const reportItems = await fetchAllReceivableTitles(filters);
      printReport({ items: reportItems, format, group, summary, showOurNumber, showNotes, showPaymentMethod });
    } catch (printError) {
      setError(errorText(printError));
    } finally {
      setExporting(false);
    }
  };

  const openOperation = (kind: Exclude<ModalKind, 'title' | 'details' | null>, title: ReceivableTitle) => {
    setSelected(title);
    setModal(kind);
  };

  return (
    <div className="receivables-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">GESTÃO FINANCEIRA · ENTRADAS</div>
          <h1>Contas a receber</h1>
          <p>Consulte títulos persistidos, registre recebimentos e acompanhe saldos e histórico.</p>
        </div>
        <div className="receivables-head-actions">
          <button className="secondary" type="button" onClick={() => void exportPdf()} disabled={loading || exporting || pagination.total === 0}>
            {exporting ? <LoaderCircle className="auth-spinner" size={16} /> : <Printer size={16} />}
            {exporting ? 'Preparando relatório…' : 'Imprimir / Salvar em PDF'}
          </button>
          {canManage && <button className="primary" type="button" onClick={() => {
            setError('');
            setTitleFieldErrors({});
            setTitleFormError('');
            setTitleStoreName('');
            setSelected(null);
            setModal('title');
          }}>
            <Plus size={17} /> Novo título
          </button>}
        </div>
      </div>

      {error && <div className="receivables-error" role="alert">
        <span>{error}</span>
        <button className="secondary" type="button" onClick={() => void refresh()}>
          <RefreshCw size={15} /> Tentar novamente
        </button>
      </div>}

      <div className="metrics compact receivables-metrics">
        <Metric label="Saldo em aberto nesta página" value={money(pageTotals.open.toFixed(2))} sub="Títulos abertos e parciais" tone="green" icon={<ArrowDownLeft />} />
        <Metric label="Vencidos nesta página" value={money(pageTotals.overdue.toFixed(2))} sub="Requer atenção" tone="red" icon={<CalendarDays />} />
        <Metric label="Recebido no mês nesta página" value={money(pageTotals.received.toFixed(2))} sub="Regime de caixa" tone="blue" icon={<Check />} />
        <Metric label="Registros encontrados" value={String(pagination.total)} sub={`Página ${pagination.page} de ${Math.max(1, pagination.totalPages)}`} tone="purple" icon={<FileText />} />
      </div>

      <form className="card receivables-search-card" onSubmit={applyFilters}>
        <div className="receivables-toolbar">
          <div className="search">
            <Search size={17} />
            <input aria-label="Pesquisar títulos a receber" placeholder="Documento, cliente ou descrição" value={draft.q} onChange={(event) => updateDraft('q', event.target.value)} />
          </div>
          <button className="filter" type="button" onClick={() => setShowFilters((value) => !value)}>
            {showFilters ? 'Ocultar filtros' : 'Filtros e relatório'}
          </button>
          <button className="primary" type="submit"><Search size={15} /> Pesquisar</button>
          <button className="secondary" type="button" onClick={() => { setDraft(initialReceivableFilters); setFilters(initialReceivableFilters); }}>Limpar</button>
        </div>

        {showFilters && <div className="receivables-advanced">
          <fieldset className="receivables-status">
            <legend>Situação do título</legend>
            {([
              ['OPEN', 'Aberto'],
              ['RENEGOTIATED', 'Renegociado'],
              ['SETTLED', 'Liquidado'],
              ['CANCELED', 'Cancelado'],
              ['PARTIALLY_SETTLED', 'Parc. liquidado'],
            ] as const).map(([status, label]) => <label key={status}>
              <input type="checkbox" checked={draft.status.includes(status)} onChange={(event) =>
                updateDraft('status', event.target.checked
                  ? [...draft.status, status]
                  : draft.status.filter((current) => current !== status))
              } />
              {label}
            </label>)}
          </fieldset>

          <SelectFilter label="Loja" value={draft.store} options={options?.stores.map((store) => store.name) ?? []} onChange={(value) => updateDraft('store', value)} />
          <SelectFilter label="Agente" value={draft.agent} options={options?.agents ?? []} onChange={(value) => updateDraft('agent', value)} />
          <label>Cliente
            <select value={draft.customer} onChange={(event) => updateDraft('customer', event.target.value)}>
              <option value="">Todos</option>
              {options?.customers.map((customer) => <option key={customer.id} value={customer.name}>{customer.code} · {customer.name}</option>)}
            </select>
          </label>
          <SelectFilter label="Espécie de documento" value={draft.documentSpecies} options={options?.documentSpecies ?? []} onChange={(value) => updateDraft('documentSpecies', value)} />
          <SelectFilter label="Categoria" value={draft.category} options={options?.categories ?? []} onChange={(value) => updateDraft('category', value)} />
          <SelectFilter label="Centro de custo" value={draft.costCenter} options={options?.costCenters ?? []} onChange={(value) => updateDraft('costCenter', value)} />
          <SelectFilter label="Holding" value={draft.holding} options={options?.holdings ?? []} onChange={(value) => updateDraft('holding', value)} />
          <SelectFilter label="Origem do documento" value={draft.origin} options={options?.origins ?? []} onChange={(value) => updateDraft('origin', value)} />

          <DateRange label="Emissão" from={draft.issuedFrom} to={draft.issuedTo} onFrom={(value) => updateDraft('issuedFrom', value)} onTo={(value) => updateDraft('issuedTo', value)} />
          <DateRange label="Vencimento" from={draft.dueFrom} to={draft.dueTo} onFrom={(value) => updateDraft('dueFrom', value)} onTo={(value) => updateDraft('dueTo', value)} />
          <DateRange label="Pagamento" from={draft.paymentFrom} to={draft.paymentTo} onFrom={(value) => updateDraft('paymentFrom', value)} onTo={(value) => updateDraft('paymentTo', value)} />
          <label>Tipo
            <select value={draft.type} onChange={(event) => updateDraft('type', event.target.value as ReceivableFilters['type'])}>
              <option value="">Ambos</option><option value="EFFECTIVE">Efetivo</option><option value="FORECAST">Previsto</option>
            </select>
          </label>
          <label>Ordem
            <select value={draft.sort} onChange={(event) => updateDraft('sort', event.target.value as ReceivableFilters['sort'])}>
              <option value="ISSUE_DATE">Emissão</option><option value="CLIENT_CODE">Código do cliente</option>
              <option value="DUE_DATE">Vencimento</option><option value="CLIENT_NAME">Descrição do cliente</option>
              <option value="PAYMENT_DATE">Pagamento</option><option value="AMOUNT">Valor nominal</option>
            </select>
          </label>
          <label>Direção
            <select value={draft.order} onChange={(event) => updateDraft('order', event.target.value as ReceivableFilters['order'])}>
              <option value="asc">Ascendente</option><option value="desc">Descendente</option>
            </select>
          </label>

          <fieldset className="receivables-report-settings">
            <legend>Formato do relatório</legend>
            <label><input type="radio" name="report-format" checked={format === 'ANALYTICAL'} onChange={() => setFormat('ANALYTICAL')} /> Analítico</label>
            <label><input type="radio" name="report-format" checked={format === 'SYNTHETIC'} onChange={() => setFormat('SYNTHETIC')} /> Sintético</label>
            <label><input type="radio" name="report-format" checked={format === 'CONSOLIDATED'} onChange={() => setFormat('CONSOLIDATED')} /> Consolidado</label>
          </fieldset>
          <label>Quebra / agrupamento
            <select value={group} onChange={(event) => setGroup(event.target.value as ReportGroup)}>
              {Object.entries(reportGroupNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <fieldset className="receivables-report-settings">
            <legend>Resumo</legend>
            <label><input type="radio" name="report-summary" checked={summary === 'PRINT'} onChange={() => setSummary('PRINT')} /> Imprime</label>
            <label><input type="radio" name="report-summary" checked={summary === 'NO_PRINT'} onChange={() => setSummary('NO_PRINT')} /> Não imprime</label>
            <label><input type="radio" name="report-summary" checked={summary === 'SUMMARY_ONLY'} onChange={() => setSummary('SUMMARY_ONLY')} /> Somente resumo</label>
          </fieldset>
          <fieldset className="receivables-report-settings">
            <legend>Colunas adicionais</legend>
            <label><input type="checkbox" checked={showOurNumber} onChange={(event) => setShowOurNumber(event.target.checked)} /> Nosso número</label>
            <label><input type="checkbox" checked={showNotes} onChange={(event) => setShowNotes(event.target.checked)} /> Observações</label>
            <label><input type="checkbox" checked={showPaymentMethod} onChange={(event) => setShowPaymentMethod(event.target.checked)} /> Forma de pagamento</label>
          </fieldset>
        </div>}
      </form>

      <section className="card receivables-table-card">
        <div className="receivables-table-scroll">
          <table>
            <thead><tr><th>CLIENTE / DOCUMENTO</th><th>EMISSÃO</th><th>VENCIMENTO</th><th>VALOR / SALDO</th><th>STATUS</th><th>AÇÕES</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={6} className="receivables-empty"><LoaderCircle className="auth-spinner" size={19} /> Carregando títulos...</td></tr>
                : items.length === 0 ? <tr><td colSpan={6} className="receivables-empty">Nenhum título encontrado para os filtros aplicados.</td></tr>
                  : items.map((item) => <tr key={item.id}>
                    <td><div className="receivable-title-cell"><span className="receivable-icon"><ArrowDownLeft size={16} /></span><div><b>{item.customer.name}</b><small>{item.documentNumber} · {item.description}</small></div></div></td>
                    <td>{dateLabel(item.issuedAt)}</td>
                    <td>{dateLabel(item.dueAt)}{item.dueAt < today() && ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status) && <small className="receivable-overdue">Vencido</small>}</td>
                    <td><b>{money(item.nominalAmount)}</b><small>Saldo {money(item.outstandingBalance)}</small></td>
                    <td><span className={`receivable-pill ${item.status.toLowerCase()}`}>{statusNames[item.status]}</span></td>
                    <td className="receivable-actions">
                      <button className="table-action" type="button" onClick={() => void openDetails(item)}>Detalhes</button>
                      {canManage && ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status) && <button className="table-action" type="button" onClick={() => { setSelected(item); setModal('receive'); }}>Receber</button>}
                    </td>
                  </tr>)}
            </tbody>
          </table>
        </div>
        <div className="receivables-table-footer">
          <span>{pagination.total} título(s) · valores da página atual</span>
          <div>
            <button type="button" className="secondary" disabled={pagination.page <= 1 || loading} onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}><ChevronLeft size={15} /> Anterior</button>
            <span>Página {pagination.page} de {Math.max(1, pagination.totalPages)}</span>
            <button type="button" className="secondary" disabled={pagination.page >= pagination.totalPages || loading} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}>Próxima <ChevronRight size={15} /></button>
          </div>
        </div>
      </section>

      {modal && <div className="receivables-modal-backdrop">
        <section className="receivables-modal" role="dialog" aria-modal="true">
          <div className="receivables-modal-head">
            <div><div className="eyebrow">{modal === 'receive' ? 'BAIXA FINANCEIRA' : modal === 'details' ? 'HISTÓRICO E AUDITORIA' : 'CONTAS A RECEBER'}</div>
              <h2>{modal === 'title' ? selected ? 'Editar título' : 'Novo título a receber'
                : modal === 'receive' ? 'Registrar recebimento'
                  : modal === 'cancel' ? 'Cancelar título'
                    : modal === 'renegotiate' ? 'Renegociar título'
                      : modal === 'reverse' ? 'Estornar recebimento'
                        : 'Detalhes do título'}</h2></div>
            <button className="icon-btn" type="button" aria-label="Fechar" onClick={() => { setModal(null); setSelectedSettlement(null); }}><X size={18} /></button>
          </div>
          {modal === 'title' && <form className="receivables-form" onSubmit={(event) => void submitTitle(event)}>
            {titleFormError && <div className="receivables-form-error" role="alert">{titleFormError}</div>}
            <div className="receivables-form-grid">
              <TitleField name="documentNumber" label="Número do documento" errors={titleFieldErrors}><input {...titleFieldProps('documentNumber')} name="documentNumber" required defaultValue={selected?.documentNumber ?? ''} maxLength={100} /></TitleField>
              <TitleField name="description" label="Descrição" errors={titleFieldErrors}><input {...titleFieldProps('description')} name="description" required minLength={2} defaultValue={selected?.description ?? ''} maxLength={240} /></TitleField>
              <TitleField name="customerCode" label="Código do cliente" errors={titleFieldErrors}><input {...titleFieldProps('customerCode')} name="customerCode" required defaultValue={selected?.customer.code ?? ''} maxLength={40} /></TitleField>
              <TitleField name="customerName" label="Cliente / sacado" errors={titleFieldErrors}><input {...titleFieldProps('customerName')} name="customerName" required minLength={2} defaultValue={selected?.customer.name ?? ''} maxLength={160} /></TitleField>
              <TitleField name="customerPersonType" label="Tipo de pessoa do cliente" errors={titleFieldErrors}><select {...titleFieldProps('customerPersonType')} name="customerPersonType" required defaultValue={selected?.customer.personType ?? ''}><option value="" disabled>Selecione</option><option value="INDIVIDUAL">Pessoa física</option><option value="LEGAL_ENTITY">Pessoa jurídica</option></select></TitleField>
              <TitleField name="customerTaxDocument" label="CPF / CNPJ do cliente" errors={titleFieldErrors}><input {...titleFieldProps('customerTaxDocument')} name="customerTaxDocument" maxLength={14} inputMode="numeric" defaultValue={selected?.customer.taxDocument ?? ''} /></TitleField>
              <TitleField name="holdingName" label="Holding" errors={titleFieldErrors}><input {...titleFieldProps('holdingName')} name="holdingName" maxLength={120} defaultValue={selected?.customer.holdingName ?? ''} /></TitleField>
              <TitleField name="storeName" label="Loja" errors={titleFieldErrors}><select {...titleFieldProps('storeName')} name="storeName" required value={titleStoreName} onChange={(event) => { titleFieldProps('storeName').onChange(); setTitleStoreName(event.target.value); }}><option value="" disabled>Selecione</option>{options?.stores.map((store) => <option key={store.id} value={store.name}>{store.name}</option>)}</select></TitleField>
              <TitleField name="agentName" label="Agente" errors={titleFieldErrors}><input {...titleFieldProps('agentName')} name="agentName" maxLength={120} defaultValue={selected?.agentName ?? ''} /></TitleField>
              <TitleField name="agentPersonType" label="Tipo de pessoa do agente" errors={titleFieldErrors}><select {...titleFieldProps('agentPersonType')} name="agentPersonType" defaultValue={selected?.agentPersonType ?? ''}><option value="">Não se aplica</option><option value="INDIVIDUAL">Pessoa física</option><option value="LEGAL_ENTITY">Pessoa jurídica</option></select></TitleField>
              <TitleField name="categoryName" label="Categoria" errors={titleFieldErrors}><input {...titleFieldProps('categoryName')} name="categoryName" required minLength={2} maxLength={120} defaultValue={selected?.categoryName ?? 'Venda de mercadoria'} /></TitleField>
              <TitleField name="costCenterName" label="Centro de custo" errors={titleFieldErrors}><input {...titleFieldProps('costCenterName')} name="costCenterName" maxLength={120} defaultValue={selected?.costCenterName ?? ''} /></TitleField>
              <TitleField name="documentSpeciesName" label="Espécie do documento" errors={titleFieldErrors}><input {...titleFieldProps('documentSpeciesName')} name="documentSpeciesName" maxLength={120} defaultValue={selected?.documentSpeciesName ?? ''} /></TitleField>
              <TitleField name="documentOriginName" label="Origem do documento" errors={titleFieldErrors}><input {...titleFieldProps('documentOriginName')} name="documentOriginName" maxLength={120} defaultValue={selected?.documentOriginName ?? 'Inserção manual'} /></TitleField>
              <TitleField name="type" label="Tipo" errors={titleFieldErrors}><select {...titleFieldProps('type')} name="type" defaultValue={selected?.type ?? 'EFFECTIVE'}><option value="EFFECTIVE">Efetivo</option><option value="FORECAST">Previsto</option></select></TitleField>
              <TitleField name="issuedAt" label="Data de emissão" errors={titleFieldErrors}><input {...titleFieldProps('issuedAt')} name="issuedAt" type="date" required defaultValue={selected?.issuedAt ?? today()} /></TitleField>
              <TitleField name="competenceAt" label="Competência" errors={titleFieldErrors}><input {...titleFieldProps('competenceAt')} name="competenceAt" type="date" required defaultValue={selected?.competenceAt ?? today()} /></TitleField>
              <TitleField name="dueAt" label="Vencimento" errors={titleFieldErrors}><input {...titleFieldProps('dueAt')} name="dueAt" type="date" required defaultValue={selected?.dueAt ?? today()} /></TitleField>
              <TitleField name="nominalAmount" label="Valor nominal" errors={titleFieldErrors}><input {...titleFieldProps('nominalAmount')} name="nominalAmount" inputMode="decimal" required defaultValue={selected?.nominalAmount ?? ''} placeholder="0,00" /></TitleField>
              <TitleField name="ourNumber" label="Nosso número" errors={titleFieldErrors}><input {...titleFieldProps('ourNumber')} name="ourNumber" maxLength={100} defaultValue={selected?.ourNumber ?? ''} /></TitleField>
              <TitleField name="notes" label="Observações" errors={titleFieldErrors} className="receivables-notes"><textarea {...titleFieldProps('notes')} name="notes" defaultValue={selected?.notes ?? ''} maxLength={2000} /></TitleField>
            </div>
            <FinancialStructureSetup
              holdings={options?.financialHoldings ?? []}
              onCreated={async (store) => {
                setTitleStoreName(store.name);
                await loadOptions();
              }}
            />
            <ModalFooter onCancel={() => setModal(null)} submitLabel={selected ? 'Salvar alterações' : 'Criar título'} />
          </form>}
          {modal === 'receive' && selected && <form className="receivables-form" onSubmit={(event) => void submitOperation(event)}>
            <div className="receivables-modal-info"><b>{selected.customer.name} · {selected.documentNumber}</b><span>Saldo atual: {money(selected.outstandingBalance)}</span></div>
            <div className="receivables-form-grid">
              <label>Data do recebimento<input name="paymentDate" type="date" required defaultValue={today()} /></label>
              <label>Valor recebido<input name="amount" inputMode="decimal" required max={selected.outstandingBalance} defaultValue={selected.outstandingBalance} /></label>
              <label>Conta financeira<select name="accountId" required defaultValue=""><option value="" disabled>Selecione</option>{options?.accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · saldo {money(account.balance)}</option>)}</select></label>
              <label>Forma de pagamento<select name="paymentMethod" required defaultValue=""><option value="" disabled>Selecione</option>{options?.paymentMethods.map((method) => <option key={method}>{method}</option>)}</select></label>
            </div>
            <p className="receivables-note">O valor recebido reduz o saldo do título e credita a conta financeira pelo mesmo valor, sem taxas ou descontos separados.</p>
            <ModalFooter onCancel={() => setModal(null)} submitLabel="Confirmar recebimento" />
          </form>}
          {modal === 'details' && selected && <div className="receivables-details">
            <div className="receivables-modal-info"><b>{selected.customer.name} · {selected.documentNumber}</b><span>{selected.description}</span></div>
            <div className="receivables-detail-grid">
              <span>Status <b>{statusNames[selected.status]}</b></span><span>Valor nominal <b>{money(selected.nominalAmount)}</b></span>
              <span>Saldo pendente <b>{money(selected.outstandingBalance)}</b></span><span>Vencimento <b>{dateLabel(selected.dueAt)}</b></span>
            </div>
            <h3>Histórico de recebimentos</h3>
            {(selected.settlements ?? []).length === 0 ? <p className="receivables-note">Nenhum recebimento registrado.</p> : (selected.settlements ?? []).map((settlement) => <div className="receivables-settlement" key={settlement.id}>
              <div><b>{money(settlement.amount)} · {dateLabel(settlement.paymentDate)}</b><span>{settlement.paymentMethod} · {settlement.account.name} · {settlement.createdBy.name}</span>
                {settlement.reversal && <small>Estornado: {settlement.reversal.reason}</small>}</div>
              {canManage && !settlement.reversal && <button className="table-action" type="button" onClick={() => { setSelectedSettlement(settlement); setModal('reverse'); }}>Estornar</button>}
            </div>)}
            {canManage && selected.status === 'OPEN' && <div className="receivables-detail-actions">
              <button className="secondary" type="button" onClick={() => {
                setTitleFieldErrors({});
                setTitleFormError('');
                setTitleStoreName(selected.storeName ?? '');
                setModal('title');
              }}>Editar</button>
              <button className="secondary" type="button" onClick={() => setModal('renegotiate')}>Renegociar</button>
              <button className="secondary" type="button" onClick={() => setModal('cancel')}>Cancelar título</button>
            </div>}
            <ModalFooter onCancel={() => setModal(null)} submitLabel="Fechar" closeOnly />
          </div>}
          {['cancel', 'renegotiate', 'reverse'].includes(modal) && selected && <form className="receivables-form" onSubmit={(event) => void submitOperation(event)}>
            <div className="receivables-modal-info"><b>{selected.customer.name} · {selected.documentNumber}</b><span>Saldo atual: {money(selected.outstandingBalance)}</span></div>
            {modal === 'renegotiate' && <div className="receivables-form-grid">
              <label>Novo vencimento<input name="dueAt" type="date" required defaultValue={selected.dueAt} /></label>
              <label>Novo valor nominal<input name="nominalAmount" inputMode="decimal" required defaultValue={selected.nominalAmount} /></label>
            </div>}
            <label>Justificativa<textarea name="reason" required minLength={5} maxLength={500} /></label>
            {modal === 'reverse' && selectedSettlement && <p className="receivables-note">Estorno de {money(selectedSettlement.amount)} recebido em {dateLabel(selectedSettlement.paymentDate)}. O movimento original será preservado.</p>}
            <ModalFooter onCancel={() => setModal('details')} submitLabel={modal === 'cancel' ? 'Cancelar título' : modal === 'renegotiate' ? 'Confirmar renegociação' : 'Registrar estorno'} danger={modal === 'cancel' || modal === 'reverse'} />
          </form>}
        </section>
      </div>}
      {toast && <div className="toast"><Check size={17} />{toast}</div>}
    </div>
  );
}

function TitleField({
  name,
  label,
  errors,
  className,
  children,
}: {
  name: string;
  label: string;
  errors: Record<string, string>;
  className?: string;
  children: ReactNode;
}) {
  const fieldError = errors[name];
  return (
    <label className={[className, fieldError ? 'receivables-field-invalid' : ''].filter(Boolean).join(' ')}>
      {label}
      {children}
      {fieldError && <small className="receivables-field-error" id={`${name}-error`}>{fieldError}</small>}
    </label>
  );
}

function Metric({ label, value, sub, tone, icon }: { label: string; value: string; sub: string; tone: string; icon: ReactNode }) {
  return <div className="metric"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-copy"><span>{label}</span><strong>{value}</strong><small>{sub}</small></div></div>;
}

function SelectFilter({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <label>{label}<select value={value} onChange={(event) => onChange(event.target.value)}><option value="">Todos</option>{options.map((option) => <option key={option}>{option}</option>)}</select></label>;
}

function DateRange({ label, from, to, onFrom, onTo }: { label: string; from: string; to: string; onFrom: (value: string) => void; onTo: (value: string) => void }) {
  return <fieldset className="receivables-date-range"><legend>{label}</legend><label>Inicial<input type="date" value={from} onChange={(event) => onFrom(event.target.value)} /></label><label>Final<input type="date" value={to} onChange={(event) => onTo(event.target.value)} /></label></fieldset>;
}

function ModalFooter({ onCancel, submitLabel, danger = false, closeOnly = false }: { onCancel: () => void; submitLabel: string; danger?: boolean; closeOnly?: boolean }) {
  return <div className="receivables-modal-footer"><span><ShieldCheck size={14} /> Auditoria automática</span><div>
    {!closeOnly && <button className="secondary" type="button" onClick={onCancel}>Voltar</button>}
    <button className={danger ? 'receivables-danger' : 'primary'} type={closeOnly ? 'button' : 'submit'} onClick={closeOnly ? onCancel : undefined}>{submitLabel}</button>
  </div></div>;
}
