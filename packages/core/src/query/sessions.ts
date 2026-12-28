import type { Database } from 'bun:sqlite';
import { chapterTitlesDir, sessionBrainDirFromTranscriptPath } from '../paths.ts';
import type { PricingService } from '../pricing/service.ts';
import { loadSessionArtifactsInfo, readFullTurn } from '../sources/artifacts.ts';
import { loadSessionChapters } from '../sources/chapters.ts';
import {
  asConversationId,
  asModelId,
  asUsdMicros,
  type EventKind,
  type FullTurnResult,
  type ModelId,
  type SessionDetailResult,
  type SessionDetailTurn,
  type SessionExtrasResult,
  type SessionKind,
  type SessionMessageEdge,
  type SessionRecord,
  type SessionSortField,
  type SessionsQuery,
  type SessionsResult,
  type TokenUsage,
} from '../types.ts';
import { DEFAULT_LIMIT, MAX_LIMIT, queryByIdsChunked } from './filter.ts';
import {
  SESSION_SELECT_COLUMNS,
  accumulateSentinelTokens,
  addTokens,
  aggregateTurnsBySession,
  costForResolution,
  createResolutionCache,
  emptyTokens,
  hydrateSessionRecord,
  mapSessionRowBase,
  parseStringArrayJson,
  queryFilteredTurnRows,
  totalTokenCount,
  type SessionDbRow,
} from './rollup.ts';

interface DetailTurnRow {
  step_index: number;
  event_kind: EventKind;
  created_at: string;
  model: string;
  input_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  thinking_chars: number;
  media_count: number;
  latency_ms: number | null;
  tool_names_json: string;
  error_count: number;
  truncated_count: number;
}

function compareSessions(
  a: SessionRecord,
  b: SessionRecord,
  sort: SessionSortField,
  sortDir: 'asc' | 'desc',
): number {
  const dir = sortDir === 'asc' ? 1 : -1;
  let cmp: number;
  switch (sort) {
    case 'lastEventAt':
      cmp = a.lastEventAt.localeCompare(b.lastEventAt);
      break;
    case 'tokens':
      cmp = totalTokenCount(a.tokens) - totalTokenCount(b.tokens);
      break;
    case 'cost':
      cmp = a.costMicros - b.costMicros;
      break;
    case 'turns':
      cmp = a.plannerTurns - b.plannerTurns;
      break;
    case 'errors':
      cmp = a.errorCount - b.errorCount;
      break;
    default: {
      const exhaustive: never = sort;
      return exhaustive;
    }
  }
  return cmp !== 0 ? cmp * dir : a.id.localeCompare(b.id);
}

export function querySessions(
  db: Database,
  pricing: PricingService,
  summariesDbFiles: string[],
  query?: SessionsQuery,
): SessionsResult {
  const sort: SessionSortField = query?.sort ?? 'lastEventAt';
  const sortDir: 'asc' | 'desc' = query?.sortDir ?? 'desc';
  const offset = Math.max(0, Math.floor(query?.offset ?? 0));
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(query?.limit ?? DEFAULT_LIMIT)));

  const { rows, searchMode } = queryFilteredTurnRows(db, query?.filter, summariesDbFiles);
  if (rows.length === 0) {
    return { sessions: [], total: 0, offset, limit, searchMode };
  }

  const getResolution = createResolutionCache(pricing);
  const perSession = aggregateTurnsBySession(rows, getResolution);

  const ids = [...perSession.keys()];
  const dbRows = queryByIdsChunked<SessionDbRow>(
    db,
    ids,
    (placeholders) =>
      `SELECT ${SESSION_SELECT_COLUMNS}
       FROM sessions s
       WHERE s.conversation_id IN (${placeholders})`,
  );

  const all: SessionRecord[] = dbRows.map((row) =>
    hydrateSessionRecord(row, perSession.get(row.conversation_id)!),
  );

  all.sort((a, b) => compareSessions(a, b, sort, sortDir));

  return {
    sessions: all.slice(offset, offset + limit),
    total: all.length,
    offset,
    limit,
    searchMode,
  };
}

