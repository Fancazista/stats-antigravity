import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import {
  asNonEmptyString,
  parseWorkspaceUris,
  toBoolean,
  toFiniteInt,
} from '../internal/parse.ts';
import type { SessionSurface } from '../types.ts';

export { parseWorkspaceUris };

export function parseSummarySurface(rawSource: string): SessionSurface {
  if (rawSource === 'CORTEX_TRAJECTORY_SOURCE_CLI') return 'cli';
  if (rawSource === '') return 'app';
  if (rawSource.toUpperCase().includes('IDE')) return 'ide';
  return 'unknown';
}

export interface SummaryRow {
  conversationId: string;
  title: string;
  preview: string;
  stepCount: number;
  source: string;
  projectId: string | null;
  workspaceUris: string[];
  agentName: string | null;
  parentId: string | null;
  spawnerId: string | null;
  nestingDepth: number;
  nonTopLevel: boolean;
  status: string | null;
  notFullyIdle: boolean;
  killed: boolean;
  pinned: boolean;
  hasWaitingSteps: boolean;
  lastModifiedAt: string | null;
  lastUserInputAt: string | null;
  appDataDir: string | null;
}

interface RawSummaryRow {
  conversation_id: string;
  title: string;
  preview: string;
  step_count: number;
  source: string;
  project_id: string;
  workspace_uris: string;
  agent_name: string;
  parent_conversation_id: string;
  spawner_conversation_id: string;
  nesting_depth: number;
  non_top_level: unknown;
  status: string;
  not_fully_idle: unknown;
  killed: unknown;
  pinned: unknown;
  has_waiting_steps: unknown;
  last_modified_time: string;
  last_user_input_time: string;
  app_data_dir: string;
}

function sanitizeFtsQuery(query: string): string | null {
  const tokens = query
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/"/g, '').trim())
    .filter((tok) => tok.length > 0 && /[\p{L}\p{N}]/u.test(tok));
  if (tokens.length === 0) return null;
  return tokens.map((tok) => `"${tok}"*`).join(' ');
}

function shouldReplace(existing: SummaryRow, candidate: SummaryRow): boolean {
  const existingMs = existing.lastModifiedAt ? Date.parse(existing.lastModifiedAt) : NaN;
  const candidateMs = candidate.lastModifiedAt ? Date.parse(candidate.lastModifiedAt) : NaN;
  if (Number.isFinite(candidateMs) && !Number.isFinite(existingMs)) return true;
  if (Number.isFinite(candidateMs) && Number.isFinite(existingMs)) {
    return candidateMs > existingMs;
  }
  return false;
}

