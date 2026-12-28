import { SESSION_SORT_FIELDS } from '@stats-antigravity/core/shared';
import type {
  ConversationId,
  SessionRecord,
  SessionSortField,
  SessionsResult,
} from '@stats-antigravity/core/types';
import {
  formatCount,
  formatDateTime,
  formatRelativeTime,
  formatShortDate,
  formatTokens,
  formatUsdMicros,
  isUnreadSession,
  parseEnumOption,
  projectLabel,
  sessionKindLabel,
  surfaceLabel,
  totalTokens,
} from '../format';
import { SortIcon } from '../components/Icons';
import { SortHeader } from '../components/SortHeader';

interface SessionsTabProps {
  data: SessionsResult | null;
  loading: boolean;
  sort: SessionSortField;
  sortDir: 'asc' | 'desc';
  onSortChange: (field: SessionSortField, dir: 'asc' | 'desc') => void;
  onPageChange: (offset: number) => void;
  onSelectSession: (id: ConversationId) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

const SORT_OPTIONS: Array<{ field: SessionSortField; label: string }> = [
  { field: 'lastEventAt', label: 'Last active' },
  { field: 'tokens', label: 'Tokens' },
  { field: 'cost', label: 'API cost' },
  { field: 'turns', label: 'Turns' },
  { field: 'errors', label: 'Errors' },
];

export function SessionsTab({
  data,
  loading,
  sort,
  sortDir,
  onSortChange,
  onPageChange,
  onSelectSession,
  hasActiveFilters,
  onClearFilters,
}: SessionsTabProps) {
  const toggleSort = (field: SessionSortField) => {
    if (sort === field) {
      onSortChange(field, sortDir === 'desc' ? 'asc' : 'desc');
    } else {
      onSortChange(field, 'desc');
    }
  };

  if (loading && !data) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 42 }} />
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    );
  }

  if (!data || data.sessions.length === 0) {
    return (
      <div className="empty-state">
        <h3 className="empty-title">No sessions found</h3>
        <p className="empty-desc">
          {hasActiveFilters ? 'No sessions match these filters.' : 'No sessions indexed yet.'}
        </p>
        {hasActiveFilters && (
          <button type="button" className="btn btn-primary" onClick={onClearFilters}>
            Clear filters
          </button>
        )}
      </div>
    );
  }

  const { sessions, total, offset, limit, searchMode } = data;
  const page = Math.floor(offset / Math.max(1, limit)) + 1;
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
  const startItem = offset + 1;
  const endItem = Math.min(total, offset + sessions.length);

  return (
    <div className="section-stack">
      <div className="table-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="card-subtitle num">
            {formatCount(startItem)} to {formatCount(endItem)} of {formatCount(total)} sessions
          </span>
          {searchMode === 'fts' && (
            <span className="badge badge-info" title="Matched using full-text search">
              FTS
            </span>
          )}
          {searchMode === 'like' && (
            <span className="badge badge-neutral" title="Matched session titles and previews">
              Title
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            className="filter-select"
            aria-label="Sort sessions"
            value={sort}
            onChange={(e) => {
              const next = parseEnumOption(SESSION_SORT_FIELDS, e.target.value);
              if (next) onSortChange(next, sortDir);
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
            onClick={() => onSortChange(sort, sortDir === 'desc' ? 'asc' : 'desc')}
          >
            <SortIcon dir={sortDir} />
          </button>
        </div>
      </div>

      <div className="table-scroll" style={{ opacity: loading ? 0.65 : 1 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Project</th>
              <th>
                <SortHeader
                  label="Date"
                  active={sort === 'lastEventAt'}
                  dir={sortDir}
                  onClick={() => toggleSort('lastEventAt')}
                />
              </th>
              <th>Source</th>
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
                  label="Cost"
                  active={sort === 'cost'}
                  dir={sortDir}
                  onClick={() => toggleSort('cost')}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} onSelect={() => onSelectSession(s.id)} />
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="pagination">
          <button
            type="button"
            className="btn btn-sm"
            disabled={offset <= 0 || loading}
            onClick={() => onPageChange(Math.max(0, offset - limit))}
          >
            Previous
          </button>
          <span className="num">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={offset + limit >= total || loading}
            onClick={() => onPageChange(offset + limit)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

function SessionRow({ session, onSelect }: { session: SessionRecord; onSelect: () => void }) {
  const total = totalTokens(session.tokens);
  const unpriced = totalTokens(session.unpricedTokens);
  const displayTitle = session.title.trim() || session.preview.trim() || 'Untitled session';
  const showPreview = session.preview.trim() && session.preview.trim() !== displayTitle;
  const unread = isUnreadSession(session);
  const projName =
    session.projectName || (session.projectId ? projectLabel(session.projectId) : 'None');

  return (
    <tr
      className="row-clickable"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <td className="session-title-cell">
        <div className="session-title-line">
          {unread && (
            <span className="unread-dot" title="Unread activity" aria-label="Unread" />
          )}
          <span className="session-title-text" title={displayTitle}>
            {displayTitle}
          </span>
          {session.sessionKind !== 'root' && (
            <span
              className="badge badge-info"
              title={session.role ?? session.agentName ?? sessionKindLabel(session.sessionKind)}
            >
              {session.sessionKind === 'subagent'
                ? session.agentName || 'Subagent'
                : sessionKindLabel(session.sessionKind)}
            </span>
          )}
          {session.errorCount > 0 && (
            <span className="badge badge-danger num">
              {formatCount(session.errorCount)} {session.errorCount === 1 ? 'error' : 'errors'}
            </span>
          )}
          {session.nonZeroExitCount > 0 && (
            <span className="badge badge-seed num">
              {formatCount(session.nonZeroExitCount)}{' '}
              {session.nonZeroExitCount === 1 ? 'exit' : 'exits'}
            </span>
          )}
        </div>
        {showPreview && (
          <div className="session-preview" title={session.preview}>
            {session.preview}
          </div>
        )}
      </td>
      <td className="project-cell" title={session.projectId ?? undefined}>
        <div className="session-title-text">{projName}</div>
        {session.environmentName && (
          <div className="card-subtitle">{session.environmentName}</div>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap' }} title={formatDateTime(session.lastEventAt)}>
        <div>{formatShortDate(session.lastEventAt)}</div>
        <div className="card-subtitle">{formatRelativeTime(session.lastEventAt)}</div>
      </td>
      <td>
        <span className="badge badge-neutral">{surfaceLabel(session.surface)}</span>
      </td>
      <td className="align-right num">{formatCount(session.plannerTurns)}</td>
      <td className="align-right num">{formatTokens(total)}</td>
      <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
        {session.costMicros === 0 && unpriced > 0 ? (
          <span className="badge badge-unpriced">unpriced</span>
        ) : (
          <>
            <span>{formatUsdMicros(session.costMicros)}</span>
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
}

