import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  BookOpen,
  ChevronRight,
  CircleDollarSign,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  ScrollText,
  Settings2,
  ShieldCheck,
  UserCog,
  Users,
  WalletCards,
  type LucideIcon,
} from 'lucide-react';

import '../styles.css';
import '../modules.css';
import { AccountPage } from '@/account/account-page';
import { AuditPage } from '@/admin/audit-page';
import { MembersPage } from '@/admin/members-page';
import { CashClosingPage, CashConfigurationPage } from '@/cash-closing/cash-closing-page';
import { RevenueTreasuryPage } from '@/cash-closing/revenue-treasury-page';
import { apiClient, type AuthSession } from '@/lib/api-client';
import { errorMessage } from '@/lib/format';
import { CashflowPage, OverviewPage } from '@/overview/overview-page';
import { PayablesPage } from '@/payables/payables-page';
import { ReceivablesPage } from '@/receivables/receivables-page';
import { ReconciliationPage } from '@/reconciliation/reconciliation-page';
import { RegistrationsPage } from '@/registrations/registrations-page';
import { ReportsPage } from '@/reports/reports-page';
import { TreasuryPage } from '@/treasury/treasury-page';

interface NavItem {
  label: string;
  icon: LucideIcon;
  permission?: string;
  group: 'Operação' | 'Controle' | 'Administração';
}

const NAV: NavItem[] = [
  { label: 'Visão geral', icon: LayoutDashboard, group: 'Operação' },
  { label: 'Contas a pagar', icon: ArrowUpRight, permission: 'payables:read', group: 'Operação' },
  { label: 'Contas a receber', icon: ArrowDownLeft, permission: 'receivables:read', group: 'Operação' },
  { label: 'Fechamento de caixas', icon: Banknote, permission: 'cash_closing:read', group: 'Operação' },
  { label: 'Receitas e tesouraria', icon: WalletCards, permission: 'revenue_declaration:read', group: 'Operação' },
  { label: 'Contas e transferências', icon: ArrowLeftRight, permission: 'treasury:read', group: 'Controle' },
  { label: 'Conciliação', icon: RefreshCw, permission: 'reconciliation:read', group: 'Controle' },
  { label: 'Fluxo de caixa', icon: Activity, group: 'Controle' },
  { label: 'Relatórios', icon: BarChart3, permission: 'reports:read', group: 'Controle' },
  { label: 'Cadastros', icon: BookOpen, permission: 'company:read', group: 'Administração' },
  { label: 'Usuários e acesso', icon: Users, permission: 'members:manage', group: 'Administração' },
  { label: 'Auditoria', icon: ScrollText, permission: 'audit:read', group: 'Administração' },
  { label: 'Configurações', icon: Settings2, permission: 'cash_closing:read', group: 'Administração' },
];

const SECTION_KEY = 'fincore:section';

