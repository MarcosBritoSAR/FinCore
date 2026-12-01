import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Printer, RefreshCw } from 'lucide-react';

import { ErrorBanner, Loading, PageHead, StatCard } from '@/components/page';
import { csvNumber, downloadCsv, errorMessage, formatDate, money, monthRange, toneOf } from '@/lib/format';
import { reportsApi, type Aging, type DreReport, type DreSection, type Indicators, type MonthlyPoint } from './reports-api';

type Preset = 'month' | 'previous' | 'quarter' | 'year' | 'custom';

function presetRange(preset: Preset): { from: string; to: string } {
  const now = new Date();
  if (preset === 'previous') return monthRange(-1);
  if (preset === 'quarter') return { from: monthRange(-2).from, to: monthRange().to };
  if (preset === 'year') return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
  return monthRange();
}

function variationText(value: string | null): string {
  if (value === null) return '—';
  const number = Number(value);
  return `${number > 0 ? '+' : ''}${value.replace('.', ',')}%`;
}

export function ReportsPage() {
  const [preset, setPreset] = useState<Preset>('month');
  const [range, setRange] = useState(presetRange('month'));
  const [basis, setBasis] = useState<'COMPETENCE' | 'CASH'>('COMPETENCE');
  const [storeId, setStoreId] = useState('');
  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  const [dre, setDre] = useState<DreReport | null>(null);
  const [indicators, setIndicators] = useState<Indicators | null>(null);
  const [monthly, setMonthly] = useState<MonthlyPoint[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    reportsApi.stores().then((data) => setStores(data.stores.filter((store) => store.active))).catch(() => undefined);
    Promise.all([reportsApi.indicators(), reportsApi.monthly(12)])
      .then(([indicatorData, monthlyData]) => {
        setIndicators(indicatorData);
        setMonthly(monthlyData);
      })
      .catch((reason) => setError(errorMessage(reason, 'Não foi possível carregar os indicadores.')));
  }, []);

  const loadDre = useCallback(async () => {
    if (!range.from || !range.to || range.from > range.to) return;
    try {
      setDre(await reportsApi.dre(range.from, range.to, basis, storeId || undefined));
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível gerar a DRE.'));
    }
  }, [range, basis, storeId]);

  useEffect(() => { void loadDre(); }, [loadDre]);

  const exportDre = () => {
    if (!dre) return;
    const section = (title: string, data: DreSection) => [
      [title, '', csvNumber(data.total), csvNumber(data.previousTotal), ''],
      ...data.lines.map((line) => [line.groupName, line.name, csvNumber(line.amount), csvNumber(line.previous), line.variation ?? '']),
    ];
    downloadCsv(`dre-${basis.toLowerCase()}-${dre.period.from}-${dre.period.to}.csv`, [
      ['DRE', basis === 'COMPETENCE' ? 'Regime de competência' : 'Regime de caixa', `${formatDate(dre.period.from)} a ${formatDate(dre.period.to)}`, `Comparativo ${formatDate(dre.comparisonPeriod.from)} a ${formatDate(dre.comparisonPeriod.to)}`, ''],
      ['Grupo', 'Categoria', 'Período', 'Período anterior', 'Variação %'],
      ...section('RECEITAS', dre.revenue),
      ...section('DESPESAS', dre.expenses),
      ['RESULTADO', '', csvNumber(dre.result), csvNumber(dre.previousResult), ''],
      ['MARGEM %', '', dre.margin ?? '', dre.previousMargin ?? '', ''],
    ]);
  };

  return (
    <>
      <PageHead
        eyebrow="ANÁLISE GERENCIAL"
        title="Relatórios financeiros"
        description="DRE, indicadores e evolução mensal calculados a partir dos lançamentos persistidos."
        actions={<>
          <button className="secondary" onClick={exportDre} disabled={!dre}><Download size={16} />Exportar CSV/Excel</button>
          <button className="secondary" onClick={() => window.print()}><Printer size={16} />Imprimir / PDF</button>
        </>}
      />
      <ErrorBanner message={error} onDismiss={() => setError('')} />

      {indicators ? (
        <div className="stat-row">
          <StatCard label="Saldo em contas" value={money(indicators.currentBalance)} tone={toneOf(indicators.currentBalance)} />
          <StatCard label="Margem operacional (mês)" value={indicators.operatingMargin ? `${indicators.operatingMargin.replace('.', ',')}%` : '—'} hint={`Resultado ${money(indicators.monthResult)}`} />
          <StatCard label="Inadimplência" value={indicators.delinquencyRate ? `${indicators.delinquencyRate.replace('.', ',')}%` : '—'} hint={`${money(indicators.receivableAging.overdueTotal)} vencidos a receber`} />
          <StatCard label="Cobertura de caixa" value={indicators.cashCoverageMonths ? `${indicators.cashCoverageMonths.replace('.', ',')} meses` : '—'} hint={`Saída média ${money(indicators.averageMonthlyOutflow)}/mês`} />
        </div>
      ) : <Loading label="Calculando indicadores…" />}

      <div className="cash-toolbar no-print">
        <div className="segmented" role="tablist" aria-label="Período">
          {([['month', 'Mês atual'], ['previous', 'Mês anterior'], ['quarter', 'Trimestre'], ['year', 'Ano'], ['custom', 'Personalizado']] as const).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={preset === key} className={preset === key ? 'selected' : ''} onClick={() => { setPreset(key); if (key !== 'custom') setRange(presetRange(key)); }}>{label}</button>
          ))}
        </div>
        {preset === 'custom' && <>
          <label>De<input type="date" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} /></label>
          <label>Até<input type="date" value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} /></label>
        </>}
        <div className="segmented" role="tablist" aria-label="Regime">
          <button role="tab" aria-selected={basis === 'COMPETENCE'} className={basis === 'COMPETENCE' ? 'selected' : ''} onClick={() => setBasis('COMPETENCE')}>Competência</button>
          <button role="tab" aria-selected={basis === 'CASH'} className={basis === 'CASH' ? 'selected' : ''} onClick={() => setBasis('CASH')}>Caixa</button>
        </div>
        <label>Loja
          <select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
            <option value="">Todas</option>
            {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
        <button className="secondary" onClick={() => void loadDre()}><RefreshCw size={15} />Atualizar</button>
      </div>

      <div className="report-grid">
        <section className="card report-main">
          {dre ? <DreTable dre={dre} /> : <Loading label="Gerando DRE…" />}
        </section>
        <div className="report-side">
          {indicators && <AgingCard title="Contas a receber por vencimento" aging={indicators.receivableAging} />}
          {indicators && <AgingCard title="Contas a pagar por vencimento" aging={indicators.payableAging} />}
        </div>
      </div>

      <section className="card section-gap">
        <div className="card-head"><div><h2>Entradas e saídas realizadas</h2><p>Últimos 12 meses · recebimentos e pagamentos de títulos (líquidos de estornos)</p></div></div>
        <MonthlyChart data={monthly} />
      </section>
    </>
  );
}

