import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, Download, Printer, RefreshCw, Undo2 } from 'lucide-react';

import { EmptyState, ErrorBanner, Loading, Modal, Notice, PageHead, StatCard } from '@/components/page';
import {
  csvNumber,
  downloadCsv,
  errorMessage,
  formatDate,
  money,
  monthRange,
  newIdempotencyKey,
  parseMoneyInput,
  todayIso,
  toneOf,
} from '@/lib/format';
import { treasuryApi, type AccountStatement, type Transfer, type TreasuryAccount } from './treasury-api';

export function TreasuryPage({ canManage }: { canManage: boolean }) {
  const [accounts, setAccounts] = useState<TreasuryAccount[] | null>(null);
  const [totalBalance, setTotalBalance] = useState('0');
  const [selectedId, setSelectedId] = useState('');
  const [period, setPeriod] = useState(monthRange());
  const [statement, setStatement] = useState<AccountStatement | null>(null);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [transferOpen, setTransferOpen] = useState(false);
  const [reversing, setReversing] = useState<Transfer | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAccounts = useCallback(async () => {
    try {
      const data = await treasuryApi.accounts();
      setAccounts(data.accounts);
      setTotalBalance(data.totalBalance);
      setSelectedId((current) => current || data.accounts.find((account) => account.active)?.id || '');
      setTransfers(await treasuryApi.transfers());
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar as contas.'));
    }
  }, []);

  const loadStatement = useCallback(async () => {
    if (!selectedId) return;
    try {
      setStatement(await treasuryApi.statement(selectedId, period.from, period.to));
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar o extrato.'));
    }
  }, [selectedId, period]);

  useEffect(() => { void loadAccounts(); }, [loadAccounts]);
  useEffect(() => { void loadStatement(); }, [loadStatement]);

  const refresh = async () => {
    await loadAccounts();
    await loadStatement();
  };

  const exportStatement = () => {
    if (!statement) return;
    downloadCsv(`extrato-${statement.account.name}-${period.from}-${period.to}.csv`, [
      ['Data', 'Tipo', 'Descrição', 'Valor', 'Saldo', 'Conciliado', 'Usuário'],
      ['', 'Saldo anterior', '', '', csvNumber(statement.openingBalance), '', ''],
      ...statement.movements.map((movement) => [
        formatDate(movement.movementDate),
        movement.typeLabel,
        movement.description ?? '',
        csvNumber(movement.amount),
        csvNumber(movement.balanceAfter),
        movement.reconciled ? 'Sim' : 'Não',
        movement.createdBy.name,
      ]),
    ]);
  };

  if (!accounts) return <Loading />;
  const activeAccounts = accounts.filter((account) => account.active);

  return (
    <>
      <PageHead
        eyebrow="TESOURARIA"
        title="Contas e transferências"
        description="Saldos por conta, extrato com saldo acumulado e transferências entre contas com estorno rastreável."
        actions={<>
          <button className="secondary" onClick={() => void refresh()}><RefreshCw size={16} />Atualizar</button>
          {canManage && <button className="primary" disabled={activeAccounts.length < 2} title={activeAccounts.length < 2 ? 'Cadastre ao menos duas contas ativas' : undefined} onClick={() => setTransferOpen(true)}><ArrowLeftRight size={16} />Nova transferência</button>}
        </>}
      />
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <Notice message={notice} onDismiss={() => setNotice('')} />

      <div className="account-grid">
        <div className="account-tile total">
          <span>Saldo consolidado</span>
          <strong className={toneOf(totalBalance)}>{money(totalBalance)}</strong>
          <small>{activeAccounts.length} contas ativas</small>
        </div>
        {accounts.map((account) => (
          <button
            key={account.id}
            className={`account-tile${account.id === selectedId ? ' selected' : ''}${account.active ? '' : ' inactive'}`}
            onClick={() => setSelectedId(account.id)}
            aria-pressed={account.id === selectedId}
          >
            <span>{account.name}{account.active ? '' : ' (inativa)'}</span>
            <strong className={toneOf(account.balance)}>{money(account.balance)}</strong>
            <small>{account.pendingReconciliation ? `${account.pendingReconciliation} linhas a conciliar` : 'Sem pendências de conciliação'}</small>
          </button>
        ))}
      </div>
      {accounts.length === 0 && <EmptyState>Nenhuma conta financeira cadastrada. Cadastre em Cadastros → Contas correntes.</EmptyState>}

      {statement && (
        <section className="card table-card">
          <div className="toolbar">
            <h2 className="toolbar-title">Extrato · {statement.account.name}</h2>
            <label className="inline-field">De <input type="date" value={period.from} onChange={(event) => setPeriod({ ...period, from: event.target.value })} /></label>
            <label className="inline-field">Até <input type="date" value={period.to} onChange={(event) => setPeriod({ ...period, to: event.target.value })} /></label>
            <button className="secondary" onClick={exportStatement}><Download size={15} />CSV</button>
            <button className="secondary" onClick={() => window.print()}><Printer size={15} />Imprimir</button>
          </div>
          <div className="stat-row">
            <StatCard label="Saldo anterior" value={money(statement.openingBalance)} />
            <StatCard label="Entradas" value={money(statement.totalCredits)} tone="positive" />
            <StatCard label="Saídas" value={money(statement.totalDebits)} tone="negative" />
            <StatCard label="Saldo final" value={money(statement.closingBalance)} tone={toneOf(statement.closingBalance)} />
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>DATA</th><th>TIPO</th><th>DESCRIÇÃO</th><th className="num">VALOR</th><th className="num">SALDO</th><th>CONCILIADO</th></tr></thead>
              <tbody>
                {statement.movements.map((movement) => (
                  <tr key={movement.id}>
                    <td>{formatDate(movement.movementDate)}</td>
                    <td>{movement.typeLabel}</td>
                    <td>{movement.description}<small>por {movement.createdBy.name}</small></td>
                    <td className={`num ${toneOf(movement.amount)}`}>{money(movement.amount)}</td>
                    <td className="num">{money(movement.balanceAfter)}</td>
                    <td>{movement.reconciled ? <span className="pill paid">Conciliado</span> : <span className="pill">Pendente</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {statement.movements.length === 0 && <EmptyState>Nenhum movimento no período.</EmptyState>}
          </div>
        </section>
      )}

      <section className="card table-card section-gap">
        <div className="toolbar"><h2 className="toolbar-title">Transferências recentes</h2></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>DATA</th><th>ORIGEM → DESTINO</th><th>DESCRIÇÃO</th><th className="num">VALOR</th><th>SITUAÇÃO</th><th /></tr></thead>
            <tbody>
              {transfers.map((transfer) => (
                <tr key={transfer.id}>
                  <td>{formatDate(transfer.transferDate)}</td>
                  <td>{transfer.fromAccount.name} → {transfer.toAccount.name}</td>
                  <td>{transfer.description}<small>por {transfer.createdBy.name}{transfer.reversalReason ? ` · estorno: ${transfer.reversalReason}` : ''}</small></td>
                  <td className="num">{money(transfer.amount)}</td>
                  <td>{transfer.status === 'ACTIVE' ? <span className="pill paid">Efetivada</span> : <span className="pill open">Estornada</span>}</td>
                  <td>{canManage && transfer.status === 'ACTIVE' && <button className="table-action" onClick={() => setReversing(transfer)}><Undo2 size={13} />Estornar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {transfers.length === 0 && <EmptyState>Nenhuma transferência registrada.</EmptyState>}
        </div>
      </section>

      {transferOpen && (
        <TransferModal
          accounts={activeAccounts}
          defaultFrom={selectedId}
          onClose={() => setTransferOpen(false)}
          onDone={async () => {
            setTransferOpen(false);
            setNotice('Transferência registrada.');
            await refresh();
          }}
        />
      )}
      {reversing && (
        <ReverseModal
          transfer={reversing}
          onClose={() => setReversing(null)}
          onDone={async () => {
            setReversing(null);
            setNotice('Transferência estornada.');
            await refresh();
          }}
        />
      )}
    </>
  );
}

function TransferModal({ accounts, defaultFrom, onClose, onDone }: {
  accounts: TreasuryAccount[];
  defaultFrom: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [fromAccountId, setFrom] = useState(defaultFrom || accounts[0]?.id || '');
  const [toAccountId, setTo] = useState(accounts.find((account) => account.id !== (defaultFrom || accounts[0]?.id))?.id ?? '');
  const [amount, setAmount] = useState('');
  const [transferDate, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // One key per modal instance: double clicks and retries cannot create duplicates.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseMoneyInput(amount);
    if (!parsed || Number(parsed) <= 0) return setError('Informe um valor maior que zero.');
    if (fromAccountId === toAccountId) return setError('Escolha contas diferentes.');
    setSubmitting(true);
    setError('');
    try {
      await treasuryApi.createTransfer({ fromAccountId, toAccountId, amount: parsed, transferDate, description, idempotencyKey });
      await onDone();
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível registrar a transferência.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="Nova transferência" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="form-stack">
        <ErrorBanner message={error} />
        <div className="form-row">
          <label>Conta de origem<select value={fromAccountId} onChange={(event) => setFrom(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {money(account.balance)}</option>)}</select></label>
          <label>Conta de destino<select value={toAccountId} onChange={(event) => setTo(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
        </div>
        <div className="form-row">
          <label>Valor<input inputMode="decimal" required placeholder="0,00" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label>Data<input type="date" required value={transferDate} onChange={(event) => setDate(event.target.value)} /></label>
        </div>
        <label>Descrição<input required minLength={3} maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: Reforço de caixa da loja" /></label>
        <div className="modal-foot"><span>Gera débito na origem e crédito no destino.</span><div><button type="button" className="secondary" onClick={onClose}>Cancelar</button><button className="primary" disabled={submitting}>{submitting ? 'Registrando…' : 'Transferir'}</button></div></div>
      </form>
    </Modal>
  );
}

function ReverseModal({ transfer, onClose, onDone }: { transfer: Transfer; onClose: () => void; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await treasuryApi.reverseTransfer(transfer.id, reason);
      await onDone();
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível estornar.'));
    }
  };
  return (
    <Modal title="Estornar transferência" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="form-stack">
        <ErrorBanner message={error} />
        <p className="muted">{transfer.fromAccount.name} → {transfer.toAccount.name} · {money(transfer.amount)} em {formatDate(transfer.transferDate)}. O estorno lança movimentos inversos na data de hoje; o registro original é preservado.</p>
        <label>Justificativa<input required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <div className="modal-foot"><span /><div><button type="button" className="secondary" onClick={onClose}>Cancelar</button><button className="primary">Confirmar estorno</button></div></div>
      </form>
    </Modal>
  );
}