export function AppShell({ session, onLogout, onSessionChange }: {
  session: AuthSession;
  onLogout: () => Promise<void>;
  onSessionChange: (session: AuthSession) => void;
}) {
  const can = (permission?: string) => !permission || session.permissions.includes(permission);
  const nav = useMemo(() => NAV.filter((item) => can(item.permission)), [session.permissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const [section, setSectionState] = useState(() => {
    const stored = sessionStorage.getItem(SECTION_KEY);
    return stored && (stored === 'Minha conta' || NAV.some((item) => item.label === stored)) ? stored : 'Visão geral';
  });
  const [companies, setCompanies] = useState<Array<{ id: string; name: string; current: boolean }>>([]);
  const [error, setError] = useState('');

  const setSection = (value: string) => {
    sessionStorage.setItem(SECTION_KEY, value);
    setSectionState(value);
  };

  // Falls back to the overview if the stored section is not permitted for this company/role.
  useEffect(() => {
    if (section !== 'Minha conta' && !nav.some((item) => item.label === section)) setSection('Visão geral');
  }, [nav, section]);

  useEffect(() => {
    apiClient.get<Array<{ id: string; name: string; current: boolean }>>('/auth/companies').then(setCompanies).catch(() => setCompanies([]));
  }, [session.company.id]);

  const switchCompany = async (companyId: string) => {
    try {
      onSessionChange(await apiClient.switchCompany(companyId));
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível trocar de empresa.'));
    }
  };

  const initials = session.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
  const groups = ['Operação', 'Controle', 'Administração'] as const;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><CircleDollarSign size={21} /></div><div><b>FinCore</b><span>ERP Financeiro</span></div></div>
        <div className="workspace">
          <span className="avatar">{initials}</span>
          <div>
            {companies.length > 1 ? (
              <select className="company-switch" aria-label="Empresa" value={session.company.id} onChange={(event) => void switchCompany(event.target.value)}>
                {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
              </select>
            ) : <b>{session.company.name}</b>}
            <small>Empresa atual</small>
          </div>
        </div>
        <nav aria-label="Navegação principal">
          {groups.map((group) => {
            const items = nav.filter((item) => item.group === group);
            if (!items.length) return null;
            return (
              <div key={group} className="nav-group">
                <span className="nav-group-label">{group}</span>
                {items.map((item) => (
                  <button key={item.label} className={section === item.label ? 'active' : ''} aria-current={section === item.label ? 'page' : undefined} onClick={() => setSection(item.label)}>
                    <item.icon size={18} /><span>{item.label}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="side-bottom">
          <div className="secure"><ShieldCheck size={17} /><span><b>Sessão protegida</b><small>{session.mfaEnabled ? '2FA ativo' : 'Ative o 2FA em Minha conta'}</small></span></div>
        </div>
      </aside>
      <main className="main">
        <header>
          <div className="breadcrumb"><span>{session.company.name}</span><ChevronRight size={14} /><b>{section}</b></div>
          <div className="header-actions">
            {error && <span className="session-error" role="alert">{error}</span>}
            <button className={`header-link${section === 'Minha conta' ? ' active' : ''}`} onClick={() => setSection('Minha conta')}>
              <UserCog size={16} /><span>{session.user.name}</span>
            </button>
            <button className="header-link" onClick={() => void onLogout()}><LogOut size={16} /><span>Sair</span></button>
          </div>
        </header>
        <div className="content" key={session.company.id}>
          {renderSection(section, session, can, setSection)}
        </div>
      </main>
    </div>
  );
}

function renderSection(section: string, session: AuthSession, can: (permission?: string) => boolean, navigate: (section: string) => void) {
  switch (section) {
    case 'Contas a pagar': return <PayablesPage canManage={can('payables:manage')} />;
    case 'Contas a receber': return <ReceivablesPage canManage={can('receivables:manage')} />;
    case 'Fechamento de caixas': return <CashClosingPage canManage={can('cash_closing:manage')} canReopen={can('cash_closing:reopen')} />;
    case 'Receitas e tesouraria': return <RevenueTreasuryPage canManage={can('revenue_declaration:manage')} />;
    case 'Contas e transferências': return <TreasuryPage canManage={can('treasury:manage')} />;
    case 'Conciliação': return <ReconciliationPage canManage={can('reconciliation:manage')} />;
    case 'Fluxo de caixa': return <CashflowPage />;
    case 'Relatórios': return <ReportsPage />;
    case 'Cadastros': return <RegistrationsPage canManage={can('payables:manage')} />;
    case 'Usuários e acesso': return <MembersPage />;
    case 'Auditoria': return <AuditPage />;
    case 'Configurações': return <CashConfigurationPage canManage={can('cash_closing:manage') || can('revenue_declaration:manage')} />;
    case 'Minha conta': return <AccountPage />;
    default: return <OverviewPage companyName={session.company.name} userName={session.user.name} onNavigate={navigate} />;
  }
}
