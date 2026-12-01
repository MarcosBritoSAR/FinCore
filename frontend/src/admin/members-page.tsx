import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, KeyRound, Lock, ShieldOff, UserPlus } from 'lucide-react';

import { EmptyState, ErrorBanner, Loading, Modal, Notice, PageHead } from '@/components/page';
import { errorMessage, formatDateTime } from '@/lib/format';
import { adminApi, type Member, type Role, type RoleKey } from './admin-api';

export function MembersPage() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [secret, setSecret] = useState<{ title: string; email: string; password: string } | null>(null);
  const [showRoles, setShowRoles] = useState(false);

  const load = useCallback(async () => {
    try {
      const [memberData, roleData] = await Promise.all([adminApi.members(), adminApi.roles()]);
      setMembers(memberData);
      setRoles(roleData);
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar os usuários.'));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const act = async (action: () => Promise<unknown>, success: string) => {
    setError('');
    try {
      await action();
      setNotice(success);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, 'Operação não concluída.'));
    }
  };

  if (!members) return <Loading />;

  return (
    <>
      <PageHead
        eyebrow="ADMINISTRAÇÃO"
        title="Usuários e acesso"
        description="Convide pessoas, defina papéis por empresa e gerencie credenciais e bloqueios."
        actions={<>
          <button className="secondary" onClick={() => setShowRoles(!showRoles)}>{showRoles ? 'Ocultar papéis' : 'Ver papéis e permissões'}</button>
          <button className="primary" onClick={() => setInviteOpen(true)}><UserPlus size={16} />Adicionar usuário</button>
        </>}
      />
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <Notice message={notice} onDismiss={() => setNotice('')} />

      {showRoles && (
        <div className="role-grid">
          {roles.map((role) => (
            <section className="card" key={role.key}>
              <h2>{role.name}</h2>
              <p className="muted">{role.description}</p>
              <ul className="permission-list">{role.permissions.map((permission) => <li key={permission.key}>{permission.description}</li>)}</ul>
            </section>
          ))}
        </div>
      )}

      <section className="card table-card">
        <div className="table-scroll">
          <table>
            <thead><tr><th>USUÁRIO</th><th>PAPEL</th><th>SEGURANÇA</th><th>ÚLTIMO ACESSO</th><th>SITUAÇÃO</th><th>AÇÕES</th></tr></thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td><b>{member.user.name}</b>{member.isCurrentUser && ' (você)'}<small>{member.user.email}</small></td>
                  <td>
                    <select
                      aria-label={`Papel de ${member.user.name}`}
                      value={member.role.key}
                      disabled={member.isCurrentUser || !member.active}
                      onChange={(event) => void act(() => adminApi.updateMember(member.id, { roleKey: event.target.value as RoleKey }), 'Papel atualizado. As sessões do usuário nesta empresa foram encerradas.')}
                    >
                      {roles.map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}
                    </select>
                  </td>
                  <td>
                    <div className="tag-list">
                      {member.user.mfaEnabled ? <span className="pill paid">2FA ativo</span> : <span className="pill">Sem 2FA</span>}
                      {member.user.mustChangePassword && <span className="pill partial">Senha provisória</span>}
                      {member.user.locked && <span className="pill open">Bloqueado</span>}
                    </div>
                  </td>
                  <td>{formatDateTime(member.lastSeenAt)}</td>
                  <td>{member.active ? <span className="pill paid">Ativo</span> : <span className="pill">Inativo</span>}</td>
                  <td>
                    {!member.isCurrentUser && (
                      <div className="row-actions">
                        <button className="ghost" onClick={() => {
                          if (window.confirm(member.active ? `Desativar o acesso de ${member.user.name}? As sessões serão encerradas.` : `Reativar o acesso de ${member.user.name}?`)) {
                            void act(() => adminApi.updateMember(member.id, { active: !member.active }), member.active ? 'Acesso desativado.' : 'Acesso reativado.');
                          }
                        }}>{member.active ? 'Desativar' : 'Reativar'}</button>
                        {member.user.locked && <button className="ghost" onClick={() => void act(() => adminApi.unlock(member.id), 'Usuário desbloqueado.')}><Lock size={13} />Desbloquear</button>}
                        {!member.user.sharedWithOtherCompanies && member.active && (
                          <button className="ghost" onClick={async () => {
                            if (!window.confirm(`Gerar nova senha provisória para ${member.user.name}? Todas as sessões serão encerradas.`)) return;
                            try {
                              const result = await adminApi.resetPassword(member.id);
                              setSecret({ title: 'Senha redefinida', email: member.user.email, password: result.temporaryPassword });
                              await load();
                            } catch (reason) {
                              setError(errorMessage(reason, 'Não foi possível redefinir a senha.'));
                            }
                          }}><KeyRound size={13} />Redefinir senha</button>
                        )}
                        {member.user.mfaEnabled && !member.user.sharedWithOtherCompanies && (
                          <button className="ghost" onClick={() => window.confirm('Remover a verificação em duas etapas deste usuário?') && void act(() => adminApi.resetMfa(member.id), '2FA removido; o usuário poderá configurá-lo novamente.')}><ShieldOff size={13} />Remover 2FA</button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {members.length === 0 && <EmptyState>Nenhum usuário.</EmptyState>}
        </div>
      </section>
      <p className="muted small-print">Usuários que também acessam outras empresas mantêm credenciais próprias: a redefinição de senha e de 2FA deve ser feita pelo próprio usuário em “Minha conta”.</p>

      {inviteOpen && (
        <InviteModal
          roles={roles}
          onClose={() => setInviteOpen(false)}
          onCreated={async (email, password) => {
            setInviteOpen(false);
            if (password) setSecret({ title: 'Usuário criado', email, password });
            else setNotice('Usuário existente vinculado à empresa. Ele continua usando a própria senha.');
            await load();
          }}
        />
      )}
      {secret && <SecretModal {...secret} onClose={() => setSecret(null)} />}
    </>
  );
}

function InviteModal({ roles, onClose, onCreated }: { roles: Role[]; onClose: () => void; onCreated: (email: string, password: string | null) => Promise<void> }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleKey, setRoleKey] = useState<RoleKey>('FINANCE_USER');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await adminApi.createMember({ name, email, roleKey });
      await onCreated(email, result.temporaryPassword);
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível adicionar o usuário.'));
    }
  };
  return (
    <Modal title="Adicionar usuário" onClose={onClose}>
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <ErrorBanner message={error} />
        <label>Nome<input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>E-mail<input type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Papel<select value={roleKey} onChange={(event) => setRoleKey(event.target.value as RoleKey)}>{roles.map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}</select></label>
        <p className="muted">Novos usuários recebem uma senha provisória, exibida uma única vez, e precisam trocá-la no primeiro acesso.</p>
        <div className="modal-foot"><span /><div><button type="button" className="secondary" onClick={onClose}>Cancelar</button><button className="primary">Adicionar</button></div></div>
      </form>
    </Modal>
  );
}

function SecretModal({ title, email, password, onClose }: { title: string; email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <p>Entregue a senha provisória a <b>{email}</b> por um canal seguro. Ela não será exibida novamente e deverá ser trocada no primeiro acesso.</p>
      <div className="secret-box"><code>{password}</code>
        <button className="secondary" onClick={() => void navigator.clipboard.writeText(password).then(() => setCopied(true))}><Copy size={14} />{copied ? 'Copiada' : 'Copiar'}</button>
      </div>
      <div className="modal-foot"><span /><div><button className="primary" onClick={onClose}>Concluir</button></div></div>
    </Modal>
  );
}