function readSingleSummariesDb(dbFile: string, merged: Map<string, SummaryRow>): void {
  if (!dbFile || !existsSync(dbFile)) return;

  let db: Database | null = null;
  let tableInfoStmt: ReturnType<Database['prepare']> | null = null;
  let summariesStmt: ReturnType<Database['prepare']> | null = null;
  let hasParentsStmt: ReturnType<Database['prepare']> | null = null;
  let parentsStmt: ReturnType<Database['prepare']> | null = null;

  try {
    db = new Database(dbFile, { readonly: true });

    tableInfoStmt = db.prepare('PRAGMA table_info(conversation_summaries)');
    const cols = new Set(
      (tableInfoStmt.all() as Array<{ name: string }>).map((col) => col.name),
    );
    if (!cols.has('conversation_id')) return;

    const selectCol = (name: string, fallback: string) =>
      cols.has(name) ? name : `${fallback} AS ${name}`;

    summariesStmt = db.prepare(
      `SELECT ${[
        'conversation_id',
        selectCol('title', "''"),
        selectCol('preview', "''"),
        selectCol('step_count', '0'),
        selectCol('source', "''"),
        selectCol('project_id', "''"),
        selectCol('workspace_uris', "'[]'"),
        selectCol('agent_name', "''"),
        selectCol('parent_conversation_id', "''"),
        selectCol('spawner_conversation_id', "''"),
        selectCol('nesting_depth', '0'),
        selectCol('non_top_level', '0'),
        selectCol('status', "''"),
        selectCol('not_fully_idle', '0'),
        selectCol('killed', '0'),
        selectCol('pinned', '0'),
        selectCol('has_waiting_steps', '0'),
        selectCol('last_modified_time', "''"),
        selectCol('last_user_input_time', "''"),
        selectCol('app_data_dir', "''"),
      ].join(', ')} FROM conversation_summaries`,
    );

    const rows = summariesStmt.all() as RawSummaryRow[];
    for (const row of rows) {
      if (!row.conversation_id) continue;
      const next: SummaryRow = {
        conversationId: row.conversation_id,
        title: row.title || row.conversation_id,
        preview: row.preview || '',
        stepCount: toFiniteInt(row.step_count),
        source: typeof row.source === 'string' ? row.source : '',
        projectId: asNonEmptyString(row.project_id),
        workspaceUris: parseWorkspaceUris(row.workspace_uris),
        agentName: asNonEmptyString(row.agent_name),
        parentId: asNonEmptyString(row.parent_conversation_id),
        spawnerId: asNonEmptyString(row.spawner_conversation_id),
        nestingDepth: toFiniteInt(row.nesting_depth),
        nonTopLevel: toBoolean(row.non_top_level),
        status: asNonEmptyString(row.status),
        notFullyIdle: toBoolean(row.not_fully_idle),
        killed: toBoolean(row.killed),
        pinned: toBoolean(row.pinned),
        hasWaitingSteps: toBoolean(row.has_waiting_steps),
        lastModifiedAt: asNonEmptyString(row.last_modified_time),
        lastUserInputAt: asNonEmptyString(row.last_user_input_time),
        appDataDir: asNonEmptyString(row.app_data_dir),
      };

      const existing = merged.get(next.conversationId);
      if (!existing) {
        merged.set(next.conversationId, next);
      } else if (shouldReplace(existing, next)) {
        merged.set(next.conversationId, {
          ...next,
          parentId: next.parentId ?? existing.parentId,
        });
      } else if (!existing.parentId && next.parentId) {
        existing.parentId = next.parentId;
      }
    }

    hasParentsStmt = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversation_parents'",
    );
    if (hasParentsStmt.get()) {
      parentsStmt = db.prepare('SELECT conversation_id, parent_id FROM conversation_parents');
      const parentRows = parentsStmt.all() as Array<{
        conversation_id: string;
        parent_id: string;
      }>;
      for (const p of parentRows) {
        const parentId = asNonEmptyString(p.parent_id);
        if (!p.conversation_id || !parentId) continue;
        const existing = merged.get(p.conversation_id);
        if (existing) {
          if (!existing.parentId) existing.parentId = parentId;
        } else {
          merged.set(p.conversation_id, {
            conversationId: p.conversation_id,
            title: p.conversation_id,
            preview: '',
            stepCount: 0,
            source: '',
            projectId: null,
            workspaceUris: [],
            agentName: null,
            parentId,
            spawnerId: null,
            nestingDepth: 1,
            nonTopLevel: true,
            status: null,
            notFullyIdle: false,
            killed: false,
            pinned: false,
            hasWaitingSteps: false,
            lastModifiedAt: null,
            lastUserInputAt: null,
            appDataDir: null,
          });
        }
      }
    }
  } catch {
    return;
  } finally {
    parentsStmt?.finalize();
    hasParentsStmt?.finalize();
    summariesStmt?.finalize();
    tableInfoStmt?.finalize();
    db?.close();
  }
}

export function loadSummaries(summariesDbFiles: string[]): Map<string, SummaryRow> {
  const merged = new Map<string, SummaryRow>();
  for (const dbFile of summariesDbFiles) {
    readSingleSummariesDb(dbFile, merged);
  }
  return merged;
}

export function searchConversationsFts(
  summariesDbFile: string,
  query: string,
  limit = 50,
): string[] | null {
  if (!summariesDbFile || !existsSync(summariesDbFile)) return null;

  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) return [];

  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 50;

  let db: Database | null = null;
  let hasTableStmt: ReturnType<Database['prepare']> | null = null;
  let searchStmt: ReturnType<Database['prepare']> | null = null;

  try {
    db = new Database(summariesDbFile, { readonly: true });

    hasTableStmt = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversations_fts'",
    );
    if (!hasTableStmt.get()) return null;

    searchStmt = db.prepare(`
      WITH hits AS MATERIALIZED (
        SELECT conversation_id, bm25(conversations_fts) AS score
        FROM conversations_fts
        WHERE conversations_fts MATCH ?
      )
      SELECT conversation_id
      FROM hits
      GROUP BY conversation_id
      ORDER BY MIN(score)
      LIMIT ?
    `);
    const rows = searchStmt.all(ftsQuery, safeLimit) as Array<{ conversation_id: string }>;
    return rows.map((row) => row.conversation_id).filter((id) => id.length > 0);
  } catch {
    return null;
  } finally {
    searchStmt?.finalize();
    hasTableStmt?.finalize();
    db?.close();
  }
}