function DreTable({ dre }: { dre: DreReport }) {
  return (
    <>
      <div className="card-head">
        <div>
          <h2>DRE {dre.basis === 'COMPETENCE' ? 'gerencial' : 'de caixa'}</h2>
          <p>{formatDate(dre.period.from)} a {formatDate(dre.period.to)} · comparado a {formatDate(dre.comparisonPeriod.from)} a {formatDate(dre.comparisonPeriod.to)}</p>
        </div>
        <span className="pill paid">{dre.basis === 'COMPETENCE' ? 'Competência' : 'Caixa'}</span>
      </div>
      <div className="table-scroll">
        <table className="dre-table">
          <thead><tr><th>CONTA</th><th className="num">PERÍODO</th><th className="num">ANTERIOR</th><th className="num">VAR.</th></tr></thead>
          <tbody>
            <DreSectionRows title="Receitas" section={dre.revenue} />
            <DreSectionRows title="(−) Despesas" section={dre.expenses} negative />
            <tr className="dre-total">
              <td>Resultado do período</td>
              <td className={`num ${toneOf(dre.result)}`}>{money(dre.result)}</td>
              <td className="num">{money(dre.previousResult)}</td>
              <td className="num">{dre.margin ? `margem ${dre.margin.replace('.', ',')}%` : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="report-notes">{dre.notes.map((note) => <li key={note}>{note}</li>)}</ul>
    </>
  );
}

function DreSectionRows({ title, section, negative }: { title: string; section: DreSection; negative?: boolean }) {
  const groups = useMemo(() => {
    const map = new Map<string, typeof section.lines>();
    for (const line of section.lines) map.set(line.groupName, [...(map.get(line.groupName) ?? []), line]);
    return [...map.entries()];
  }, [section]);
  return (
    <>
      <tr className="dre-section"><td>{title}</td><td className="num">{money(section.total)}</td><td className="num">{money(section.previousTotal)}</td><td /></tr>
      {groups.map(([group, lines]) => (
        <Fragment key={group}>
          {(lines.length > 1 || lines[0]?.name !== group) && <tr className="dre-group"><td colSpan={4}>{group}</td></tr>}
          {lines.map((line) => (
            <tr key={line.categoryId} className="dre-line">
              <td>{line.name}</td>
              <td className={`num${negative ? ' negative' : ''}`}>{money(line.amount)}</td>
              <td className="num">{money(line.previous)}</td>
              <td className="num">{variationText(line.variation)}</td>
            </tr>
          ))}
        </Fragment>
      ))}
      {section.lines.length === 0 && <tr className="dre-line"><td colSpan={4} className="muted">Sem lançamentos no período.</td></tr>}
    </>
  );
}

function AgingCard({ title, aging }: { title: string; aging: Aging }) {
  const rows: Array<[string, string]> = [
    ['A vencer', aging.notDue],
    ['Vencidos 1–30 dias', aging.d1to30],
    ['Vencidos 31–60 dias', aging.d31to60],
    ['Vencidos 61–90 dias', aging.d61to90],
    ['Vencidos há mais de 90 dias', aging.over90],
  ];
  const total = Number(aging.total) || 1;
  return (
    <section className="card">
      <div className="card-head"><div><h2>{title}</h2><p>Saldo em aberto {money(aging.total)}</p></div></div>
      {rows.map(([label, value]) => (
        <div className="aging-row" key={label}>
          <span>{label}</span>
          <div className="aging-bar" aria-hidden="true"><i style={{ width: `${(Number(value) / total) * 100}%` }} className={label === 'A vencer' ? '' : 'overdue'} /></div>
          <b>{money(value)}</b>
        </div>
      ))}
    </section>
  );
}

const SERIES = [
  { key: 'inflow' as const, label: 'Entradas', color: '#2a78d6' },
  { key: 'outflow' as const, label: 'Saídas', color: '#e07b39' },
];

function MonthlyChart({ data }: { data: MonthlyPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  if (!data.length) return <Loading label="Carregando série mensal…" />;

  const width = 760;
  const height = 240;
  const pad = { top: 16, right: 12, bottom: 28, left: 64 };
  const max = Math.max(1, ...data.flatMap((point) => [Number(point.inflow), Number(point.outflow)]));
  const step = (width - pad.left - pad.right) / data.length;
  const barWidth = Math.min(14, (step - 10) / 2);
  const y = (value: number) => pad.top + (height - pad.top - pad.bottom) * (1 - value / max);
  const ticks = [0, 0.5, 1].map((fraction) => max * fraction);
  const monthLabel = (month: string) => new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(new Date(`${month}-15T12:00:00`)).replace('.', '');
  const hovered = hover !== null ? data[hover] : null;

  return (
    <div className="chart-wrap">
      <div className="legend" aria-hidden="true">
        {SERIES.map((series) => <span key={series.key}><i className="dot" style={{ background: series.color }} />{series.label}</span>)}
        <button className="ghost" onClick={() => setShowTable(!showTable)}>{showTable ? 'Ver gráfico' : 'Ver tabela'}</button>
      </div>
      {showTable ? (
        <table>
          <thead><tr><th>MÊS</th><th className="num">ENTRADAS</th><th className="num">SAÍDAS</th><th className="num">AJUSTES</th><th className="num">LÍQUIDO</th></tr></thead>
          <tbody>{data.map((point) => <tr key={point.month}><td>{point.month}</td><td className="num">{money(point.inflow)}</td><td className="num">{money(point.outflow)}</td><td className="num">{money(point.adjustments)}</td><td className={`num ${toneOf(point.net)}`}>{money(point.net)}</td></tr>)}</tbody>
        </table>
      ) : (
        <div className="chart-area">
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Entradas e saídas realizadas por mês" onMouseLeave={() => setHover(null)}>
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="#e8edf3" />
                <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="10" fill="#7d8a9d">{new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(tick)}</text>
              </g>
            ))}
            {data.map((point, index) => {
              const x = pad.left + step * index + step / 2;
              return (
                <g key={point.month}>
                  {hover === index && <rect x={x - step / 2} y={pad.top} width={step} height={height - pad.top - pad.bottom} fill="#f3f6fa" />}
                  {SERIES.map((series, seriesIndex) => {
                    const value = Number(point[series.key]);
                    const barX = x - barWidth - 1 + seriesIndex * (barWidth + 2);
                    const top = y(value);
                    const barHeight = Math.max(0, height - pad.bottom - top);
                    const radius = Math.min(4, barHeight / 2, barWidth / 2);
                    return barHeight > 0 ? (
                      <path
                        key={series.key}
                        d={`M${barX},${height - pad.bottom} V${top + radius} Q${barX},${top} ${barX + radius},${top} H${barX + barWidth - radius} Q${barX + barWidth},${top} ${barX + barWidth},${top + radius} V${height - pad.bottom} Z`}
                        fill={series.color}
                      />
                    ) : null;
                  })}
                  <text x={x} y={height - 9} textAnchor="middle" fontSize="10" fill="#7d8a9d">{monthLabel(point.month)}</text>
                  <rect x={x - step / 2} y={0} width={step} height={height} fill="transparent" onMouseEnter={() => setHover(index)} />
                </g>
              );
            })}
            <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} stroke="#cfd8e3" />
          </svg>
          {hovered && hover !== null && (
            <div className="chart-tooltip" style={{ left: `${((pad.left + step * hover + step / 2) / width) * 100}%` }}>
              <b>{hovered.month}</b>
              {SERIES.map((series) => <span key={series.key}><i className="dot" style={{ background: series.color }} />{series.label}<strong>{money(hovered[series.key])}</strong></span>)}
              <span>Líquido<strong>{money(hovered.net)}</strong></span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
