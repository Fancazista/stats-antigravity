import type { Database } from 'bun:sqlite';
import { searchConversationsFts } from '../sources/summaries.ts';
import type { SchemaBoundary, StatsFilter } from '../types.ts';

export const MAX_TOOLS = 25;
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 500;
export const SQL_IN_CHUNK_SIZE = 500;
const MAX_FTS_MATCHES = 10_000;

export const SCHEMA_BOUNDARIES: SchemaBoundary[] = [
  { date: '2026-11-18', label: 'Model IDs recorded' },
  { date: '2026-12-15', label: 'Structured exit codes recorded' },
];

export function queryByIdsChunked<T>(
  db: Database,
  ids: readonly string[],
  buildSql: (placeholders: string) => string,
  extraParams: readonly (string | number)[] = [],
  chunkSize = SQL_IN_CHUNK_SIZE,
): T[] {
  if (ids.length === 0) return [];
  const results: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const stmt = db.prepare(buildSql(placeholders));
    try {
      results.push(...(stmt.all(...extraParams, ...chunk) as T[]));
    } finally {
      stmt.finalize();
    }
  }
  return results;
}

export interface ResolvedSearchFilter {
  mode: 'none' | 'fts' | 'like';
  matchedIds: string[] | null;
  likePattern: string | null;
}

export interface BuiltFilter {
  sql: string;
  params: (string | number)[];
  matchedIds: string[] | null;
  searchMode: 'none' | 'fts' | 'like';
  empty: boolean;
}

export function escapeLike(raw: string): string {
  return raw.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

/**
 * Shift UTC ISO timestamp using JS Date.prototype.getTimezoneOffset() semantics
 * (minutes behind UTC, e.g. UTC+1 = -60 => local = utc - offset).
 */
export function toShiftedDate(iso: string, tzOffsetMinutes?: number): Date | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const offset =
    typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
      ? tzOffsetMinutes
      : 0;
  return new Date(ms - offset * 60_000);
}

export function localDayFromIso(iso: string, tzOffsetMinutes?: number): string {
  const offset =
    typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
      ? tzOffsetMinutes
      : 0;
  if (offset === 0 && (iso.endsWith('Z') || iso.endsWith('z')) && iso.length >= 10) {
    return iso.slice(0, 10);
  }
  const shifted = toShiftedDate(iso, offset);
  return shifted ? shifted.toISOString().slice(0, 10) : iso.slice(0, 10);
}

export function shiftIsoDay(day: string, deltaDays: number): string {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return day;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

export function isDayInFilter(day: string, filter?: StatsFilter): boolean {
  if (!filter) return true;
  if (filter.from && day < filter.from) return false;
  if (filter.to && day > filter.to) return false;
  return true;
}

export function resolveSearchFilter(
  searchRaw: string | undefined,
  summariesDbFiles: string[],
): ResolvedSearchFilter {
  const search = searchRaw?.trim();
  if (!search) {
    return { mode: 'none', matchedIds: null, likePattern: null };
  }

  let anyFtsTable = false;
  const ftsHits = new Set<string>();
  for (const dbFile of summariesDbFiles) {
    const res = searchConversationsFts(dbFile, search, MAX_FTS_MATCHES);
    if (res !== null) {
      anyFtsTable = true;
      for (const id of res) ftsHits.add(id);
    }
  }

  if (anyFtsTable) {
    return { mode: 'fts', matchedIds: [...ftsHits], likePattern: null };
  }

  return {
    mode: 'like',
    matchedIds: null,
    likePattern: `%${escapeLike(search.toLowerCase())}%`,
  };
}

export function buildFilterWhere(
  filter: StatsFilter | undefined,
  summariesDbFiles: string[],
  opts?: { table?: 'turn_events' | 'sessions' },
): BuiltFilter {
  const modeTable = opts?.table ?? 'turn_events';
  if (!filter) return { sql: '', params: [], matchedIds: null, searchMode: 'none', empty: false };

  const clauses: string[] = [];
  const params: (string | number)[] = [];
  const hasTzShift =
    typeof filter.tzOffsetMinutes === 'number' &&
    Number.isFinite(filter.tzOffsetMinutes) &&
    filter.tzOffsetMinutes !== 0;

  if (modeTable === 'turn_events') {
    if (filter.from) {
      clauses.push('te.day >= ?');
      params.push(hasTzShift ? shiftIsoDay(filter.from, -1) : filter.from);
    }
    if (filter.to) {
      clauses.push('te.day <= ?');
      params.push(hasTzShift ? shiftIsoDay(filter.to, 1) : filter.to);
    }
    if (filter.model && filter.model.length > 0) {
      clauses.push(`te.model IN (${filter.model.map(() => '?').join(',')})`);
      params.push(...filter.model);
    }
  }

  if (filter.surface && filter.surface.length > 0) {
    clauses.push(`s.surface IN (${filter.surface.map(() => '?').join(',')})`);
    params.push(...filter.surface);
  }
  if (filter.projectId && filter.projectId.length > 0) {
    clauses.push(`s.project_id IN (${filter.projectId.map(() => '?').join(',')})`);
    params.push(...filter.projectId);
  }
  if (filter.sessionKind && filter.sessionKind.length > 0) {
    clauses.push(`s.session_kind IN (${filter.sessionKind.map(() => '?').join(',')})`);
    params.push(...filter.sessionKind);
  } else {
    if (filter.includeSubagents === false) {
      clauses.push("s.session_kind != 'subagent'");
    }
    if (filter.includeSideQuestions === false) {
      clauses.push("s.session_kind != 'side_question'");
    }
  }
  if (filter.hasErrors === true) {
    clauses.push('s.error_count > 0');
  } else if (filter.hasErrors === false) {
    clauses.push('s.error_count = 0');
  }
  if (filter.onlyUnread === true) {
    clauses.push('(s.last_user_view_at IS NULL OR s.last_event_at > s.last_user_view_at)');
  }
  if (filter.onlyActive === true) {
    clauses.push('(s.not_fully_idle = 1 OR s.has_waiting_steps = 1)');
  }

  const search = resolveSearchFilter(filter.search, summariesDbFiles);
  let matchedIds: string[] | null = null;
  if (search.mode === 'fts') {
    if (!search.matchedIds || search.matchedIds.length === 0) {
      return { sql: 'WHERE 1 = 0', params: [], matchedIds: null, searchMode: 'fts', empty: true };
    }
    matchedIds = search.matchedIds;
  } else if (search.mode === 'like' && search.likePattern) {
    clauses.push(
      "(LOWER(s.title) LIKE ? ESCAPE '\\' OR LOWER(s.preview) LIKE ? ESCAPE '\\' OR LOWER(s.conversation_id) LIKE ? ESCAPE '\\' OR LOWER(s.project_name) LIKE ? ESCAPE '\\')",
    );
    params.push(
      search.likePattern,
      search.likePattern,
      search.likePattern,
      search.likePattern,
    );
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
    matchedIds,
    searchMode: search.mode,
    empty: false,
  };
}