export function querySessionDetail(
  db: Database,
  pricing: PricingService,
  conversationId: string,
): SessionDetailResult | null {
  const sessionStmt = db.prepare(
    `SELECT ${SESSION_SELECT_COLUMNS} FROM sessions s WHERE s.conversation_id = ?`,
  );
  const turnsStmt = db.prepare(
    `SELECT step_index, event_kind, created_at, model, input_tokens, cache_read_tokens,
            output_tokens, thinking_chars, media_count, latency_ms, tool_names_json,
            error_count, truncated_count
     FROM turn_events
     WHERE conversation_id = ?
     ORDER BY step_index ASC, byte_offset ASC`,
  );
  const childrenStmt = db.prepare(
    `SELECT conversation_id, title, agent_name, role, nesting_depth, session_kind, subagent_state
     FROM sessions
     WHERE parent_id = ?
     ORDER BY last_event_at DESC`,
  );
  const childTurnsStmt = db.prepare(
    'SELECT model, input_tokens, cache_read_tokens, output_tokens FROM turn_events WHERE conversation_id = ?',
  );

  try {
    const sessionRow = sessionStmt.get(conversationId) as SessionDbRow | null;
    if (!sessionRow) return null;

    const turnRows = turnsStmt.all(conversationId) as DetailTurnRow[];
    const getResolution = createResolutionCache(pricing);

    const tokens = emptyTokens();
    const unpricedTokens = emptyTokens();
    const modelSet = new Set<ModelId>();
    let costMicros = 0;
    let unattributedTokens = 0;
    let checkpointTokens = 0;
    let thinkingChars = 0;
    let mediaCount = 0;
    let firstEventAt: string | null = null;
    let lastEventAt = sessionRow.last_event_at;

    const turns: SessionDetailTurn[] = turnRows.map((row) => {
      const turnTokens: TokenUsage = {
        input: row.input_tokens,
        cacheRead: row.cache_read_tokens,
        output: row.output_tokens,
      };
      const model = asModelId(row.model);
      const resolution = getResolution(row.model);
      const turnCost = costForResolution(turnTokens, resolution);

      addTokens(tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
      modelSet.add(model);
      costMicros += turnCost;
      thinkingChars += row.thinking_chars;
      mediaCount += row.media_count;
      if (firstEventAt === null || row.created_at < firstEventAt) firstEventAt = row.created_at;
      if (row.created_at > lastEventAt) lastEventAt = row.created_at;

      const sentinel = accumulateSentinelTokens(model, turnTokens);
      unattributedTokens += sentinel.unattributed;
      checkpointTokens += sentinel.checkpoint;
      if (!sentinel.isSentinel && resolution.status === 'unpriced') {
        addTokens(unpricedTokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
      }

      return {
        stepIndex: row.step_index,
        eventKind: row.event_kind,
        createdAt: row.created_at,
        model,
        tokens: turnTokens,
        thinkingChars: row.thinking_chars,
        mediaCount: row.media_count,
        latencyMs: row.latency_ms,
        costMicros: turnCost,
        resolution,
        toolNames: parseStringArrayJson(row.tool_names_json),
        errorCount: row.error_count,
        truncatedCount: row.truncated_count,
      };
    });

    const base = mapSessionRowBase(sessionRow);
    const session: SessionRecord = {
      ...base,
      plannerTurns: turns.filter((t) => t.eventKind === 'planner').length,
      firstEventAt,
      lastEventAt,
      tokens,
      unattributedTokens,
      checkpointTokens,
      thinkingChars,
      mediaCount,
      models: [...modelSet].sort(),
      costMicros: asUsdMicros(costMicros),
      unpricedTokens,
    };

    const childRows = childrenStmt.all(conversationId) as Array<{
      conversation_id: string;
      title: string;
      agent_name: string | null;
      role: string | null;
      nesting_depth: number;
      session_kind: SessionKind;
      subagent_state: 'alive' | 'killed' | null;
    }>;

    const subagents: SessionDetailResult['subagents'] = [];
    const sideQuestions: SessionDetailResult['sideQuestions'] = [];

    for (const child of childRows) {
      const childTurns = childTurnsStmt.all(child.conversation_id) as Array<{
        model: string;
        input_tokens: number;
        cache_read_tokens: number;
        output_tokens: number;
      }>;
      const childTokens = emptyTokens();
      let childCost = 0;
      for (const ct of childTurns) {
        addTokens(childTokens, ct.input_tokens, ct.cache_read_tokens, ct.output_tokens);
        childCost += costForResolution(
          { input: ct.input_tokens, cacheRead: ct.cache_read_tokens, output: ct.output_tokens },
          getResolution(ct.model),
        );
      }

      if (child.session_kind === 'side_question') {
        sideQuestions.push({
          id: asConversationId(child.conversation_id),
          title: child.title,
          tokens: childTokens,
          costMicros: asUsdMicros(childCost),
        });
      } else {
        subagents.push({
          id: asConversationId(child.conversation_id),
          title: child.title,
          agentName: child.agent_name,
          role: child.role,
          nestingDepth: child.nesting_depth,
          sessionKind: child.session_kind,
          subagentState: child.subagent_state,
          tokens: childTokens,
          costMicros: asUsdMicros(childCost),
        });
      }
    }

    return { session, turns, subagents, sideQuestions };
  } finally {
    sessionStmt.finalize();
    turnsStmt.finalize();
    childrenStmt.finalize();
    childTurnsStmt.finalize();
  }
}

function getSyncPathInfo(
  db: Database,
  conversationId: string,
): { appDataDir: string; sessionBrainDir: string } | null {
  const stmt = db.prepare(
    'SELECT app_data_dir, transcript_path FROM sync_state WHERE conversation_id = ?',
  );
  try {
    const row = stmt.get(conversationId) as {
      app_data_dir: string;
      transcript_path: string;
    } | null;
    if (!row) return null;
    return {
      appDataDir: row.app_data_dir,
      sessionBrainDir: sessionBrainDirFromTranscriptPath(row.transcript_path),
    };
  } finally {
    stmt.finalize();
  }
}

export function querySessionExtras(
  db: Database,
  conversationId: string,
): SessionExtrasResult | null {
  const info = getSyncPathInfo(db, conversationId);
  if (!info) return null;

  const convId = asConversationId(conversationId);
  const artifactsInfo = loadSessionArtifactsInfo(info.sessionBrainDir);
  const chapters = loadSessionChapters(chapterTitlesDir(info.appDataDir), convId);

  const msgStmt = db.prepare(
    `SELECT sender, recipient, priority, source_tool, COUNT(*) AS count
     FROM agent_messages
     WHERE conversation_id = ?
     GROUP BY sender, recipient, priority, source_tool
     ORDER BY count DESC, sender ASC, recipient ASC`,
  );
  let messageEdges: SessionMessageEdge[];
  try {
    const raw = msgStmt.all(conversationId) as Array<{
      sender: string;
      recipient: string;
      priority: string | null;
      source_tool: string | null;
      count: number;
    }>;
    messageEdges = raw.map((row) => ({
      sender: row.sender,
      recipient: row.recipient,
      priority: row.priority,
      sourceTool: row.source_tool,
      count: row.count,
    }));
  } finally {
    msgStmt.finalize();
  }

  return {
    conversationId: convId,
    artifacts: artifactsInfo.artifacts,
    taskLogCount: artifactsInfo.taskLogCount,
    taskLogs: artifactsInfo.taskLogs,
    stepOutputCount: artifactsInfo.stepOutputCount,
    uploadedFileCount: artifactsInfo.uploadedFileCount,
    chapters,
    messageEdges,
    hasFullTranscript: artifactsInfo.hasFullTranscript,
  };
}

export function queryTurnFull(
  db: Database,
  conversationId: string,
  stepIndex: number,
): FullTurnResult {
  const convId = asConversationId(conversationId);
  const info = getSyncPathInfo(db, conversationId);
  if (!info) {
    return { conversationId: convId, stepIndex, found: false, source: 'none', raw: null };
  }
  return readFullTurn(info.sessionBrainDir, convId, stepIndex);
}
