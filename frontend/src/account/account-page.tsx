import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck, Smartphone } from 'lucide-react';

import { ErrorBanner, Loading, Notice, PageHead } from '@/components/page';
import { errorMessage, formatDateTime } from '@/lib/format';
import { accountApi, describeUserAgent, type AccountProfile, type AccountSession } from './account-api';
import { PasswordForm } from './password-form';

export function AccountPage() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [profileData, sessionData] = await Promise.all([accountApi.profile(), accountApi.sessions()]);
      setProfile(profileData);
      setSessions(sessionData);
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar a conta.'));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!profile) return <Loading />;

  return (
    <>
      <PageHead eyebrow="SEGURANÇA" title="Minha conta" description={`${profile.name} · ${profile.email}`} />
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <Notice message={notice} onDismiss={() => setNotice('')} />
      <div className="account-layout">
        <section className="card">
          <h2>Senha</h2>
          <p className="muted">Última alteração: {formatDateTime(profile.passwordChangedAt ?? profile.createdAt)}</p>
          <PasswordForm onChanged={async () => { setNotice('Senha alterada. As outras sessões foram encerradas.'); await load(); }} />
        </section>
        <MfaCard enabled={profile.mfaEnabled} onChange={async (message) => { setNotice(message); await load(); }} onError={setError} />
      </div>
      <section className="card section-gap">
        <div className="card-head">
          <div><h2>Sessões ativas</h2><p>Sessões expiram após 8 horas ou 2 horas sem uso.</p></div>
          {sessions.length > 1 && <button className="secondary" onClick={async () => {
            try {
              const result = await accountApi.revokeOthers();
              setNotice(`${result.revoked} sessões encerradas.`);
              await load();
            } catch (reason) { setError(errorMessage(reason, 'Não foi possível encerrar as sessões.')); }
          }}><LogOut size={15} />Encerrar as outras</button>}
        </div>
        {sessions.map((session) => (
          <div className="file-row" key={session.id}>
            <Smartphone size={16} />
            <div>
              <b>{describeUserAgent(session.userAgent)}{session.current ? ' · esta sessão' : ''}</b>
              <small>{session.company.name} · IP {session.ipAddress ?? '—'} · último uso {formatDateTime(session.lastSeenAt)} · início {formatDateTime(session.createdAt)}</small>
            </div>
            {!session.current && <button className="ghost" onClick={async () => {
              try { await accountApi.revokeSession(session.id); await load(); } catch (reason) { setError(errorMessage(reason, 'Não foi possível encerrar a sessão.')); }
            }}>Encerrar</button>}
          </div>
        ))}
      </section>
    </>
  );
}

function MfaCard({ enabled, onChange, onError }: { enabled: boolean; onChange: (message: string) => Promise<void>; onError: (message: string) => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');

  const start = async () => {
    try { setSetup(await accountApi.startMfa()); } catch (reason) { onError(errorMessage(reason, 'Não foi possível iniciar a configuração.')); }
  };
  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await accountApi.enableMfa(code);
      setSetup(null);
      setCode('');
      await onChange('Verificação em duas etapas ativada. Ela será exigida no próximo login.');
    } catch (reason) { onError(errorMessage(reason, 'Código inválido.')); }
  };
  const disable = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await accountApi.disableMfa(password, code);
      setCode('');
      setPassword('');
      await onChange('Verificação em duas etapas desativada.');
    } catch (reason) { onError(errorMessage(reason, 'Não foi possível desativar.')); }
  };

  return (
    <section className="card">
      <h2><ShieldCheck size={16} /> Verificação em duas etapas</h2>
      {enabled ? (
        <form className="form-stack" onSubmit={(event) => void disable(event)}>
          <p><span className="pill paid">Ativa</span> O login exige o código do aplicativo autenticador.</p>
          <label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>Código atual<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} /></label>
          <button className="secondary">Desativar 2FA</button>
        </form>
      ) : setup ? (
        <form className="form-stack" onSubmit={(event) => void confirm(event)}>
          <p>1. No Google Authenticator, Microsoft Authenticator, 1Password ou similar, adicione uma conta pela <b>chave de configuração</b>:</p>
          <div className="secret-box"><code>{setup.secret.match(/.{1,4}/g)?.join(' ')}</code></div>
          <p className="muted">Em um celular com o aplicativo instalado, você também pode <a href={setup.otpauthUrl}>abrir o link de configuração</a>. Tipo: baseado em tempo, 6 dígitos.</p>
          <label>2. Digite o código exibido<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} /></label>
          <div className="row-actions"><button className="primary">Ativar</button><button type="button" className="secondary" onClick={() => setSetup(null)}>Cancelar</button></div>
        </form>
      ) : (
        <>
          <p className="muted">Protege a conta mesmo se a senha vazar: além da senha, o login pedirá um código de 6 dígitos gerado no seu celular.</p>
          <button className="primary" onClick={() => void start()}>Configurar 2FA</button>
        </>
      )}
    </section>
  );
}
