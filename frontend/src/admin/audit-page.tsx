import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';

import { EmptyState, ErrorBanner, Loading, PageHead } from '@/components/page';
import { downloadCsv, errorMessage, formatDateTime } from '@/lib/format';
import { adminApi, type AuditPage as AuditData } from './admin-api';

export function AuditPage() {
  const [filters, setFilters] = useState({ from: '', to: '', actorId: '', action: '', entity: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditData | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await adminApi.audit({ ...filters, page, pageSize: 50 }));
    } catch (reason) {
      setError(errorMessage(reason, 'Não foi possível carregar a auditoria.'));
    }
  }, [filters, page]);

  useEffect(() => { void load(); }, [load]);

  const update = (key: keyof typeof filters, value: string) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const exportPage = () => {
    if (!data) return;
    downloadCsv(`auditoria-pagina-${data.page}.csv`, [
      ['Data/hora', 'Usuário', 'E-mail', 'Ação', 'Entidade', 'ID', 'Detalhes'],
      ...data.items.map((item) => [formatDateTime(item.createdAt), item.actor?.name ?? 'Sistema', item.actor?.email ?? '', item.action, item.entity, item.entityId ?? '', item.metadata ? JSON.stringify(item.metadata) : '']),
    ]);
  };

  return (
    <>
      <PageHead
        eyebrow="ADMINISTRAÇÃO"
        title="Trilha de auditoria"
        description="Eventos imutáveis de autenticação, operações financeiras e administração da empresa atual."
        actions={<button className="secondary" onClick={exportPage} disabled={!data?.items.length}><Download size={16} />Exportar página</button>}
      />
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <div className="cash-toolbar">
        <label>De<input type="date" value={filters.from} onChange={(event) => update('from', event.target.value)} /></label>
        <label>Até<input type="date" value={filters.to} onChange={(event) => update('to', event.target.value)} /></label>
        <label>Usuário<select value={filters.actorId} onChange={(event) => update('actorId', event.target.value)}><option value="">Todos</option>{data?.facets.actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}</select></label>
        <label>Ação<select value={filters.action} onChange={(event) => update('action', event.target.value)}><option value="">Todas</option>{data?.facets.actions.map((action) => <option key={action} value={action}>{action}</option>)}</select></label>
        <label>Entidade<select value={filters.entity} onChange={(event) => update('entity', event.target.value)}><option value="">Todas</option>{data?.facets.entities.map((entity) => <option key={entity} value={entity}>{entity}</option>)}</select></label>
      </div>
      {!data ? <Loading /> : (
        <section className="card table-card">
          <div className="table-scroll">
            <table>
              <thead><tr><th /><th>DATA/HORA</th><th>USUÁRIO</th><th>AÇÃO</th><th>ENTIDADE</th></tr></thead>
              <tbody>
                {data.items.map((item) => (
                  <Fragment key={item.id}>
                    <tr>
                      <td><button className="ghost" aria-expanded={expanded === item.id} aria-label="Detalhes" onClick={() => setExpanded(expanded === item.id ? null : item.id)}>{expanded === item.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button></td>
                      <td>{formatDateTime(item.createdAt)}</td>
                      <td>{item.actor?.name ?? 'Sistema'}<small>{item.actor?.email}</small></td>
                      <td><code>{item.action}</code></td>
                      <td>{item.entity}<small>{item.entityId}</small></td>
                    </tr>
                    {expanded === item.id && (
                      <tr className="audit-detail"><td /><td colSpan={4}><pre>{item.metadata ? JSON.stringify(item.metadata, null, 2) : 'Sem detalhes adicionais.'}</pre></td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
            {data.items.length === 0 && <EmptyState>Nenhum evento para os filtros escolhidos.</EmptyState>}
          </div>
          <div className="table-foot">
            <div>{data.total} eventos · página {data.page} de {data.totalPages}</div>
            <div className="row-actions">
              <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <button className="secondary" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Próxima</button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
