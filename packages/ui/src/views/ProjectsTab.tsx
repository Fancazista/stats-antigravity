import { useMemo, useState } from 'react';
import type {
  ProjectSummaryRow,
  ProjectsResult,
} from '@stats-antigravity/core/types';
import {
  formatCount,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  formatUsdMicros,
  projectSourceLabel,
  totalTokens,
} from '../format';
import { SortHeader } from '../components/SortHeader';

const PROJECT_SORT_FIELDS = [
  'tokens',
  'cost',
  'sessions',
  'turns',
  'cacheHitRate',
  'errors',
  'name',
  'lastEventAt',
] as const;

type ProjectSortField = (typeof PROJECT_SORT_FIELDS)[number];

function sortValue(p: ProjectSummaryRow, field: ProjectSortField): number | string {
  switch (field) {
    case 'tokens':
      return totalTokens(p.tokens);
    case 'cost':
      return p.costMicros;
    case 'sessions':
      return p.sessions;
    case 'turns':
      return p.turns;
    case 'cacheHitRate':
      return p.cacheHitRate;
    case 'errors':
      return p.errorCount + p.nonZeroExitCount;
    case 'name':
      return p.name.toLowerCase();
    case 'lastEventAt':
      return p.lastEventAt ?? '';
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

interface ProjectsTabProps {
  data: ProjectsResult | null;
  loading: boolean;
  onSelectProject: (projectId: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

export function ProjectsTab({
  data,
  loading,
  onSelectProject,
  hasActiveFilters,
  onClearFilters,
}: ProjectsTabProps) {
  const [sort, setSort] = useState<ProjectSortField>('tokens');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (field: ProjectSortField) => {
    if (sort === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSort(field);
      setSortDir(field === 'name' ? 'asc' : 'desc');
    }
  };

  const sortedProjects = useMemo(() => {
    if (!data) return [];
    const list = [...data.projects];
    list.sort((a, b) => {
      const av = sortValue(a, sort);
      const bv = sortValue(b, sort);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [data, sort, sortDir]);

  const totals = useMemo(() => {
    let totalTok = 0;
    let totalCostMicros = 0;
    let totalErrors = 0;
    let totalExits = 0;
    if (data) {
      for (const p of data.projects) {
        totalTok += totalTokens(p.tokens);
        totalCostMicros += p.costMicros;
        totalErrors += p.errorCount;
        totalExits += p.nonZeroExitCount;
      }
    }
    return { totalTok, totalCostMicros, totalErrors, totalExits };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 42 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (!data || data.projects.length === 0) {
    return (
      <div className="empty-state">
        <h3 className="empty-title">No projects found</h3>
        <p className="empty-desc">
          {hasActiveFilters ? 'No projects match these filters.' : 'No projects indexed yet.'}
        </p>
        {hasActiveFilters && (
          <button type="button" className="btn btn-primary" onClick={onClearFilters}>
            Clear filters
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="section-stack">
      <div className="metric-strip">
        <div className="meta-item">
          <div className="meta-label">Projects</div>
          <div className="meta-value num">{formatCount(data.totalProjects)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Total tokens</div>
          <div className="meta-value num">{formatTokens(totals.totalTok)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">API cost</div>
          <div className="meta-value num">{formatUsdMicros(totals.totalCostMicros)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Errors and exits</div>
          <div className="meta-value num">
            <span className={totals.totalErrors > 0 ? 'err-text' : undefined}>
              {formatCount(totals.totalErrors)} errors
            </span>
            {', '}
            <span className={totals.totalExits > 0 ? 'warn-text' : undefined}>
              {formatCount(totals.totalExits)} exits
            </span>
          </div>
        </div>
      </div>

      <div className="table-toolbar">
        <span className="card-subtitle num">
          {formatCount(data.totalProjects)} {data.totalProjects === 1 ? 'project' : 'projects'}
        </span>
      </div>

      <div className="table-scroll" style={{ opacity: loading ? 0.65 : 1 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>
                <SortHeader
                  label="Project"
                  active={sort === 'name'}
                  dir={sortDir}
                  onClick={() => toggleSort('name')}
                />
              </th>
              <th>Source</th>
              <th className="align-right">
                <SortHeader
                  label="Sessions"
                  active={sort === 'sessions'}
                  dir={sortDir}
                  onClick={() => toggleSort('sessions')}
                />
              </th>
              <th className="align-right">
                <SortHeader
                  label="Turns"
                  active={sort === 'turns'}
                  dir={sortDir}
                  onClick={() => toggleSort('turns')}
                />
              </th>
              <th className="align-right">
                <SortHeader
                  label="Tokens"
                  active={sort === 'tokens'}
                  dir={sortDir}
                  onClick={() => toggleSort('tokens')}
                />
              </th>
              <th className="align-right">
                <SortHeader
                  label="Cache"
                  active={sort === 'cacheHitRate'}
                  dir={sortDir}
                  onClick={() => toggleSort('cacheHitRate')}
                />
              </th>
              <th className="align-right">
                <SortHeader
                  label="Errors"
                  active={sort === 'errors'}
                  dir={sortDir}
                  onClick={() => toggleSort('errors')}
                />
              </th>
              <th className="align-right">
                <SortHeader
                  label="API cost"
                  active={sort === 'cost'}
                  dir={sortDir}
                  onClick={() => toggleSort('cost')}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedProjects.map((p) => {
              const total = totalTokens(p.tokens);
              const unpriced = totalTokens(p.unpricedTokens);
              return (
                <tr
                  key={p.id}
                  className="row-clickable"
                  tabIndex={0}
                  onClick={() => onSelectProject(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectProject(p.id);
                    }
                  }}
                >
                  <td className="session-title-cell">
                    <div className="session-title-line">
                      <span className="session-title-text" title={p.id}>
                        {p.name}
                      </span>
                    </div>
                    <div className="session-preview">
                      {p.environments.length > 0
                        ? `${formatCount(p.environments.length)} ${p.environments.length === 1 ? 'environment' : 'environments'}`
                        : ''}
                      {p.environments.length > 0 && p.lastEventAt ? ', ' : ''}
                      {p.lastEventAt ? `active ${formatRelativeTime(p.lastEventAt)}` : ''}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-neutral">{projectSourceLabel(p.source)}</span>
                  </td>
                  <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                    <div>{formatCount(p.sessions)}</div>
                    <div className="card-subtitle">
                      {formatCount(p.rootSessions)} root, {formatCount(p.subagentSessions)}{' '}
                      {p.subagentSessions === 1 ? 'subagent' : 'subagents'}
                    </div>
                  </td>
                  <td className="align-right num">{formatCount(p.turns)}</td>
                  <td
                    className="align-right num"
                    title={`Input ${formatCount(p.tokens.input)}, cache ${formatCount(p.tokens.cacheRead)}, output ${formatCount(p.tokens.output)}`}
                  >
                    {formatTokens(total)}
                  </td>
                  <td className="align-right num">{formatPercent(p.cacheHitRate)}</td>
                  <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                    {p.errorCount === 0 && p.nonZeroExitCount === 0 ? (
                      <span className="card-subtitle">0</span>
                    ) : (
                      <div className="inline-badges-right">
                        {p.errorCount > 0 && (
                          <span className="badge badge-danger num">
                            {formatCount(p.errorCount)} {p.errorCount === 1 ? 'error' : 'errors'}
                          </span>
                        )}
                        {p.nonZeroExitCount > 0 && (
                          <span className="badge badge-seed num">
                            {formatCount(p.nonZeroExitCount)} {p.nonZeroExitCount === 1 ? 'exit' : 'exits'}
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                    {p.costMicros === 0 && unpriced > 0 ? (
                      <span className="badge badge-unpriced">unpriced</span>
                    ) : (
                      <>
                        <span>{formatUsdMicros(p.costMicros)}</span>
                        {unpriced > 0 && (
                          <span
                            className="badge badge-seed"
                            style={{ marginLeft: 5 }}
                            title={`${formatTokens(unpriced)} tokens unpriced`}
                          >
                            +
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
