import React, { useState } from 'react';
import { Activity, ArrowDownLeft, ArrowUpRight, Banknote, BarChart3, BookOpen, CalendarDays, Check, ChevronRight, CircleDollarSign, FileCheck2, FileText, LayoutDashboard, Menu, Plus, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, WalletCards, X } from 'lucide-react';
import '../styles.css';
import { PayablesPage } from '@/payables/payables-page';
import { ReceivablesPage } from '@/receivables/receivables-page';
import { CashflowPage, OverviewPage } from '@/overview/overview-page';
import { CashClosingPage, CashConfigurationPage } from '@/cash-closing/cash-closing-page';
import { RevenueTreasuryPage } from '@/cash-closing/revenue-treasury-page';
const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
function currentPeriodLabel(): string {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const format = (value: Date) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(value);
    return `${format(start)} — ${format(end)} ${now.getFullYear()}`;
}
function App({
    companyName,
    userName,
    canManagePayables,
    canManageReceivables,
    canManageCashClosing,
    canReopenCashClosing,
    canManageRevenue,
}: {
    companyName: string;
    userName: string;
    canManagePayables: boolean;
    canManageReceivables: boolean;
    canManageCashClosing: boolean;
    canReopenCashClosing: boolean;
    canManageRevenue: boolean;
}) {
    const [section, setSection] = useState('Visão geral');
    const [toast, setToast] = useState('');
    const [closingDate, setClosingDate] = useState('2026-09-30');
    const nav = [
        { label: 'Visão geral', icon: LayoutDashboard },
        { label: 'Contas a pagar', icon: ArrowUpRight },
        { label: 'Contas a receber', icon: ArrowDownLeft },
        { label: 'Fechamento de caixas', icon: Banknote },
        { label: 'Receitas e tesouraria', icon: WalletCards },
        { label: 'Fluxo de caixa', icon: Activity },
        { label: 'Conciliação', icon: RefreshCw },
        { label: 'Relatórios', icon: BarChart3 },
        { label: 'Cadastros', icon: BookOpen },
    ];
    const notify = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2800); };
    const userInitials = userName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
    const title = section === 'Visão geral' ? 'Visão geral' : section;
    return <div className="shell">
    <aside className="sidebar"><div className="brand"><div className="brand-mark"><CircleDollarSign size={21}/></div><div><b>FinCore</b><span>ERP Financeiro</span></div></div><div className="workspace"><span className="avatar">{userInitials}</span><div><b>{companyName}</b><small>Empresa autenticada</small></div><ChevronRight size={15}/></div><nav>{nav.map(n => <button key={n.label} className={section === n.label ? 'active' : ''} onClick={() => setSection(n.label)}><n.icon size={18}/><span>{n.label}</span></button>)}</nav><div className="side-bottom"><div className="secure"><ShieldCheck size={17}/><span><b>Ambiente seguro</b><small>Auditoria ativa</small></span></div><button className="settings" onClick={() => setSection('Configurações')}><Settings2 size={18}/>Configurações</button></div></aside>
    <main className="main"><header><div className="breadcrumb"><span>FinCore</span><ChevronRight size={14}/><b>{title}</b></div><div className="header-actions"><div className="period"><CalendarDays size={16}/><span>{currentPeriodLabel()}</span><ChevronRight size={14}/></div><button className="icon-btn"><span className="bell-dot"/>◌</button><div className="user">{userInitials}</div></div></header>
      <div className="content">{section === 'Visão geral' ? <OverviewPage companyName={companyName} userName={userName} onNavigate={setSection}/> : section === 'Contas a pagar' ? <PayablesPage canManage={canManagePayables} /> : section === 'Contas a receber' ? <ReceivablesPage canManage={canManageReceivables} /> : section === 'Fechamento de caixas' ? <CashClosingPage canManage={canManageCashClosing} canReopen={canReopenCashClosing} /> : section === 'Receitas e tesouraria' ? <RevenueTreasuryPage canManage={canManageRevenue} /> : section === 'Fluxo de caixa' ? <CashflowPage /> : section === 'Conciliação' ? <Reconciliation notify={notify}/> : section === 'Relatórios' ? <Reports totals={{ receivable: 0, payable: 0, paid: 0 }}/> : section === 'Configurações' ? <CashConfigurationPage canManage={canManageCashClosing || canManageRevenue} /> : <Registers />}</div>
    </main>{toast && <div className="toast"><Check size={17}/>{toast}</div>}
  </div>;
}
function PageHead({ eyebrow, heading, description, action }: {
    eyebrow: string;
    heading: string;
    description: string;
    action?: React.ReactNode;
}) { return <div className="page-head"><div><div className="eyebrow">{eyebrow}</div><h1>{heading}</h1><p>{description}</p></div>{action}</div>; }
function Metric({ label, value, sub, trend, tone, icon }: {
    label: string;
    value: string;
    sub?: string;
    trend?: string;
    tone: string;
    icon: React.ReactNode;
}) { return <div className="metric"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-copy"><span>{label}</span><strong>{value}</strong><small>{trend ? <b className="positive">↑ {trend}</b> : sub}</small></div></div>; }
function Reconciliation({ notify }: {
    notify: (s: string) => void;
}) { return <><PageHead eyebrow="CONTROLE BANCÁRIO" heading="Conciliação bancária" description="Importe extratos e confirme os pareamentos sugeridos pelo motor de matching." action={<button className="primary" onClick={() => notify('Importador OFX pronto para receber um arquivo.')}> <Plus size={17}/>Importar OFX</button>}/><div className="recon-grid"><div className="card import-card"><div className="drop-icon"><FileCheck2 size={25}/></div><h2>Extratos importados</h2><p>Os arquivos OFX são processados com idempotência por FITID.</p><button className="secondary" onClick={() => notify('Seletor de arquivos OFX aberto.')}>Selecionar arquivo</button><div className="file-row"><FileText size={17}/><div><b>extrato_outubro.ofx</b><small>31 out 2026 · 48 linhas</small></div><span className="pill paid">Processado</span></div></div><div className="card"><div className="card-head"><div><h2>Para confirmar</h2><p>Matching por valor e data ±2 dias</p></div><span className="count">3</span></div>{['TED • Distribuidora Norte', 'PIX recebido • Mercado Aurora', 'Tarifa bancária • Outubro'].map((x, i) => <div className="match" key={x}><div className="mini-icon blue"><RefreshCw size={16}/></div><div><b>{x}</b><small>{i === 0 ? 'R$ 12.780,00 · 30 out' : 'R$ 4.630,00 · 29 out'}</small></div><button className="table-action" onClick={() => notify('Conciliação confirmada e movimentação bloqueada para edição.')}>Confirmar</button></div>)}</div></div></>; }
function Reports({ totals }: {
    totals: any;
}) { return <><PageHead eyebrow="ANÁLISE GERENCIAL" heading="Relatórios financeiros" description="Indicadores para decisão, no regime de caixa ou competência." action={<button className="secondary"><FileText size={16}/>Exportar relatório</button>}/><div className="report-grid"><div className="card report-main"><div className="card-head"><div><h2>DRE simplificado</h2><p>Outubro 2026 · Regime de competência</p></div><span className="pill paid">Competência</span></div><div className="dre"><div><span>Receita bruta</span><b>{money(totals.receivable + 28400)}</b></div><div className="indent"><span>(-) Custos variáveis</span><b className="negative">-{money(18420)}</b></div><div className="subtotal"><span>Margem de contribuição</span><b>{money(totals.receivable + 9980)}</b></div><div className="indent"><span>(-) Despesas fixas</span><b className="negative">-{money(14780)}</b></div><div className="total"><span>Resultado operacional</span><b className="positive">{money(totals.receivable - 4800)}</b></div></div></div><div className="card"><div className="card-head"><div><h2>Indicadores</h2><p>Comparativo com setembro</p></div></div><div className="indicator"><span>Margem operacional</span><b>18,6%</b><small className="positive">↑ 2,4 p.p.</small></div><div className="indicator"><span>Inadimplência</span><b>3,2%</b><small className="positive">↓ 0,8 p.p.</small></div><div className="indicator"><span>Cobertura de caixa</span><b>2,8 meses</b><small className="positive">↑ 0,3 mês</small></div></div></div></>; }
function Registers() { return <><PageHead eyebrow="DADOS MESTRES" heading="Cadastros" description="Estruturas que sustentam a classificação e a rastreabilidade financeira."/><div className="register-grid">{[['Plano de contas', '24 contas analíticas', BookOpen], ['Centros de custo', '8 centros ativos', SlidersHorizontal], ['Contas financeiras', '3 contas conectadas', Banknote], ['Parceiros', '184 clientes e fornecedores', FileText]].map(([a, b, I]) => <div className="card register" key={a as string}><div className="register-icon"><I size={20}/></div><h2>{a as string}</h2><p>{b as string}</p><button className="ghost">Gerenciar <ChevronRight size={15}/></button></div>)}</div></>; }
function Settings({ closingDate, setClosingDate, notify }: {
    closingDate: string;
    setClosingDate: (s: string) => void;
    notify: (s: string) => void;
}) { return <><PageHead eyebrow="ADMINISTRAÇÃO" heading="Configurações" description="Parâmetros do ambiente financeiro e controles de acesso."/><section className="card settings-card"><div className="setting-row"><div><h2>Data de fechamento financeiro</h2><p>Lançamentos anteriores ou iguais à data ficam bloqueados para edição.</p></div><input type="date" value={closingDate} onChange={e => { setClosingDate(e.target.value); notify('Data de fechamento atualizada.'); }}/></div><div className="setting-row"><div><h2>Modo de auditoria</h2><p>Criação, baixa, estorno e alterações geram AuditLog imutável.</p></div><span className="pill paid"><ShieldCheck size={14}/> Ativo</span></div><div className="setting-row"><div><h2>Idempotência</h2><p>Chaves evitam duplicidade em lançamentos e webhooks bancários.</p></div><span className="pill paid"><Check size={14}/> Protegido</span></div></section></>; }
export default App;
