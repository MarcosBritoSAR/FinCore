import { useCallback, useEffect, useState } from 'react';
import { CircleDollarSign, LoaderCircle, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';

import {
  ApiClientError,
  apiClient,
  type AuthSession,
  type CompanySummary,
} from '@/lib/api-client';
import PrototypeApp from '@/prototype/prototype-app';

type GateState =
  | { status: 'loading' }
  | { status: 'signed-out'; message?: string }
  | { status: 'error'; message: string }
  | { status: 'authenticated'; session: AuthSession; message?: string };

function isCompanySelectionDetails(
  details: unknown,
): details is { companies: CompanySummary[] } {
  if (typeof details !== 'object' || details === null || !('companies' in details)) {
    return false;
  }

  const companies = details.companies;

  return (
    Array.isArray(companies) &&
    companies.every(
      (company) =>
        typeof company === 'object' &&
        company !== null &&
        'id' in company &&
        typeof company.id === 'string' &&
        'name' in company &&
        typeof company.name === 'string',
    )
  );
}

export function AuthGate() {
  const [state, setState] = useState<GateState>({ status: 'loading' });

  const loadSession = useCallback(async () => {
    setState({ status: 'loading' });

    try {
      const session = await apiClient.currentSession();
      setState({ status: 'authenticated', session });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        setState({ status: 'signed-out' });
        return;
      }

      setState({
        status: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível verificar a sessão com a API.',
      });
    }
  }, []);

  useEffect(() => {
    void loadSession();

    const handleExpiredSession = () => setState({ status: 'signed-out', message: 'Sua sessão expirou. Entre novamente.' });
    window.addEventListener('fincore:session-expired', handleExpiredSession);

    return () => window.removeEventListener('fincore:session-expired', handleExpiredSession);
  }, [loadSession]);

  const handleAuthenticated = (session: AuthSession) => {
    setState({ status: 'authenticated', session });
  };

  const handleLogout = async () => {
    try {
      await apiClient.logout();
      setState({ status: 'signed-out' });
    } catch (error) {
      setState((current) =>
        current.status === 'authenticated'
          ? {
              ...current,
              message:
                error instanceof Error
                  ? `Não foi possível encerrar a sessão: ${error.message}`
                  : 'Não foi possível encerrar a sessão.',
            }
          : current,
      );
    }
  };

  if (state.status === 'loading') {
    return (
      <main className="auth-state">
        <LoaderCircle className="auth-spinner" size={28} />
        <p>Verificando conexão segura…</p>
      </main>
    );
  }

  if (state.status === 'error') {
    return (
      <main className="auth-state">
        <div className="auth-state-icon"><RefreshCw size={22} /></div>
        <h1>Não foi possível conectar à API</h1>
        <p>{state.message}</p>
        <button className="primary" onClick={() => void loadSession()}>
          <RefreshCw size={16} /> Tentar novamente
        </button>
      </main>
    );
  }

  if (state.status === 'signed-out') {
    return <LoginScreen onAuthenticated={handleAuthenticated} message={state.message} />;
  }

  return (
    <div className="authenticated-app">
      <div className="session-toolbar">
        <div><ShieldCheck size={16} /><span>Sessão protegida</span></div>
        <span className="session-company">{state.session.company.name} · {state.session.user.email}</span>
        {state.message && <span className="session-error" role="alert">{state.message}</span>}
        <button className="session-logout" onClick={() => void handleLogout()}>
          <LogOut size={15} /> Sair
        </button>
      </div>
      <div className="demo-banner" role="status">
        <b>Módulos conectados:</b> Visão Geral, Fluxo de Caixa, Contas a Pagar, Contas a Receber, Fechamento de Caixas e Receitas usam dados persistidos da empresa autenticada.
        Conciliação e Relatórios permanecem demonstrativos.
      </div>
      <PrototypeApp
        companyName={state.session.company.name}
        userName={state.session.user.name}
        canManagePayables={state.session.permissions.includes('payables:manage')}
        canManageReceivables={state.session.permissions.includes('receivables:manage')}
        canManageCashClosing={state.session.permissions.includes('cash_closing:manage')}
        canReopenCashClosing={state.session.permissions.includes('cash_closing:reopen')}
        canManageRevenue={state.session.permissions.includes('revenue_declaration:manage')}
      />
    </div>
  );
}

function LoginScreen({
  onAuthenticated,
  message,
}: {
  onAuthenticated: (session: AuthSession) => void;
  message?: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [error, setError] = useState(message ?? '');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const session = await apiClient.login({
        email,
        password,
        ...(companyId ? { companyId } : {}),
      });
      onAuthenticated(session);
    } catch (submitError) {
      if (
        submitError instanceof ApiClientError &&
        submitError.code === 'COMPANY_SELECTION_REQUIRED' &&
        isCompanySelectionDetails(submitError.details)
      ) {
        setCompanies(submitError.details.companies);
        setError('Sua conta possui acesso a mais de uma empresa. Selecione qual deseja abrir.');
      } else {
        setError(
          submitError instanceof Error
            ? submitError.message
            : 'Não foi possível entrar. Tente novamente.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <div className="login-brand">
          <span className="login-brand-mark"><CircleDollarSign size={23} /></span>
          <span><b>FinCore</b><small>ERP Financeiro</small></span>
        </div>
        <div className="login-heading">
          <h1>Acesse sua conta</h1>
          <p>Entre com suas credenciais individuais.</p>
        </div>
        {error && <div className="login-error" role="alert">{error}</div>}
        <label>
          E-mail
          <input
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="current-password"
            required
            minLength={12}
            maxLength={72}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {companies.length > 0 && (
          <label>
            Empresa
            <select
              required
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
            >
              <option value="" disabled>Selecione uma empresa</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>{company.name}</option>
              ))}
            </select>
          </label>
        )}
        <button className="primary login-submit" type="submit" disabled={submitting}>
          {submitting && <LoaderCircle className="auth-spinner" size={16} />}
          {submitting ? 'Validando…' : 'Entrar'}
        </button>
        <div className="login-security"><ShieldCheck size={15} /> Sessão protegida por conexão segura</div>
      </form>
    </main>
  );
}
