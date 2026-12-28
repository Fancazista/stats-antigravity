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
  parseEnumOption,
  projectSourceLabel,
  totalTokens,
} from '../format';
import { SortIcon } from '../components/Icons';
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

const SORT_OPTIONS: Array<{ field: ProjectSortField; label: string }> = [
  { field: 'tokens', label: 'Tokens' },
  { field: 'cost', label: 'API cost' },
  { field: 'sessions', label: 'Sessions' },
  { field: 'turns', label: 'Turns' },
  { field: 'cacheHitRate', label: 'Cache rate' },
  { field: 'errors', label: 'Errors' },
  { field: 'lastEventAt', label: 'Last active' },
  { field: 'name', label: 'Name' },
];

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
      <div className="table-toolbar">
        <span className="card-subtitle num">
          {formatCount(data.totalProjects)} {data.totalProjects === 1 ? 'project' : 'projects'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            className="filter-select"
            aria-label="Sort projects"
            value={sort}
            onChange={(e) => {
              const next = parseEnumOption(PROJECT_SORT_FIELDS, e.target.value);
              if (next) {
                setSort(next);
                setSortDir(next === 'name' ? 'asc' : 'desc');
              }
            }}
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.field} value={opt.field}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Sort direction ${sortDir === 'desc' ? 'descending' : 'ascending'}`}
            onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
          >
            <SortIcon dir={sortDir} />
          </button>
        </div>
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
