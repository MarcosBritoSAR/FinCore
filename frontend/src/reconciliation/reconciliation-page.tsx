import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCheck, FileUp, Link2, RefreshCw, Unlink, EyeOff, Undo2, Wand2 } from 'lucide-react';

import { EmptyState, ErrorBanner, Loading, Modal, Notice, PageHead, StatCard } from '@/components/page';
import { errorMessage, formatDate, formatDateTime, money, toneOf } from '@/lib/format';
import { treasuryApi, type TreasuryAccount } from '@/treasury/treasury-api';
import {
  readOfxFile,
  reconciliationApi,
  type BankLine,
  type BookMovement,
  type ImportedStatement,
  type LineStatusFilter,
  type Workspace,
} from './reconciliation-api';

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const confidenceLabel = { HIGH: 'Mesma data', MEDIUM: '±1 dia', LOW: 'até ±3 dias' } as const;

export function ReconciliationPage({ canManage }: { canManage: boolean }) {
  const [accounts, setAccounts] = useState<TreasuryAccount[] | null>(null);
  const [accountId, setAccountId] = useState('');
  const [status, setStatus] = useState<LineStatusFilter>('PENDING');
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [statements, setStatements] = useState<ImportedStatement[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<BankLine | null>(null);
  const [adjusting, setAdjusting] = useState<BankLine | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    treasuryApi
      .accounts()
      .then((data) => {
        const active = data.accounts.filter((account) => account.active);
        setAccounts(active);
        setAccountId((current) => current || active[0]?.id || '');
      })
      .catch((reason) => setError(errorMessage(reason, 'Não foi possível carregar as contas.')));
  }, []);

  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      const [data, history] = await Promise.all([
        reconciliationApi.workspace(accountId, status),
        reconciliationApi.statements(accountId),
      ]);
      setWorkspace(data);
      setStatements(history);
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar a conciliação.'));
    }
  }, [accountId, status]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError('');
    try {
      await action();
      if (success) setNotice(success);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, 'Operação não concluída.'));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file || !accountId) return;
    if (file.size > MAX_FILE_BYTES) return setError('O arquivo excede 4 MB.');
    const content = await readOfxFile(file);
    await run(async () => {
      const result = await reconciliationApi.importStatement(accountId, file.name, content);
      setNotice(`${result.newLines} novas linhas importadas de ${result.totalLines}${result.totalLines - result.newLines ? ` (${result.totalLines - result.newLines} já existiam — FITID repetido)` : ''}.`);
    }, '');
    if (fileInput.current) fileInput.current.value = '';
  };

  const highConfidence = (workspace?.lines ?? []).filter((line) => line.status === 'PENDING' && line.suggestion?.confidence === 'HIGH');

  if (!accounts) return <Loading />;

  return (
    <>
      <PageHead
        eyebrow="CONTROLE BANCÁRIO"
        title="Conciliação bancária"
        description="Importe extratos OFX, confirme os pareamentos sugeridos e trate tarifas e lançamentos exclusivos do banco."
        actions={canManage && accountId ? <>
          <input ref={fileInput} type="file" accept=".ofx,.OFX,application/x-ofx" hidden onChange={(event) => void onFile(event.target.files?.[0])} aria-label="Arquivo OFX" />
          <button className="primary" disabled={busy} onClick={() => fileInput.current?.click()}><FileUp size={16} />Importar OFX</button>
        </> : undefined}
      />
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <Notice message={notice} onDismiss={() => setNotice('')} />

      {accounts.length === 0 ? <EmptyState>Cadastre uma conta corrente para conciliar extratos.</EmptyState> : (
        <div className="cash-toolbar">
          <label>Conta
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          <div className="segmented" role="tablist" aria-label="Situação das linhas">
            {(['PENDING', 'RECONCILED', 'IGNORED', 'ALL'] as const).map((value) => (
              <button key={value} role="tab" aria-selected={status === value} className={status === value ? 'selected' : ''} onClick={() => setStatus(value)}>
                {{ PENDING: 'Pendentes', RECONCILED: 'Conciliadas', IGNORED: 'Ignoradas', ALL: 'Todas' }[value]}
              </button>
            ))}
          </div>
          <button className="secondary" onClick={() => void load()}><RefreshCw size={15} />Atualizar</button>
          {canManage && highConfidence.length > 0 && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void run(
                () => reconciliationApi.bulkMatch(highConfidence.map((line) => ({ lineId: line.id, movementId: line.suggestion!.id }))),
                `${highConfidence.length} linhas conciliadas.`,
              )}
            >
              <CheckCheck size={15} />Confirmar {highConfidence.length} sugestões de mesma data
            </button>
          )}
        </div>
      )}

      {workspace && (
        <>
          <div className="stat-row">
            <StatCard label="Saldo contábil atual" value={money(workspace.summary.bookBalance)} tone={toneOf(workspace.summary.bookBalance)} />
            <StatCard
              label="Saldo do banco (último extrato)"
              value={money(workspace.summary.bankBalance)}
              hint={workspace.summary.lastStatementEnd ? `em ${formatDate(workspace.summary.lastStatementEnd)}` : 'Extrato sem saldo informado'}
            />
            <StatCard
              label="Diferença na data do extrato"
              value={money(workspace.summary.difference)}
              tone={workspace.summary.difference && Number(workspace.summary.difference) !== 0 ? 'negative' : 'positive'}
              hint={workspace.summary.bookBalanceAtStatementEnd ? `contábil ${money(workspace.summary.bookBalanceAtStatementEnd)}` : undefined}
            />
            <StatCard label="Linhas" value={`${workspace.summary.pending} pendentes`} hint={`${workspace.summary.reconciled} conciliadas · ${workspace.summary.ignored} ignoradas`} />
          </div>

          <section className="card table-card">
            <div className="table-scroll">
              <table>
                <thead><tr><th>DATA</th><th>EXTRATO</th><th className="num">VALOR</th><th>LANÇAMENTO NO SISTEMA</th><th>AÇÕES</th></tr></thead>
                <tbody>
                  {workspace.lines.map((line) => (
                    <tr key={line.id}>
                      <td>{formatDate(line.postedAt)}</td>
                      <td>{line.description}<small>FITID {line.fitId}{line.transactionType ? ` · ${line.transactionType}` : ''}</small></td>
                      <td className={`num ${toneOf(line.amount)}`}>{money(line.amount)}</td>
                      <td>
                        {line.status === 'RECONCILED' && line.movement && (
                          <>
                            <span className="pill paid">Conciliado</span> {line.movement.description}
                            <small>{line.movement.typeLabel} · {formatDate(line.movement.movementDate)} · {line.reconciledBy?.name} em {formatDateTime(line.reconciledAt)}</small>
                          </>
                        )}
                        {line.status === 'IGNORED' && <><span className="pill">Ignorada</span><small>por {line.reconciledBy?.name}</small></>}
                        {line.status === 'PENDING' && (line.suggestion ? (
                          <>
                            <span className={`pill ${line.suggestion.confidence === 'HIGH' ? 'paid' : 'partial'}`}>Sugestão · {confidenceLabel[line.suggestion.confidence]}</span> {line.suggestion.description}
                            <small>{line.suggestion.typeLabel} · {formatDate(line.suggestion.movementDate)}</small>
                          </>
                        ) : <span className="muted">Sem correspondência automática</span>)}
                      </td>
                      <td>
                        {canManage && (
                          <div className="row-actions">
                            {line.status === 'PENDING' && line.suggestion && (
                              <button className="table-action" disabled={busy} onClick={() => void run(() => reconciliationApi.match(line.id, line.suggestion!.id), 'Linha conciliada.')}><Link2 size={13} />Confirmar</button>
                            )}
                            {line.status === 'PENDING' && <button className="ghost" disabled={busy} onClick={() => setPicking(line)}>Escolher lançamento</button>}
                            {line.status === 'PENDING' && <button className="ghost" disabled={busy} onClick={() => setAdjusting(line)}><Wand2 size={13} />Lançar ajuste</button>}
                            {line.status === 'PENDING' && <button className="ghost" disabled={busy} onClick={() => void run(() => reconciliationApi.ignore(line.id), 'Linha ignorada.')}><EyeOff size={13} />Ignorar</button>}
                            {line.status === 'RECONCILED' && <button className="ghost" disabled={busy} onClick={() => window.confirm('Desfazer esta conciliação? Ajustes bancários terão o efeito contábil revertido.') && void run(() => reconciliationApi.unmatch(line.id), 'Conciliação desfeita.')}><Unlink size={13} />Desfazer</button>}
                            {line.status === 'IGNORED' && <button className="ghost" disabled={busy} onClick={() => void run(() => reconciliationApi.restore(line.id), 'Linha reativada.')}><Undo2 size={13} />Reativar</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {workspace.lines.length === 0 && <EmptyState>{status === 'PENDING' ? 'Nenhuma linha pendente. Importe um extrato OFX para começar.' : 'Nenhuma linha nesta situação.'}</EmptyState>}
            </div>
          </section>

          {status === 'PENDING' && workspace.unmatchedMovements.length > 0 && (
            <section className="card table-card section-gap">
              <div className="toolbar"><h2 className="toolbar-title">Lançamentos do sistema sem extrato no período ({workspace.unmatchedMovements.length})</h2></div>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>DATA</th><th>TIPO</th><th>DESCRIÇÃO</th><th className="num">VALOR</th></tr></thead>
                  <tbody>
                    {workspace.unmatchedMovements.map((movement) => (
                      <tr key={movement.id}><td>{formatDate(movement.movementDate)}</td><td>{movement.typeLabel}</td><td>{movement.description}</td><td className={`num ${toneOf(movement.amount)}`}>{money(movement.amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card section-gap">
            <h2>Extratos importados</h2>
            {statements.length === 0 && <p className="muted">Nenhum extrato importado nesta conta.</p>}
            {statements.map((statement) => (
              <div className="file-row" key={statement.id}>
                <FileUp size={16} />
                <div><b>{statement.fileName}</b><small>{formatDate(statement.periodStart)} a {formatDate(statement.periodEnd)} · {statement.newLines}/{statement.totalLines} linhas novas · {statement.importedBy?.name} em {formatDateTime(statement.createdAt)}</small></div>
                {statement.ledgerBalance && <span className="pill">Saldo {money(statement.ledgerBalance)}</span>}
              </div>
            ))}
          </section>
        </>
      )}

      {picking && workspace && (
        <PickMovementModal
          line={picking}
          movements={workspace.unmatchedMovements}
          onClose={() => setPicking(null)}
          onPick={(movement) => {
            setPicking(null);
            void run(() => reconciliationApi.match(picking.id, movement.id), 'Linha conciliada.');
          }}
        />
      )}
      {adjusting && (
        <AdjustmentModal
          line={adjusting}
          onClose={() => setAdjusting(null)}
          onSubmit={(description) => {
            const line = adjusting;
            setAdjusting(null);
            void run(() => reconciliationApi.adjustment(line.id, description), 'Ajuste lançado e conciliado.');
          }}
        />
      )}
    </>
  );
}

function PickMovementModal({ line, movements, onClose, onPick }: {
  line: BankLine;
  movements: BookMovement[];
  onClose: () => void;
  onPick: (movement: BookMovement) => void;
}) {
  const sameAmount = movements.filter((movement) => movement.amount === line.amount);
  return (
    <Modal title="Escolher lançamento correspondente" onClose={onClose} wide>
      <p className="muted">Extrato: {line.description} · {money(line.amount)} em {formatDate(line.postedAt)}. Somente lançamentos com o mesmo valor podem ser conciliados.</p>
      {sameAmount.length === 0 && <EmptyState>Nenhum lançamento pendente com o mesmo valor. Se for tarifa ou rendimento, use “Lançar ajuste”.</EmptyState>}
      {sameAmount.map((movement) => (
        <div className="match" key={movement.id}>
          <div><b>{movement.description}</b><small>{movement.typeLabel} · {formatDate(movement.movementDate)} · {money(movement.amount)}</small></div>
          <button className="table-action" onClick={() => onPick(movement)}>Conciliar</button>
        </div>
      ))}
    </Modal>
  );
}

function AdjustmentModal({ line, onClose, onSubmit }: { line: BankLine; onClose: () => void; onSubmit: (description: string) => void }) {
  const [description, setDescription] = useState(line.description.slice(0, 200));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(description);
  };
  return (
    <Modal title="Lançar ajuste bancário" onClose={onClose}>
      <form className="form-stack" onSubmit={submit}>
        <p className="muted">Cria um movimento de {money(line.amount)} em {formatDate(line.postedAt)} na conta e o concilia com esta linha. Use para tarifas, IOF, rendimentos e outros lançamentos feitos pelo banco.</p>
        <label>Descrição<input required minLength={3} maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <div className="modal-foot"><span /><div><button type="button" className="secondary" onClick={onClose}>Cancelar</button><button className="primary">Lançar e conciliar</button></div></div>
      </form>
    </Modal>
  );
}
