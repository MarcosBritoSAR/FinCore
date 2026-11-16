import { useCallback, useEffect, useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  ChevronRight,
  LoaderCircle,
  RefreshCw,
  WalletCards,
} from 'lucide-react';

import { ApiClientError } from '@/lib/api-client';
import { fetchOverview, type OverviewData } from './overview-api';
import './overview.css';

function money(value: string): string {
  const [whole, cents] = new Decimal(value).toFixed(2).split('.');
  return `R$ ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
  }).format(new Date(`${value}T12:00:00`));
}

function errorText(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  return error instanceof Error ? error.message : 'Não foi possível carregar a visão geral.';
}

export function OverviewPage({
  companyName,
  userName,
  onNavigate,
}: {
  companyName: string;
  userName: string;
  onNavigate: (section: string) => void;
}) {
  const { data, error, loading, refresh } = useOverviewData();
  const firstName = userName.trim().split(/\s+/)[0] || 'Olá';

  return (
    <>
      <div className="page-head overview-head">
        <div>
          <div className="eyebrow">RESUMO FINANCEIRO · {data ? monthLabel(data.asOf) : 'CARREGANDO'}</div>
          <h1>Olá, {firstName}</h1>
          <p>Dados financeiros registrados para {companyName}.</p>
        </div>
        <button className="secondary" type="button" onClick={() => void refresh()}>
          <RefreshCw size={16} /> Atualizar dados
        </button>
      </div>

      <div className="status-strip overview-status">
        <div><span className="pulse" />{data ? `Dados atualizados em ${dateLabel(data.asOf)}` : 'Consultando dados persistidos'}</div>
        <span>Saldo por movimentos registrados</span>
        <span>Receitas e despesas persistidas por empresa</span>
      </div>

      {error && (
        <div className="overview-error" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button className="secondary" type="button" onClick={() => void refresh()}>
            <RefreshCw size={15} /> Tentar novamente
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="overview-loading"><LoaderCircle className="auth-spinner" size={23} /> Carregando dados financeiros...</div>
      ) : data ? (
        <>
          <div className="metrics overview-metrics">
            <Metric label="Saldo em contas" value={money(data.accounts.balance)} sub={`${data.accounts.activeCount} ${data.accounts.activeCount === 1 ? 'conta ativa' : 'contas ativas'} · saldo por movimentos`} tone="blue" icon={<WalletCards />} />
            <Metric label="Receitas no mês" value={money(data.month.income)} sub={`Recebimentos líquidos · até ${dateLabel(data.asOf)}`} tone="green" icon={<ArrowDownLeft />} />
            <Metric label="Despesas realizadas" value={money(data.month.realizedOutflow)} sub={`Baixas líquidas no mês · até ${dateLabel(data.asOf)}`} tone="orange" icon={<ArrowUpRight />} />
            <Metric label="Resultado do mês" value={money(data.month.result)} sub="Receitas menos despesas realizadas" tone="purple" icon={<BarChart3 />} />
          </div>

          <div className="grid-2 overview-grid">
            <section className="card chart-card overview-cash-card">
              <div className="card-head">
                <div>
                  <h2>Fluxo de caixa</h2>
                  <p>Saldo realizado e projeção baseada em contas a pagar e a receber em aberto</p>
                </div>
                <button className="ghost" type="button" onClick={() => onNavigate('Fluxo de caixa')}>
                  Ver detalhes <ChevronRight size={15} />
                </button>
              </div>
              <CashflowChart points={data.cashflow} />
              <div className="legend">
                <span><i className="dot actual" />Saldo realizado</span>
                <span><i className="dot predicted" />Saldo projetado</span>
              </div>
              <p className="overview-disclaimer">A projeção considera títulos persistidos de Contas a Pagar e Contas a Receber, incluindo títulos vencidos projetados para hoje.</p>
            </section>

            <section className="card overview-due-card">
              <div className="card-head">
                <div>
                  <h2>Próximos vencimentos</h2>
                  <p>Títulos em aberto vencidos ou com vencimento nos próximos 30 dias</p>
                </div>
                <button className="ghost" type="button" onClick={() => onNavigate('Fluxo de caixa')}>
                  Ver fluxo <ChevronRight size={15} />
                </button>
              </div>
              <DueList data={data} />
            </section>
          </div>
        </>
      ) : null}
    </>
  );
}

export function CashflowPage() {
  const { data, error, loading, refresh } = useOverviewData();
  const projectedBalance = data?.cashflow.at(-1)?.balance ?? '0.00';

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">TESOURARIA · DADOS PERSISTIDOS</div>
          <h1>Fluxo de caixa</h1>
          <p>Saldo e projeção calculados a partir dos movimentos e títulos registrados.</p>
        </div>
        <button className="secondary" type="button" onClick={() => void refresh()}>
          <RefreshCw size={16} /> Atualizar projeção
        </button>
      </div>
      {error && (
        <div className="overview-error" role="alert">
          <AlertCircle size={17} /><span>{error}</span>
          <button className="secondary" type="button" onClick={() => void refresh()}><RefreshCw size={15} /> Tentar novamente</button>
        </div>
      )}
      {loading && !data ? (
        <div className="overview-loading"><LoaderCircle className="auth-spinner" size={23} /> Carregando fluxo de caixa...</div>
      ) : data ? (
        <>
          <div className="cash-hero overview-cash-hero">
            <div>
              <span>Saldo projetado em 30 dias</span>
              <strong>{money(projectedBalance)}</strong>
              <small>Projeção de entradas e saídas conhecidas em títulos a receber e a pagar.</small>
            </div>
            <div className="cash-hero-stats">
              <div><span>Saldo realizado</span><b>{money(data.accounts.balance)}</b></div>
              <div><span>Despesas realizadas no mês</span><b>{money(data.month.realizedOutflow)}</b></div>
              <div><span>Contas a pagar com vencimento no mês</span><b>{money(data.month.payablesDue)}</b></div>
              <div><span>Contas a receber com vencimento no mês</span><b>{money(data.month.receivablesDue)}</b></div>
            </div>
          </div>
          <section className="card chart-card large overview-flow-card">
            <div className="card-head">
              <div><h2>Saldo diário</h2><p>Últimos 14 dias realizados e próximos 30 dias projetados</p></div>
            </div>
            <CashflowChart points={data.cashflow} large />
            <div className="legend">
              <span><i className="dot actual" />Saldo realizado</span>
              <span><i className="dot predicted" />Saldo projetado</span>
            </div>
            <p className="overview-disclaimer">A projeção soma recebimentos e deduz pagamentos em títulos vencidos e a vencer. Transferências e outros módulos ainda não integrados não estão incluídos.</p>
          </section>
          <section className="card overview-flow-due">
            <div className="card-head">
            <div><h2>Vencimentos considerados</h2><p>Contas a pagar e a receber que afetam a projeção</p></div>
            </div>
            <DueList data={data} />
          </section>
        </>
      ) : null}
    </>
  );
}

function useOverviewData() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await fetchOverview());
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  return { data, error, loading, refresh };
}

function monthLabel(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    new Date(`${value}T12:00:00`),
  ).toLocaleUpperCase('pt-BR');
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
  icon: React.ReactNode;
}) {
  return (
    <div className="metric">
      <div className={`metric-icon ${tone}`}>{icon}</div>
      <div className="metric-copy"><span>{label}</span><strong>{value}</strong><small>{sub}</small></div>
    </div>
  );
}

function CashflowChart({
  points,
  large = false,
}: {
  points: OverviewData['cashflow'];
  large?: boolean;
}) {
  const chart = useMemo(() => {
    if (points.length < 2) return null;
    const values = points.map((point) => new Decimal(point.balance));
    let minimum = values[0];
    let maximum = values[0];
    for (const value of values.slice(1)) {
      if (value.lt(minimum)) minimum = value;
      if (value.gt(maximum)) maximum = value;
    }
    const spread = maximum.minus(minimum);
    const padding = spread.isZero() ? new Decimal(1) : spread.mul('0.12');
    minimum = minimum.minus(padding);
    maximum = maximum.plus(padding);
    const range = maximum.minus(minimum);
    const coordinates = values.map((value, index) => {
      const x = (index / (values.length - 1)) * 1000;
      const y = 12 + maximum.minus(value).div(range).toNumber() * 176;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const firstProjectedIndex = points.findIndex((point) => point.kind === 'PROJECTED');
    const todayIndex = points.findIndex((point) => point.kind === 'REALIZED' && point.date === points[firstProjectedIndex]?.date);
    return {
      actualPolyline: coordinates.slice(0, todayIndex + 1).join(' '),
      projectedPolyline: coordinates.slice(todayIndex).join(' '),
      todayX: (todayIndex / (points.length - 1)) * 1000,
      firstDate: points[0].date,
      todayDate: points.find((point) => point.kind === 'REALIZED' && point.date === points[todayIndex]?.date)?.date
        ?? points[todayIndex]?.date,
      lastDate: points.at(-1)?.date ?? '',
    };
  }, [points]);

  if (!chart) return <div className="overview-chart-empty">Ainda não há movimentos suficientes para desenhar o fluxo.</div>;

  return (
    <div className={`overview-chart ${large ? 'large' : ''}`}>
      <svg viewBox="0 0 1000 210" role="img" aria-label="Gráfico de saldo realizado e projetado">
        {[20, 64, 108, 152, 196].map((y) => <line key={y} x1="0" x2="1000" y1={y} y2={y} className="overview-chart-grid" />)}
        <line x1={chart.todayX} x2={chart.todayX} y1="8" y2="196" className="overview-chart-today" />
        <polyline points={chart.actualPolyline} className="overview-chart-line actual" />
        <polyline points={chart.projectedPolyline} className="overview-chart-line projected" />
      </svg>
      <div className="overview-chart-labels">
        <span>{dateLabel(chart.firstDate)}</span>
        <span>Hoje · {dateLabel(chart.todayDate)}</span>
        <span>{dateLabel(chart.lastDate)}</span>
      </div>
    </div>
  );
}

function DueList({ data }: { data: OverviewData }) {
  if (data.nextDue.length === 0) {
    return <div className="overview-empty-due">Nenhum título em aberto vence nos próximos 30 dias.</div>;
  }
  return (
    <div className="deadline-list">
      {data.nextDue.map((title) => (
        <div className="deadline" key={title.id}>
          <div className={`mini-icon ${title.direction === 'PAYABLE' ? 'orange' : 'green'}`}>
            {title.direction === 'PAYABLE' ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
          </div>
          <div className="deadline-main">
            <b>{title.counterparty} · {title.documentNumber}</b>
            <span>{title.description}</span>
          </div>
          <div className="deadline-value">
            <b>{money(title.outstandingBalance)}</b>
            <span className={title.overdue ? 'danger' : ''}>
              {title.overdue ? `Vencido · ${dateLabel(title.dueAt)}` : `Vence ${dateLabel(title.dueAt)}`}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
