import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Decimal from 'decimal.js';
import {
  ArrowUp,
  Banknote,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';

import { ApiClientError } from '@/lib/api-client';
import { FinancialStructureSetup } from '@/financial-structure/financial-structure-setup';
import { PayableCatalogSetup } from './payable-catalog-setup';
import {
  cancelPayableTitle,
  createFinancialAccount,
  createPayableTitle,
  fetchAccountMovements,
  fetchPayableOptions,
  fetchPayableTitle,
  fetchPayableTitles,
  initialPayableFilters,
  renegotiatePayableTitle,
  reversePayableSettlement,
  settlePayableTitle,
  updatePayableTitle,
  type AccountMovement,
  type PayableFilters,
  type PayableCatalogType,
  type PayableOptions,
  type PayableSettlement,
  type PayableStatus,
  type PayableTitle,
} from './payables-api';
import './payables.css';

const today = (): string => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function formatMoney(value: string): string {
  const fixed = new Decimal(decimalInput(value) || '0').toFixed(2);
  const [whole, cents] = fixed.split('.');
  return `R$ ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR').format(new Date(`${value.slice(0, 10)}T12:00:00`));
}

function dateInput(value: string | null | undefined): string {
  return value?.slice(0, 10) ?? '';
}

function statusLabel(status: PayableStatus): string {
  const labels: Record<PayableStatus, string> = {
    OPEN: 'Aberto',
    PARTIALLY_SETTLED: 'Parcialmente liquidado',
    SETTLED: 'Liquidado',
    RENEGOTIATED: 'Renegociado',
    CANCELED: 'Cancelado',
    EXCLUDED: 'Excluído',
    NEGOTIATION_CANCELED: 'Renegociação cancelada',
  };
  return labels[status];
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  return error instanceof Error ? error.message : 'Não foi possível concluir a operação.';
}

function decimalInput(value: string): string {
  return value.trim().replace(',', '.');
}

function previewDecimal(value: string): Decimal | null {
  const normalized = decimalInput(value);
  if (!/^-?(?:0|[1-9]\d{0,12})(?:\.\d{0,2})?$/.test(normalized)) return null;
  return new Decimal(normalized);
}

function printReceipt(title: PayableTitle, settlement: PayableSettlement): void {
  const printWindow = window.open('', '_blank');
  if (!printWindow) throw new Error('O navegador bloqueou a janela de impressão.');
  printWindow.opener = null;

  const document = printWindow.document;
  document.title = `Recibo - ${title.documentNumber}`;
  const style = document.createElement('style');
  style.textContent = 'body{font:14px Arial,sans-serif;color:#172033;padding:40px}h1{font-size:22px}p{margin:8px 0}.amount{font-size:20px;font-weight:bold;margin:24px 0}.muted{color:#64748b}';
  document.head.append(style);

  const heading = document.createElement('h1');
  heading.textContent = 'Comprovante de liquidação';
  document.body.append(heading);
  const lines = [
    `Documento: ${title.documentNumber}`,
    `Fornecedor: ${title.supplier.name}`,
    `Descrição: ${title.description}`,
    `Data do pagamento: ${formatDate(settlement.paymentDate)}`,
    `Forma de pagamento: ${settlement.paymentMethod}`,
    `Conta de origem: ${settlement.account.name}`,
    `Responsável: ${settlement.createdBy.name}`,
  ];
  for (const line of lines) {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    document.body.append(paragraph);
  }
  const amount = document.createElement('p');
  amount.className = 'amount';
  amount.textContent = `Valor debitado: ${formatMoney(settlement.amount)}`;
  document.body.append(amount);
  const adjustments = document.createElement('p');
  adjustments.className = 'muted';
  adjustments.textContent = `Acréscimos ${formatMoney(settlement.additions)} · Multa ${formatMoney(settlement.fine)} · Juros ${formatMoney(settlement.interest)} · Desconto ${formatMoney(settlement.discount)}`;
  document.body.append(adjustments);
  printWindow.focus();
  printWindow.print();
}

type ModalState =
  | { kind: 'title'; title?: PayableTitle }
  | { kind: 'settle'; title: PayableTitle }
  | { kind: 'cancel'; title?: PayableTitle; ids: string[] }
  | { kind: 'renegotiate'; title: PayableTitle }
  | { kind: 'reverse'; title: PayableTitle; settlement: PayableSettlement; idempotencyKey: string }
  | { kind: 'details'; title: PayableTitle }
  | { kind: 'accounts' }
  | null;

export function PayablesPage({ canManage }: { canManage: boolean }) {
  const [filters, setFilters] = useState(initialPayableFilters);
  const [draftFilters, setDraftFilters] = useState(initialPayableFilters);
  const [options, setOptions] = useState<PayableOptions | null>(null);
  const [items, setItems] = useState<PayableTitle[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [optionsError, setOptionsError] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [toast, setToast] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const loadTitles = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchPayableTitles(filters);
      setItems(result.items);
      setPagination(result.pagination);
      setSelectedIds([]);
    } catch (loadError) {
      setItems([]);
      setPagination({ page: filters.page, pageSize: filters.pageSize, total: 0, totalPages: 0 });
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadOptions = useCallback(async () => {
    setOptionsError('');
    try {
      setOptions(await fetchPayableOptions());
    } catch (loadError) {
      setOptionsError(errorMessage(loadError));
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadTitles();
  }, [loadTitles]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3500);
  };

  const updateDraft = <K extends keyof PayableFilters>(key: K, value: PayableFilters[K]) => {
    setDraftFilters((current) => ({ ...current, [key]: value }));
  };

  const runSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilters({
      ...draftFilters,
      minAmount: decimalInput(draftFilters.minAmount),
      maxAmount: decimalInput(draftFilters.maxAmount),
      page: 1,
    });
  };

  const refresh = async (successMessage?: string) => {
    await Promise.all([loadTitles(), loadOptions()]);
    if (successMessage) notify(successMessage);
  };

  const pageTotals = useMemo(
    () => ({
      outstanding: items
        .filter((item) => ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status))
        .reduce((total, item) => total.plus(item.outstandingBalance), new Decimal(0)),
      overdue: items
        .filter((item) => item.dueAt.slice(0, 10) < today() && ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status))
        .reduce((total, item) => total.plus(item.outstandingBalance), new Decimal(0)),
      count: items.filter((item) => ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status)).length,
    }),
    [items],
  );

  const setPage = (page: number) => {
    setFilters((current) => ({ ...current, page }));
    setDraftFilters((current) => ({ ...current, page }));
  };

  const selectPage = (checked: boolean) => {
    setSelectedIds(checked ? items.map((item) => item.id) : []);
  };

  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((value) => value !== id),
    );
  };

  const saveTitle = async (title: PayableTitle | undefined, input: unknown) => {
    if (title) {
      await updatePayableTitle(title.id, input);
    } else {
      await createPayableTitle(input);
    }
    setModal(null);
    await refresh(title ? 'Título atualizado.' : 'Título cadastrado.');
  };

  const saveAccount = async (input: { name: string; openingBalance: string; openingDate: string }) => {
    await createFinancialAccount(input);
    notify('Conta financeira cadastrada.');
  };

  const saveSettlement = async (
    title: PayableTitle,
    input: {
      paymentDate: string;
      paymentMethod: string;
      accountId: string;
      amount: string;
      additions: string;
      fine: string;
      interest: string;
      discount: string;
      idempotencyKey: string;
    },
  ) => {
    await settlePayableTitle(title.id, input);
    setModal(null);
    await refresh('Liquidação registrada e saldo atualizado.');
  };

  const cancelTitles = async (ids: string[], reason: string) => {
    const outcomes = await Promise.allSettled(ids.map((id) => cancelPayableTitle(id, reason)));
    const canceled = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
    const rejected = outcomes.length - canceled;
    setModal(null);
    await refresh(
      rejected
        ? `${canceled} título(s) cancelado(s); ${rejected} não eram elegíveis. Consulte e tente novamente se necessário.`
        : `${canceled} título(s) cancelado(s).`,
    );
  };

  const reverseSettlement = async (
    title: PayableTitle,
    settlement: PayableSettlement,
    reason: string,
    idempotencyKey: string,
  ) => {
    await reversePayableSettlement(settlement.id, { reason, idempotencyKey });
    const updated = await fetchPayableTitle(title.id);
    setModal({ kind: 'details', title: updated });
    await refresh('Estorno registrado; o pagamento original foi preservado no histórico.');
  };

  const renegotiate = async (
    title: PayableTitle,
    input: { dueAt: string; additions: string; discount: string; reason: string },
  ) => {
    const replacement = await renegotiatePayableTitle(title.id, input);
    setModal(null);
    await refresh(`Novo título ${replacement.documentNumber} criado por ${formatMoney(replacement.nominalAmount)}.`);
  };

  const inspectTitle = async (title: PayableTitle) => {
    try {
      setModal({ kind: 'details', title: await fetchPayableTitle(title.id) });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  };

  return (
    <div className="payables-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">GESTÃO FINANCEIRA · SAÍDAS</div>
          <h1>Contas a pagar</h1>
          <p>Consulte títulos persistidos, registre liquidações e acompanhe o histórico.</p>
        </div>
        <div className="payables-head-actions">
          <button className="secondary" type="button" onClick={() => setModal({ kind: 'accounts' })}>
            <Banknote size={16} /> Contas financeiras
          </button>
          {canManage && <button className="primary" type="button" onClick={() => setModal({ kind: 'title' })}>
            <Plus size={17} /> Novo título
          </button>}
        </div>
      </div>

      {(error || optionsError) && (
        <div className="payables-error" role="alert">
          <span>{error || optionsError}</span>
          <button className="secondary" type="button" onClick={() => void Promise.all([loadTitles(), loadOptions()])}>
            <RefreshCw size={15} /> Tentar novamente
          </button>
        </div>
      )}

      <div className="metrics compact payable-metrics">
        <Metric label="Em aberto nesta página" value={formatMoney(pageTotals.outstanding.toFixed(2))} sub={`${pageTotals.count} títulos abertos/parciais`} tone="orange" icon={<ArrowUp />} />
        <Metric label="Vencidos nesta página" value={formatMoney(pageTotals.overdue.toFixed(2))} sub="Saldo vencido" tone="red" icon={<CalendarDays />} />
        <Metric label="Registros encontrados" value={String(pagination.total)} sub={`Página ${pagination.page} de ${Math.max(1, pagination.totalPages)}`} tone="blue" icon={<FileText />} />
      </div>

      <form className="card payable-search-card" onSubmit={runSearch}>
        <div className="toolbar payable-toolbar">
          <div className="search">
            <Search size={17} />
            <input
              aria-label="Pesquisar títulos"
              placeholder="Documento, fornecedor ou descrição"
              value={draftFilters.q}
              onChange={(event) => updateDraft('q', event.target.value)}
            />
          </div>
          <button className="filter" type="button" onClick={() => setShowFilters((current) => !current)}>
            {showFilters ? 'Ocultar filtros' : 'Filtros avançados'}
          </button>
          <button className="primary" type="submit"><Search size={15} /> Pesquisar</button>
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setDraftFilters(initialPayableFilters);
              setFilters(initialPayableFilters);
            }}
          >
            Limpar
          </button>
        </div>

        {showFilters && (
          <div className="payable-advanced-filters">
            <fieldset className="payable-status-filter">
              <legend>Status do título</legend>
              {([
                ['OPEN', 'Aberto'],
                ['PARTIALLY_SETTLED', 'Parcialmente liquidado'],
                ['SETTLED', 'Liquidado'],
                ['RENEGOTIATED', 'Renegociado'],
                ['CANCELED', 'Cancelado'],
                ['EXCLUDED', 'Excluído'],
                ['NEGOTIATION_CANCELED', 'Renegociação cancelada'],
              ] as const).map(([status, label]) => (
                <label key={status}>
                  <input
                    type="checkbox"
                    checked={draftFilters.status.includes(status)}
                    onChange={(event) =>
                      updateDraft(
                        'status',
                        event.target.checked
                          ? [...draftFilters.status, status]
                          : draftFilters.status.filter((current) => current !== status),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            <label>Tipo
              <select value={draftFilters.type} onChange={(event) => updateDraft('type', event.target.value as PayableFilters['type'])}>
                <option value="">Ambos</option>
                <option value="EFFECTIVE">Efetivo</option>
                <option value="FORECAST">Previsto</option>
              </select>
            </label>
            <label>Ordenar por
              <select value={draftFilters.sort} onChange={(event) => updateDraft('sort', event.target.value as PayableFilters['sort'])}>
                <option value="DUE_DATE">Vencimento</option>
                <option value="ISSUE_DATE">Emissão</option>
                <option value="SETTLEMENT_DATE">Liquidação</option>
                <option value="DOCUMENT_NUMBER">Documento</option>
                <option value="AMOUNT">Valor nominal</option>
                <option value="STORE">Loja</option>
                <option value="SUPPLIER">Fornecedor</option>
              </select>
            </label>
            <label>Ordem
              <select value={draftFilters.order} onChange={(event) => updateDraft('order', event.target.value as PayableFilters['order'])}>
                <option value="asc">Crescente</option>
                <option value="desc">Decrescente</option>
              </select>
            </label>

            <MultiSelect
              label="Lojas"
              values={draftFilters.storeIds}
              options={options?.stores ?? []}
              onChange={(value) => updateDraft('storeIds', value)}
            />
            <MultiSelect
              label="Fornecedores"
              values={draftFilters.supplierIds}
              options={options?.suppliers ?? []}
              onChange={(value) => updateDraft('supplierIds', value)}
            />
            <label>Espécie de documento
              <select value={draftFilters.documentSpecies} onChange={(event) => updateDraft('documentSpecies', event.target.value)}>
                <option value="">Todas</option>
                {(options?.documentSpecies ?? []).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <label>Origem
              <select value={draftFilters.origin} onChange={(event) => updateDraft('origin', event.target.value)}>
                <option value="">Todas</option>
                {(options?.origins ?? []).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
              </select>
            </label>

            <DateRange label="Emissão" from={draftFilters.issuedFrom} to={draftFilters.issuedTo} onFrom={(value) => updateDraft('issuedFrom', value)} onTo={(value) => updateDraft('issuedTo', value)} />
            <DateRange label="Competência" from={draftFilters.competenceFrom} to={draftFilters.competenceTo} onFrom={(value) => updateDraft('competenceFrom', value)} onTo={(value) => updateDraft('competenceTo', value)} />
            <DateRange label="Vencimento" from={draftFilters.dueFrom} to={draftFilters.dueTo} onFrom={(value) => updateDraft('dueFrom', value)} onTo={(value) => updateDraft('dueTo', value)} />
            <DateRange label="Liquidação" from={draftFilters.settlementFrom} to={draftFilters.settlementTo} onFrom={(value) => updateDraft('settlementFrom', value)} onTo={(value) => updateDraft('settlementTo', value)} />

            <label>Valor mínimo
              <input inputMode="decimal" value={draftFilters.minAmount} onChange={(event) => updateDraft('minAmount', event.target.value)} />
            </label>
            <label>Valor máximo
              <input inputMode="decimal" value={draftFilters.maxAmount} onChange={(event) => updateDraft('maxAmount', event.target.value)} />
            </label>
            <label>Chave NF-e (44 dígitos)
              <input maxLength={44} value={draftFilters.nfAccessKey} onChange={(event) => updateDraft('nfAccessKey', event.target.value)} />
            </label>
          </div>
        )}
      </form>

      <section className="card table-card payable-table-card">
        {canManage && selectedIds.length > 0 && (
          <div className="payable-selection-bar">
            <span>{selectedIds.length} título(s) selecionado(s)</span>
            <button className="secondary" type="button" onClick={() => setModal({ kind: 'cancel', ids: selectedIds })}>
              <X size={15} /> Cancelar selecionados
            </button>
            <button className="ghost" type="button" onClick={() => setSelectedIds([])}>Limpar seleção</button>
          </div>
        )}
        {loading ? (
          <div className="payable-loading"><LoaderCircle className="auth-spinner" size={22} /> Carregando títulos...</div>
        ) : items.length === 0 ? (
          <div className="payable-empty">
            <FileText size={28} />
            <b>Nenhum título encontrado</b>
            <span>Cadastre uma conta a pagar ou ajuste os filtros.</span>
            {canManage && <button className="primary" type="button" onClick={() => setModal({ kind: 'title' })}><Plus size={15} /> Novo título</button>}
          </div>
        ) : (
          <>
            <div className="payable-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th><input aria-label="Selecionar todos os títulos desta página" type="checkbox" checked={items.length > 0 && selectedIds.length === items.length} onChange={(event) => selectPage(event.target.checked)} /></th>
                    <th>LOJA</th>
                    <th>EMISSÃO</th>
                    <th>TÍTULO / FORNECEDOR</th>
                    <th>VENCIMENTO</th>
                    <th>LIQUIDAÇÃO</th>
                    <th>COMPETÊNCIA</th>
                    <th>NOMINAL</th>
                    <th>A PAGAR</th>
                    <th>SITUAÇÃO</th>
                    <th>TIPO</th>
                    <th>AÇÕES</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td><input aria-label={`Selecionar ${item.documentNumber}`} type="checkbox" checked={selectedIds.includes(item.id)} onChange={(event) => toggleSelected(item.id, event.target.checked)} /></td>
                      <td>{item.store?.name ?? '—'}</td>
                      <td>{formatDate(item.issuedAt)}</td>
                      <td>
                        <div className="cell-title"><div><b>{item.documentNumber} · {item.supplier.name}</b><small>{item.description} · {item.category.name}</small></div></div>
                      </td>
                      <td>{formatDate(item.dueAt)}{['OPEN', 'PARTIALLY_SETTLED'].includes(item.status) && item.dueAt.slice(0, 10) < today() && <span className="overdue">Vencido</span>}</td>
                      <td>{formatDate(item.lastSettlementAt)}</td>
                      <td>{formatDate(item.competenceAt)}</td>
                      <td><b>{formatMoney(item.nominalAmount)}</b></td>
                      <td><b>{formatMoney(item.outstandingBalance)}</b></td>
                      <td><span className={`pill ${statusClass(item.status)}`}>{statusLabel(item.status)}</span>{item.hasPartialSettlement && item.status === 'SETTLED' && <small className="payable-history-tag">Também houve baixa parcial</small>}</td>
                      <td>{item.type === 'EFFECTIVE' ? 'Efetivo' : 'Previsto'}</td>
                      <td>
                        <div className="payable-row-actions">
                          <button className="icon-btn" type="button" aria-label="Ver histórico" title="Ver histórico" onClick={() => void inspectTitle(item)}><Eye size={16} /></button>
                          {canManage && ['OPEN', 'PARTIALLY_SETTLED'].includes(item.status) && <button className="table-action" type="button" onClick={() => setModal({ kind: 'settle', title: item })}>Liquidar</button>}
                          {canManage && item.status === 'OPEN' && <button className="table-action" type="button" onClick={() => setModal({ kind: 'title', title: item })}>Editar</button>}
                          {canManage && item.status === 'OPEN' && <button className="icon-btn" type="button" aria-label="Cancelar título" title="Cancelar" onClick={() => setModal({ kind: 'cancel', title: item, ids: [item.id] })}><X size={16} /></button>}
                          {canManage && item.status === 'OPEN' && <button className="icon-btn" type="button" aria-label="Renegociar título" title="Renegociar" onClick={() => setModal({ kind: 'renegotiate', title: item })}><RefreshCw size={15} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-foot payable-pagination">
              <span>Mostrando {items.length} de {pagination.total} títulos · Saldo desta página {formatMoney(pageTotals.outstanding.toFixed(2))}</span>
              <div>
                <button className="secondary" type="button" aria-label="Página anterior" disabled={pagination.page <= 1} onClick={() => setPage(pagination.page - 1)}><ChevronLeft size={15} /></button>
                <span>Página {pagination.page} de {Math.max(pagination.totalPages, 1)}</span>
                <button className="secondary" type="button" aria-label="Próxima página" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage(pagination.page + 1)}><ChevronRight size={15} /></button>
              </div>
            </div>
          </>
        )}
      </section>

      {modal?.kind === 'title' && (
        <TitleDialog
          title={modal.title}
          options={options}
          onOptionsRefresh={loadOptions}
          onClose={() => setModal(null)}
          onSave={(input) => saveTitle(modal.title, input)}
        />
      )}
      {modal?.kind === 'settle' && (
        <SettlementDialog
          title={modal.title}
          options={options}
          onClose={() => setModal(null)}
          onSave={(input) => saveSettlement(modal.title, input)}
          onCreateAccount={() => setModal({ kind: 'accounts' })}
        />
      )}
      {modal?.kind === 'cancel' && (
        <ReasonDialog
          title={modal.ids.length > 1 ? `Cancelar ${modal.ids.length} títulos` : 'Cancelar título'}
          description="O cancelamento não apaga o registro e ficará disponível no histórico."
          onClose={() => setModal(null)}
          onConfirm={(reason) => cancelTitles(modal.ids, reason)}
        />
      )}
      {modal?.kind === 'renegotiate' && (
        <RenegotiationDialog
          title={modal.title}
          onClose={() => setModal(null)}
          onConfirm={(input) => renegotiate(modal.title, input)}
        />
      )}
      {modal?.kind === 'reverse' && (
        <ReasonDialog
          title="Estornar liquidação"
          description={`Será criado um movimento inverso de ${formatMoney(modal.settlement.amount)}. O pagamento original permanecerá no histórico.`}
          onClose={() => setModal({ kind: 'details', title: modal.title })}
          onConfirm={(reason) => reverseSettlement(modal.title, modal.settlement, reason, modal.idempotencyKey)}
        />
      )}
      {modal?.kind === 'details' && (
        <TitleDetailsDialog
          title={modal.title}
          onClose={() => setModal(null)}
          onReverse={(settlement) => setModal({ kind: 'reverse', title: modal.title, settlement, idempotencyKey: crypto.randomUUID() })}
          canManage={canManage}
          onPrint={(settlement) => {
            try {
              printReceipt(modal.title, settlement);
            } catch (printError) {
              setError(errorMessage(printError));
            }
          }}
        />
      )}
      {modal?.kind === 'accounts' && (
        <AccountsDialog
          accounts={options?.accounts ?? []}
          canManage={canManage}
          onClose={() => setModal(null)}
          onSave={saveAccount}
          onReload={loadOptions}
        />
      )}

      {toast && <div className="toast"><Check size={17} />{toast}</div>}
    </div>
  );
}

function statusClass(status: PayableStatus): string {
  if (status === 'OPEN') return 'open';
  if (status === 'PARTIALLY_SETTLED') return 'partial';
  if (status === 'SETTLED') return 'paid';
  return 'canceled';
}

function Metric({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  tone: string;
  icon: ReactNode;
}) {
  return (
    <div className="metric">
      <div className={`metric-icon ${tone}`}>{icon}</div>
      <div className="metric-copy"><span>{label}</span><strong>{value}</strong><small>{sub}</small></div>
    </div>
  );
}

function MultiSelect({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: string[];
  options: Array<{ id: string; name: string }>;
  onChange: (value: string[]) => void;
}) {
  return (
    <label>{label}
      <select multiple value={values} onChange={(event) => onChange(Array.from(event.target.selectedOptions, (option) => option.value))}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      <small className="payable-field-hint">Use Ctrl ou Cmd para selecionar vários.</small>
    </label>
  );
}

function DateRange({
  label,
  from,
  to,
  onFrom,
  onTo,
}: {
  label: string;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  return (
    <fieldset className="payable-date-range">
      <legend>{label}</legend>
      <label>De<input type="date" value={from} onChange={(event) => onFrom(event.target.value)} /></label>
      <label>Até<input type="date" value={to} onChange={(event) => onTo(event.target.value)} /></label>
    </fieldset>
  );
}

function PayableModal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="payable-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="payable-modal" role="dialog" aria-modal="true" aria-label={title}>
        <header className="payable-modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" type="button" aria-label="Fechar" onClick={onClose}><X size={18} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

function ModalError({ message }: { message: string }) {
  return message ? <div className="payable-error" role="alert">{message}</div> : null;
}

function TitleDialog({
  title,
  options,
  onOptionsRefresh,
  onClose,
  onSave,
}: {
  title?: PayableTitle;
  options: PayableOptions | null;
  onOptionsRefresh: () => Promise<void>;
  onClose: () => void;
  onSave: (input: unknown) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({
    documentNumber: title?.documentNumber ?? '',
    description: title?.description ?? '',
    type: title?.type ?? 'EFFECTIVE',
    issuedAt: dateInput(title?.issuedAt) || today(),
    competenceAt: dateInput(title?.competenceAt) || today(),
    dueAt: dateInput(title?.dueAt) || today(),
    nominalAmount: title?.nominalAmount ?? '',
    nfAccessKey: title?.nfAccessKey ?? '',
    supplierName: title?.supplier.name ?? '',
    storeName: title?.store?.name ?? '',
    agentName: title?.agent?.name ?? '',
    agentPersonType: title?.agent?.personType ?? '',
    categoryName: title?.category.name ?? '',
    documentSpeciesName: title?.documentSpecies?.name ?? '',
    originName: title?.origin?.name ?? '',
  });
  const update = (key: keyof typeof fields, value: string) => setFields((current) => ({ ...current, [key]: value }));
  const selectCreatedCatalogEntry = async (type: PayableCatalogType, name: string) => {
    const field = type === 'supplier'
      ? 'supplierName'
      : type === 'category' ? 'categoryName' : 'documentSpeciesName';
    update(field, name);
    await onOptionsRefresh();
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({
        ...fields,
        nominalAmount: decimalInput(fields.nominalAmount),
        nfAccessKey: fields.nfAccessKey || undefined,
        agentName: fields.agentName || undefined,
        agentPersonType: fields.agentPersonType || undefined,
        documentSpeciesName: fields.documentSpeciesName || undefined,
        originName: fields.originName || undefined,
      });
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };
  const datalist = (id: string, entries: Array<{ name: string }> | undefined) => (
    <datalist id={id}>{(entries ?? []).map((entry) => <option key={entry.name} value={entry.name} />)}</datalist>
  );

  return (
    <PayableModal title={title ? 'Editar título em aberto' : 'Novo título a pagar'} onClose={onClose}>
      <form className="payable-form" onSubmit={(event) => void submit(event)}>
        <div className="payable-form-grid">
          <label>Número do documento<input required maxLength={100} value={fields.documentNumber} onChange={(event) => update('documentNumber', event.target.value)} /></label>
          <label>Tipo
            <select value={fields.type} onChange={(event) => update('type', event.target.value)}>
              <option value="EFFECTIVE">Efetivo</option>
              <option value="FORECAST">Previsto</option>
            </select>
          </label>
          <label className="payable-field-wide">Descrição<input required minLength={2} maxLength={240} value={fields.description} onChange={(event) => update('description', event.target.value)} /></label>
          <label>Fornecedor<select required value={fields.supplierName} onChange={(event) => update('supplierName', event.target.value)}><option value="" disabled>Selecione</option>{options?.suppliers.map((supplier) => <option key={supplier.id} value={supplier.name}>{supplier.name}</option>)}</select></label>
          <label>Loja<select required value={fields.storeName} onChange={(event) => update('storeName', event.target.value)}><option value="" disabled>Selecione</option>{options?.stores.map((store) => <option key={store.id} value={store.name}>{store.name}</option>)}</select></label>
          <label>Agente<input list="payable-agents" value={fields.agentName} onChange={(event) => update('agentName', event.target.value)} />{datalist('payable-agents', options?.agents)}</label>
          <label>Tipo de pessoa do agente<select required={Boolean(fields.agentName.trim())} value={fields.agentPersonType} onChange={(event) => update('agentPersonType', event.target.value)}><option value="">Não se aplica</option><option value="INDIVIDUAL">Pessoa física</option><option value="LEGAL_ENTITY">Pessoa jurídica</option></select></label>
          <label>Categoria<select required value={fields.categoryName} onChange={(event) => update('categoryName', event.target.value)}><option value="" disabled>Selecione</option>{options?.categories.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}</select></label>
          <label>Espécie do documento<select value={fields.documentSpeciesName} onChange={(event) => update('documentSpeciesName', event.target.value)}><option value="">Não se aplica</option>{options?.documentSpecies.map((species) => <option key={species.id} value={species.name}>{species.name}</option>)}</select></label>
          <label>Origem<input list="payable-origins" value={fields.originName} onChange={(event) => update('originName', event.target.value)} />{datalist('payable-origins', options?.origins)}</label>
          <label>Valor nominal<input required inputMode="decimal" placeholder="0,00" value={fields.nominalAmount} onChange={(event) => update('nominalAmount', event.target.value)} /></label>
          <label>Data de emissão<input required type="date" value={fields.issuedAt} onChange={(event) => update('issuedAt', event.target.value)} /></label>
          <label>Competência<input required type="date" value={fields.competenceAt} onChange={(event) => update('competenceAt', event.target.value)} /></label>
          <label>Vencimento<input required type="date" value={fields.dueAt} onChange={(event) => update('dueAt', event.target.value)} /></label>
          <label className="payable-field-wide">Chave NF-e (opcional, 44 dígitos)<input maxLength={44} inputMode="numeric" value={fields.nfAccessKey} onChange={(event) => update('nfAccessKey', event.target.value)} /></label>
        </div>
        <PayableCatalogSetup onCreated={selectCreatedCatalogEntry} />
        <FinancialStructureSetup
          holdings={options?.holdings ?? []}
          onCreated={async (store) => {
            update('storeName', store.name);
            await onOptionsRefresh();
          }}
        />
        <ModalError message={error} />
        <div className="payable-modal-actions">
          <span>Registro vinculado à empresa autenticada e auditado.</span>
          <div><button className="secondary" type="button" onClick={onClose}>Cancelar</button><button className="primary" type="submit" disabled={busy}>{busy && <LoaderCircle className="auth-spinner" size={15} />}{title ? 'Salvar alterações' : 'Cadastrar título'}</button></div>
        </div>
      </form>
    </PayableModal>
  );
}

function SettlementDialog({
  title,
  options,
  onClose,
  onSave,
  onCreateAccount,
}: {
  title: PayableTitle;
  options: PayableOptions | null;
  onClose: () => void;
  onSave: (input: {
    paymentDate: string;
    paymentMethod: string;
    accountId: string;
    amount: string;
    additions: string;
    fine: string;
    interest: string;
    discount: string;
    idempotencyKey: string;
  }) => Promise<void>;
  onCreateAccount: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentDate, setPaymentDate] = useState(today());
  const [paymentMethod, setPaymentMethod] = useState(options?.paymentMethods[0] ?? 'PIX');
  const [customPaymentMethod, setCustomPaymentMethod] = useState('');
  const [accountId, setAccountId] = useState(options?.accounts[0]?.id ?? '');
  const [amount, setAmount] = useState(title.outstandingBalance);
  const [additions, setAdditions] = useState('0.00');
  const [fine, setFine] = useState('0.00');
  const [interest, setInterest] = useState('0.00');
  const [discount, setDiscount] = useState('0.00');
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const totalAdjustments = useMemo(() => {
    const values = [additions, fine, interest, discount].map((value) =>
      value.trim() ? previewDecimal(value) : new Decimal(0),
    );
    if (values.some((value) => value === null)) return null;
    const [additionValue, fineValue, interestValue, discountValue] = values;
    if (!additionValue || !fineValue || !interestValue || !discountValue) return null;
    return additionValue.plus(fineValue).plus(interestValue).minus(discountValue);
  }, [additions, fine, interest, discount]);
  const paymentPreview = amount.trim() ? previewDecimal(amount) : null;
  const estimatedBalance = paymentPreview && totalAdjustments
    ? new Decimal(title.outstandingBalance).minus(paymentPreview).plus(totalAdjustments)
    : null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({
        paymentDate,
        paymentMethod: paymentMethod === 'Outros' ? customPaymentMethod.trim() : paymentMethod,
        accountId,
        amount: decimalInput(amount),
        additions: decimalInput(additions || '0'),
        fine: decimalInput(fine || '0'),
        interest: decimalInput(interest || '0'),
        discount: decimalInput(discount || '0'),
        idempotencyKey,
      });
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PayableModal title="Liquidar título" onClose={onClose}>
      <form className="payable-form" onSubmit={(event) => void submit(event)}>
        <div className="payable-title-summary">
          <b>{title.documentNumber} · {title.supplier.name}</b>
          <span>{title.description}</span>
          <span>Saldo atual: <strong>{formatMoney(title.outstandingBalance)}</strong></span>
        </div>
        <div className="payable-form-grid">
          <label>Data do pagamento<input type="date" required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
          <label>Forma de pagamento
            <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
              {(options?.paymentMethods ?? ['PIX', 'Dinheiro em espécie', 'Cheque', 'Transferência entre bancos', 'Outros']).map((method) => <option key={method}>{method}</option>)}
            </select>
          </label>
          {paymentMethod === 'Outros' && <label>Descreva a forma<input required minLength={2} maxLength={60} value={customPaymentMethod} onChange={(event) => setCustomPaymentMethod(event.target.value)} /></label>}
          <label className="payable-field-wide">Conta financeira de origem
            <select required value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">Selecione uma conta</option>
              {(options?.accounts ?? []).map((account) => <option key={account.id} value={account.id}>{account.name} · saldo {formatMoney(account.balance)}</option>)}
            </select>
          </label>
          <label>Valor debitado<input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label>Acréscimos<input inputMode="decimal" value={additions} onChange={(event) => setAdditions(event.target.value)} /></label>
          <label>Multa<input inputMode="decimal" value={fine} onChange={(event) => setFine(event.target.value)} /></label>
          <label>Juros<input inputMode="decimal" value={interest} onChange={(event) => setInterest(event.target.value)} /></label>
          <label>Desconto<input inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} /></label>
        </div>
        <div className="payable-calculation">
          <span>Movimento de saída na conta <b>{paymentPreview ? formatMoney(paymentPreview.toFixed(2)) : '—'}</b></span>
          <span>Variação do saldo pelo ajuste <b>{totalAdjustments ? formatMoney(totalAdjustments.toFixed(2)) : '—'}</b></span>
          <span>Saldo estimado após a baixa <b>{estimatedBalance ? formatMoney(estimatedBalance.toFixed(2)) : '—'}</b></span>
        </div>
        {(!options || options.accounts.length === 0) && (
          <div className="payable-empty-inline">
            Cadastre uma conta financeira antes de liquidar.
            <button className="secondary" type="button" onClick={onCreateAccount}>Cadastrar conta</button>
          </div>
        )}
        <ModalError message={error} />
        <div className="payable-modal-actions">
          <span>Liquidação e movimento de caixa são gravados juntos.</span>
          <div><button className="secondary" type="button" onClick={onClose}>Cancelar</button><button className="primary" type="submit" disabled={busy || !accountId}>{busy && <LoaderCircle className="auth-spinner" size={15} />} Confirmar liquidação</button></div>
        </div>
      </form>
    </PayableModal>
  );
}

function ReasonDialog({
  title,
  description,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason);
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PayableModal title={title} onClose={onClose}>
      <form className="payable-form" onSubmit={(event) => void submit(event)}>
        <p className="payable-dialog-description">{description}</p>
        <label>Justificativa<textarea required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <ModalError message={error} />
        <div className="payable-modal-actions"><span>Operação rastreável, sem exclusão física.</span><div><button type="button" className="secondary" onClick={onClose}>Voltar</button><button className="primary" type="submit" disabled={busy}>{busy && <LoaderCircle className="auth-spinner" size={15} />} Confirmar</button></div></div>
      </form>
    </PayableModal>
  );
}

function RenegotiationDialog({
  title,
  onClose,
  onConfirm,
}: {
  title: PayableTitle;
  onClose: () => void;
  onConfirm: (input: { dueAt: string; additions: string; discount: string; reason: string }) => Promise<void>;
}) {
  const [dueAt, setDueAt] = useState(today());
  const [additions, setAdditions] = useState('0.00');
  const [discount, setDiscount] = useState('0.00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const newAmount = useMemo(() => {
    const additionsValue = additions.trim() ? previewDecimal(additions) : new Decimal(0);
    const discountValue = discount.trim() ? previewDecimal(discount) : new Decimal(0);
    if (!additionsValue || !discountValue) return null;
    return new Decimal(title.outstandingBalance).plus(additionsValue).minus(discountValue);
  }, [title.outstandingBalance, additions, discount]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onConfirm({ dueAt, additions: decimalInput(additions), discount: decimalInput(discount), reason });
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PayableModal title="Renegociar título" onClose={onClose}>
      <form className="payable-form" onSubmit={(event) => void submit(event)}>
        <div className="payable-title-summary"><b>{title.documentNumber} · {title.supplier.name}</b><span>Saldo pendente: {formatMoney(title.outstandingBalance)}</span><span>O título atual será marcado como renegociado e ficará preservado.</span></div>
        <div className="payable-form-grid">
          <label>Novo vencimento<input required type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
          <label>Acréscimos no novo título<input inputMode="decimal" value={additions} onChange={(event) => setAdditions(event.target.value)} /></label>
          <label>Desconto no novo título<input inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} /></label>
          <label>Valor do novo título<input readOnly value={newAmount ? formatMoney(newAmount.toFixed(2)) : 'Valor inválido'} /></label>
        </div>
        <label>Justificativa<textarea required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <ModalError message={error} />
        <div className="payable-modal-actions"><span>O novo título herda fornecedor, documento, loja e categoria.</span><div><button type="button" className="secondary" onClick={onClose}>Cancelar</button><button type="submit" className="primary" disabled={busy || !newAmount?.isPositive()}>{busy && <LoaderCircle className="auth-spinner" size={15} />} Criar substituto</button></div></div>
      </form>
    </PayableModal>
  );
}

function TitleDetailsDialog({
  title,
  onClose,
  onReverse,
  onPrint,
  canManage,
}: {
  title: PayableTitle;
  onClose: () => void;
  onReverse: (settlement: PayableSettlement) => void;
  onPrint: (settlement: PayableSettlement) => void;
  canManage: boolean;
}) {
  return (
    <PayableModal title={`Histórico do título ${title.documentNumber}`} onClose={onClose}>
      <div className="payable-form">
        <div className="payable-title-summary">
          <b>{title.supplier.name} · {title.description}</b>
          <span>Estado: {statusLabel(title.status)} · Saldo: {formatMoney(title.outstandingBalance)}</span>
          <span>Nominal: {formatMoney(title.nominalAmount)} · Vencimento: {formatDate(title.dueAt)}</span>
          {title.replacesTitleId && <span>Substitui o título {title.replacesTitleId}.</span>}
        </div>
        <h3 className="payable-history-heading">Liquidações e estornos</h3>
        {!title.settlements?.length ? <p className="payable-dialog-description">Ainda não há liquidações registradas.</p> : (
          <div className="payable-history-list">
            {title.settlements.map((settlement) => (
              <article className={`payable-history-item ${settlement.reversal ? 'reversed' : ''}`} key={settlement.id}>
                <div><b>{formatDate(settlement.paymentDate)} · {formatMoney(settlement.amount)}</b><span>{settlement.paymentMethod} · {settlement.account.name}</span><span>Responsável: {settlement.createdBy.name} · Saldo após baixa: {formatMoney(settlement.remainingAfter)}</span><small>Acréscimos {formatMoney(settlement.additions)} · Multa {formatMoney(settlement.fine)} · Juros {formatMoney(settlement.interest)} · Desconto {formatMoney(settlement.discount)}</small>
                  {settlement.reversal && <small className="payable-reversal-note">Estornado em {formatDate(settlement.reversal.createdAt)} por {settlement.reversal.createdBy.name}: {settlement.reversal.reason}</small>}
                </div>
                <div>
                  <button className="secondary" type="button" onClick={() => onPrint(settlement)}><FileText size={14} /> Recibo</button>
                  {canManage && !settlement.reversal && <button className="table-action" type="button" onClick={() => onReverse(settlement)}>Estornar</button>}
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="payable-modal-actions"><span>Histórico imutável para rastreabilidade.</span><button className="secondary" type="button" onClick={onClose}>Fechar</button></div>
      </div>
    </PayableModal>
  );
}

function AccountsDialog({
  accounts,
  canManage,
  onClose,
  onSave,
  onReload,
}: {
  accounts: PayableOptions['accounts'];
  canManage: boolean;
  onClose: () => void;
  onSave: (input: { name: string; openingBalance: string; openingDate: string }) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0.00');
  const [openingDate, setOpeningDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statement, setStatement] = useState<{ accountName: string; movements: AccountMovement[] } | null>(null);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ name, openingBalance: decimalInput(openingBalance), openingDate });
      setName('');
      setOpeningBalance('0.00');
      setCreating(false);
      await onReload();
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };
  const showMovements = async (accountId: string) => {
    try {
      const result = await fetchAccountMovements(accountId);
      setStatement({ accountName: result.account.name, movements: result.movements });
      setError('');
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  };
  return (
    <PayableModal title="Contas financeiras" onClose={onClose}>
      <div className="payable-form">
        {accounts.length === 0 && <p className="payable-dialog-description">Cadastre a conta de origem antes de registrar a primeira liquidação.</p>}
        <div className="payable-account-list">
          {accounts.map((account) => (
            <div className="payable-account-row" key={account.id}>
              <div><b>{account.name}</b><span>Saldo atual: {formatMoney(account.balance)}</span></div>
              <button className="secondary" type="button" onClick={() => void showMovements(account.id)}>Extrato</button>
            </div>
          ))}
        </div>
        {statement && (
          <section className="payable-statement">
            <h3>Extrato · {statement.accountName}</h3>
            {statement.movements.map((movement) => <div key={movement.id}><span>{formatDate(movement.movementDate)} · {movement.type.replaceAll('_', ' ')}</span><b>{formatMoney(movement.amount)}</b></div>)}
            {statement.movements.length === 0 && <p>Sem movimentações.</p>}
          </section>
        )}
        {creating && canManage ? (
          <form className="payable-account-form" onSubmit={(event) => void submit(event)}>
            <label>Nome da conta<input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Saldo inicial<input required inputMode="decimal" value={openingBalance} onChange={(event) => setOpeningBalance(event.target.value)} /></label>
            <label>Data do saldo inicial<input required type="date" value={openingDate} onChange={(event) => setOpeningDate(event.target.value)} /></label>
            <ModalError message={error} />
            <div className="payable-modal-actions"><button className="secondary" type="button" onClick={() => setCreating(false)}>Voltar</button><button className="primary" type="submit" disabled={busy}>{busy && <LoaderCircle className="auth-spinner" size={15} />} Salvar conta</button></div>
          </form>
        ) : (
          <div className="payable-modal-actions"><span>Saldo calculado pelo histórico de movimentos.</span><div><button className="secondary" type="button" onClick={onClose}>Fechar</button>{canManage && <button className="primary" type="button" onClick={() => setCreating(true)}><Plus size={15} /> Nova conta</button>}</div></div>
        )}
      </div>
    </PayableModal>
  );
}
