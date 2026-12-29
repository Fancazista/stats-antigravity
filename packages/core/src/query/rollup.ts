import type { Database } from 'bun:sqlite';
import { parseWorkspaceUris } from '../internal/parse.ts';
import {
  calculateCacheSavedMicros,
  calculateCostMicros,
  isSentinelModel,
} from '../pricing/resolve.ts';
import type { PricingService } from '../pricing/service.ts';
import {
  CHECKPOINT_MODEL_ID,
  UNATTRIBUTED_MODEL_ID,
  asConversationId,
  asModelId,
  asUsdMicros,
  type DailyModelPoint,
  type DailyPoint,
  type EventKind,
  type HeatmapCell,
  type ModelBreakdown,
  type ModelId,
  type PriceResolution,
  type SessionKind,
  type SessionRecord,
  type SessionSurface,
  type StatsFilter,
  type SurfaceBreakdown,
  type TokenUsage,
  type ToolBreakdown,
  type UsdMicros,
} from '../types.ts';
import {
  MAX_TOOLS,
  buildFilterWhere,
  isDayInFilter,
  localDayFromIso,
  queryByIdsChunked,
  shiftIsoDay,
  toShiftedDate,
} from './filter.ts';

export interface TurnJoinRow {
  conversation_id: string;
  surface: SessionSurface;
  project_id: string | null;
  project_name: string;
  environment_name: string | null;
  session_kind: SessionKind;
  event_kind: EventKind;
  day: string;
  created_at: string;
  model: string;
  input_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  thinking_chars: number;
  media_count: number;
  media_types_json: string;
  tool_names_json: string;
  error_count: number;
  truncated_count: number;
}

export interface SessionDbRow {
  conversation_id: string;
  title: string;
  preview: string;
  surface: SessionSurface;
  project_id: string | null;
  project_name: string;
  normalized_workspace: string | null;
  environment_name: string | null;
  session_kind: SessionKind;
  workspace_uris: string;
  parent_id: string | null;
  spawner_id: string | null;
  agent_name: string | null;
  role: string | null;
  nesting_depth: number;
  spawn_step_index: number | null;
  subagent_state: 'alive' | 'killed' | null;
  step_count: number;
  planner_turns: number;
  error_count: number;
  non_zero_exit_count: number;
  first_event_at: string | null;
  last_event_at: string;
  last_user_input_at: string | null;
  last_user_view_at: string | null;
  active_ms: number;
  wall_ms: number;
  idle_gap_count: number;
  u2p_latencies_json: string;
  step_latencies_json: string;
  input_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  unattributed_tokens: number;
  checkpoint_tokens: number;
  thinking_chars: number;
  media_count: number;
  media_types_json: string;
  truncated_count: number;
  status: string | null;
  not_fully_idle: number;
  killed: number;
  pinned: number;
  archived: number;
  has_waiting_steps: number;
}

export const SESSION_SELECT_COLUMNS = `
  s.conversation_id, s.title, s.preview, s.surface, s.project_id, s.project_name,
  s.normalized_workspace, s.environment_name, s.session_kind, s.workspace_uris,
  s.parent_id, s.spawner_id, s.agent_name, s.role, s.nesting_depth, s.spawn_step_index,
  s.subagent_state, s.step_count, s.planner_turns, s.error_count, s.non_zero_exit_count,
  s.first_event_at, s.last_event_at, s.last_user_input_at, s.last_user_view_at,
  s.active_ms, s.wall_ms, s.idle_gap_count, s.u2p_latencies_json, s.step_latencies_json,
  s.input_tokens, s.cache_read_tokens, s.output_tokens, s.unattributed_tokens,
  s.checkpoint_tokens, s.thinking_chars, s.media_count, s.media_types_json,
  s.truncated_count, s.status, s.not_fully_idle, s.killed, s.pinned, s.archived,
  s.has_waiting_steps
`;

export function emptyTokens(): TokenUsage {
  return { input: 0, cacheRead: 0, output: 0 };
}

export function addTokens(
  target: TokenUsage,
  input: number,
  cacheRead: number,
  output: number,
): void {
  target.input += input;
  target.cacheRead += cacheRead;
  target.output += output;
}

export function totalTokenCount(t: TokenUsage): number {
  return t.input + t.cacheRead + t.output;
}

export function parseStringArrayJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export function parseNumberArrayJson(raw: string): number[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
      : [];
  } catch {
    return [];
  }
}

export function createResolutionCache(
  pricing: PricingService,
): (rawModel: string) => PriceResolution {
  const cache = new Map<string, PriceResolution>();
  return (rawModel: string): PriceResolution => {
    let cached = cache.get(rawModel);
    if (!cached) {
      cached = pricing.resolve(asModelId(rawModel));
      cache.set(rawModel, cached);
    }
    return cached;
  };
}

export function costForResolution(tokens: TokenUsage, resolution: PriceResolution): UsdMicros {
  switch (resolution.status) {
    case 'exact':
    case 'fallback':
      return calculateCostMicros(tokens, resolution.price);
    case 'unpriced':
      return asUsdMicros(0);
    default: {
      const exhaustive: never = resolution;
      return exhaustive;
    }
  }
}

export function cacheSavedForResolution(
  tokens: TokenUsage,
  resolution: PriceResolution,
): UsdMicros {
  switch (resolution.status) {
    case 'exact':
    case 'fallback':
      return calculateCacheSavedMicros(tokens, resolution.price);
    case 'unpriced':
      return asUsdMicros(0);
    default: {
      const exhaustive: never = resolution;
      return exhaustive;
    }
  }
}

export function accumulateSentinelTokens(
  model: ModelId,
  tokens: TokenUsage,
): { unattributed: number; checkpoint: number; isSentinel: boolean } {
  const sum = totalTokenCount(tokens);
  if (model === UNATTRIBUTED_MODEL_ID) {
    return { unattributed: sum, checkpoint: 0, isSentinel: true };
  }
  if (model === CHECKPOINT_MODEL_ID) {
    return { unattributed: 0, checkpoint: sum, isSentinel: true };
  }
  return { unattributed: 0, checkpoint: 0, isSentinel: isSentinelModel(model) };
}

export function mapSessionRowBase(row: SessionDbRow): SessionRecord {
  return {
    id: asConversationId(row.conversation_id),
    title: row.title,
    preview: row.preview,
    surface: row.surface,
    projectId: row.project_id,
    projectName: row.project_name,
    normalizedWorkspace: row.normalized_workspace,
    environmentName: row.environment_name,
    sessionKind: row.session_kind,
    workspaceUris: parseWorkspaceUris(row.workspace_uris),
    parentId: row.parent_id ? asConversationId(row.parent_id) : null,
    spawnerId: row.spawner_id ? asConversationId(row.spawner_id) : null,
    agentName: row.agent_name,
    role: row.role,
    nestingDepth: row.nesting_depth,
    spawnStepIndex: row.spawn_step_index,
    subagentState: row.subagent_state,
    stepCount: row.step_count,
    plannerTurns: 0,
    errorCount: row.error_count,
    nonZeroExitCount: row.non_zero_exit_count,
    firstEventAt: row.first_event_at,
    lastEventAt: row.last_event_at,
    lastUserInputAt: row.last_user_input_at,
    lastUserViewAt: row.last_user_view_at,
    activeMs: row.active_ms,
    wallMs: row.wall_ms,
    idleGapCount: row.idle_gap_count,
    tokens: emptyTokens(),
    unattributedTokens: 0,
    checkpointTokens: 0,
    thinkingChars: 0,
    mediaCount: 0,
    truncatedCount: row.truncated_count,
    status: row.status,
    notFullyIdle: row.not_fully_idle !== 0,
    killed: row.killed !== 0,
    pinned: row.pinned !== 0,
    archived: row.archived !== 0,
    hasWaitingSteps: row.has_waiting_steps !== 0,
    models: [],
    costMicros: asUsdMicros(0),
    unpricedTokens: emptyTokens(),
  };
}

export interface SessionTurnAggregate {
  plannerTurns: number;
  firstEventAt: string | null;
  lastEventAt: string;
  tokens: TokenUsage;
  unattributedTokens: number;
  checkpointTokens: number;
  thinkingChars: number;
  mediaCount: number;
  models: Set<ModelId>;
  costMicros: number;
  unpricedTokens: TokenUsage;
}

export function aggregateTurnsBySession(
  rows: readonly TurnJoinRow[],
  getResolution: (rawModel: string) => PriceResolution,
): Map<string, SessionTurnAggregate> {
  const perSession = new Map<string, SessionTurnAggregate>();
  for (const row of rows) {
    let entry = perSession.get(row.conversation_id);
    if (!entry) {
      entry = {
        plannerTurns: 0,
        firstEventAt: null,
        lastEventAt: row.created_at,
        tokens: emptyTokens(),
        unattributedTokens: 0,
        checkpointTokens: 0,
        thinkingChars: 0,
        mediaCount: 0,
        models: new Set(),
        costMicros: 0,
        unpricedTokens: emptyTokens(),
      };
      perSession.set(row.conversation_id, entry);
    }

    if (row.event_kind === 'planner') {
      entry.plannerTurns += 1;
    }
    if (entry.firstEventAt === null || row.created_at < entry.firstEventAt) {
      entry.firstEventAt = row.created_at;
    }
    if (row.created_at > entry.lastEventAt) entry.lastEventAt = row.created_at;
    addTokens(entry.tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    entry.thinkingChars += row.thinking_chars;
    entry.mediaCount += row.media_count;
    const modelId = asModelId(row.model);
    entry.models.add(modelId);

    const turnTokens: TokenUsage = {
      input: row.input_tokens,
      cacheRead: row.cache_read_tokens,
      output: row.output_tokens,
    };
    const resolution = getResolution(row.model);
    entry.costMicros += costForResolution(turnTokens, resolution);
    const sentinel = accumulateSentinelTokens(modelId, turnTokens);
    entry.unattributedTokens += sentinel.unattributed;
    entry.checkpointTokens += sentinel.checkpoint;
    if (!sentinel.isSentinel && resolution.status === 'unpriced') {
      addTokens(entry.unpricedTokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    }
  }
  return perSession;
}

export function hydrateSessionRecord(row: SessionDbRow, agg: SessionTurnAggregate): SessionRecord {
  const base = mapSessionRowBase(row);
  return {
    ...base,
    plannerTurns: agg.plannerTurns,
    firstEventAt: agg.firstEventAt,
    lastEventAt: agg.lastEventAt,
    tokens: agg.tokens,
    unattributedTokens: agg.unattributedTokens,
    checkpointTokens: agg.checkpointTokens,
    thinkingChars: agg.thinkingChars,
    mediaCount: agg.mediaCount,
    models: [...agg.models].sort(),
    costMicros: asUsdMicros(agg.costMicros),
    unpricedTokens: agg.unpricedTokens,
  };
}

export function buildHeatmapFromTurns(
  rows: Array<{ created_at: string; input_tokens: number; cache_read_tokens: number; output_tokens: number }>,
  tzOffsetMinutes?: number,
): HeatmapCell[] {
  const cells = new Map<string, HeatmapCell>();
  for (const row of rows) {
    const dt = toShiftedDate(row.created_at, tzOffsetMinutes);
    if (!dt) continue;
    const weekday = dt.getUTCDay();
    const hour = dt.getUTCHours();
    const key = `${weekday}:${hour}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { weekday, hour, turns: 0, tokens: 0 };
      cells.set(key, cell);
    }
    cell.turns += 1;
    cell.tokens += row.input_tokens + row.cache_read_tokens + row.output_tokens;
  }
  return [...cells.values()].sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
}

export function computeActiveDayStreak(days: string[]): number {
  if (days.length === 0) return 0;
  const unique = new Set(days);
  const sorted = [...unique].sort();
  let cursor = sorted[sorted.length - 1]!;
  let streak = 0;
  while (unique.has(cursor)) {
    streak += 1;
    cursor = shiftIsoDay(cursor, -1);
  }
  return streak;
}

export function queryFilteredTurnRows(
  db: Database,
  filter: StatsFilter | undefined,
  summariesDbFiles: string[],
): { rows: TurnJoinRow[]; searchMode: 'none' | 'fts' | 'like' } {
  const where = buildFilterWhere(filter, summariesDbFiles, { table: 'turn_events' });
  if (where.empty) return { rows: [], searchMode: where.searchMode };

  const selectSql = `SELECT te.conversation_id, s.surface, s.project_id, s.project_name, s.environment_name,
            s.session_kind, te.event_kind, te.day, te.created_at, te.model,
            te.input_tokens, te.cache_read_tokens, te.output_tokens,
            te.thinking_chars, te.media_count, te.media_types_json,
            te.tool_names_json, te.error_count, te.truncated_count
     FROM turn_events te
     INNER JOIN sessions s ON s.conversation_id = te.conversation_id`;
  let rawRows: TurnJoinRow[];
  if (where.matchedIds) {
    const prefix = where.sql ? `${where.sql} AND ` : 'WHERE ';
    rawRows = queryByIdsChunked<TurnJoinRow>(
      db,
      where.matchedIds,
      (placeholders) => `${selectSql} ${prefix}s.conversation_id IN (${placeholders})`,
      where.params,
    );
  } else {
    const stmt = db.prepare(`${selectSql} ${where.sql}`);
    try {
      rawRows = stmt.all(...where.params) as TurnJoinRow[];
    } finally {
      stmt.finalize();
    }
  }

  const hasTzShift =
    typeof filter?.tzOffsetMinutes === 'number' &&
    Number.isFinite(filter.tzOffsetMinutes) &&
    filter.tzOffsetMinutes !== 0;

  const rows = hasTzShift
    ? rawRows.filter((row) =>
        isDayInFilter(localDayFromIso(row.created_at, filter?.tzOffsetMinutes), filter),
      )
    : rawRows;

  return { rows, searchMode: where.searchMode };
}

export function queryFilteredErrorRows(
  db: Database,
  filter: StatsFilter | undefined,
  summariesDbFiles: string[],
  allowedSessionIds?: Set<string>,
): Array<{
  conversation_id: string;
  category: string;
  exit_code: number | null;
  exit_code_source: string | null;
  created_at: string;
}> {
  const where = buildFilterWhere(filter, summariesDbFiles, { table: 'sessions' });
  if (where.empty) return [];

  const clauses: string[] = [];
  const params: (string | number)[] = [...where.params];
  if (where.sql) clauses.push(where.sql.slice('WHERE '.length));

  const hasTzShift =
    typeof filter?.tzOffsetMinutes === 'number' &&
    Number.isFinite(filter.tzOffsetMinutes) &&
    filter.tzOffsetMinutes !== 0;
  if (filter?.from) {
    clauses.push('substr(e.created_at, 1, 10) >= ?');
    params.push(hasTzShift ? shiftIsoDay(filter.from, -1) : filter.from);
  }
  if (filter?.to) {
    clauses.push('substr(e.created_at, 1, 10) <= ?');
    params.push(hasTzShift ? shiftIsoDay(filter.to, 1) : filter.to);
  }

  const selectSql = `SELECT e.conversation_id, e.category, e.exit_code, e.exit_code_source, e.created_at
     FROM error_events e
     INNER JOIN sessions s ON s.conversation_id = e.conversation_id`;
  let rows: Array<{
    conversation_id: string;
    category: string;
    exit_code: number | null;
    exit_code_source: string | null;
    created_at: string;
  }>;
  if (where.matchedIds) {
    const prefix = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')} AND ` : 'WHERE ';
    rows = queryByIdsChunked(
      db,
      where.matchedIds,
      (placeholders) => `${selectSql} ${prefix}s.conversation_id IN (${placeholders})`,
      params,
    );
  } else {
    const sql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const stmt = db.prepare(`${selectSql} ${sql}`);
    try {
      rows = stmt.all(...params) as typeof rows;
    } finally {
      stmt.finalize();
    }
  }

  return rows.filter((row) => {
    if (allowedSessionIds && !allowedSessionIds.has(row.conversation_id)) return false;
    if (hasTzShift && row.created_at) {
      return isDayInFilter(localDayFromIso(row.created_at, filter?.tzOffsetMinutes), filter);
    }
    return true;
  });
}

export function buildDailyModelsTools(
  rows: TurnJoinRow[],
  errorRows: Array<{ category: string; created_at: string }>,
  getResolution: ReturnType<typeof createResolutionCache>,
  tzOffsetMinutes?: number,
): {
  daily: DailyPoint[];
  dailyByModel: DailyModelPoint[];
  models: ModelBreakdown[];
  tools: ToolBreakdown[];
  surfaces: SurfaceBreakdown[];
  tokens: TokenUsage;
  unpricedTokens: TokenUsage;
  unpricedModels: ModelId[];
  pricedUsdMicros: number;
  cacheUsdSavedMicros: number;
  unattributedTokens: number;
  checkpointTokens: number;
  thinkingChars: number;
  mediaCount: number;
  totalErrors: number;
  nonZeroExitCount: number;
  minDay: string | null;
  maxDay: string | null;
  sessionSet: Set<string>;
  subagentSessionSet: Set<string>;
} {
  const sessionSet = new Set<string>();
  const subagentSessionSet = new Set<string>();
  const tokens = emptyTokens();
  const unpricedTokens = emptyTokens();
  const unpricedModelSet = new Set<ModelId>();
  let pricedUsdMicros = 0;
  let cacheUsdSavedMicros = 0;
  let unattributedTokens = 0;
  let checkpointTokens = 0;
  let thinkingChars = 0;
  let mediaCount = 0;
  let minDay: string | null = null;
  let maxDay: string | null = null;

  const dailyMap = new Map<
    string,
    {
      sessions: Set<string>;
      turns: number;
      tokens: TokenUsage;
      costMicros: number;
      errors: number;
      nonZeroExits: number;
    }
  >();
  const dailyModelMap = new Map<string, { day: string; model: string; tokens: number; costMicros: number }>();
  const modelMap = new Map<
    string,
    {
      turns: number;
      sessions: Set<string>;
      tokens: TokenUsage;
      costMicros: number;
      resolution: ReturnType<typeof getResolution>;
    }
  >();
  const toolMap = new Map<string, { calls: number; sessions: Set<string> }>();
  const surfaceMap = new Map<
    SessionSurface,
    { sessions: Set<string>; turns: number; tokens: TokenUsage; costMicros: number }
  >();

  const ensureDay = (day: string) => {
    let entry = dailyMap.get(day);
    if (!entry) {
      entry = {
        sessions: new Set(),
        turns: 0,
        tokens: emptyTokens(),
        costMicros: 0,
        errors: 0,
        nonZeroExits: 0,
      };
      dailyMap.set(day, entry);
    }
    return entry;
  };

  for (const row of rows) {
    sessionSet.add(row.conversation_id);
    if (row.session_kind === 'subagent') {
      subagentSessionSet.add(row.conversation_id);
    }
    addTokens(tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    thinkingChars += row.thinking_chars;
    mediaCount += row.media_count;

    const day = localDayFromIso(row.created_at, tzOffsetMinutes);
    if (minDay === null || day < minDay) minDay = day;
    if (maxDay === null || day > maxDay) maxDay = day;

    const turnTokens: TokenUsage = {
      input: row.input_tokens,
      cacheRead: row.cache_read_tokens,
      output: row.output_tokens,
    };
    const modelId = asModelId(row.model);
    const resolution = getResolution(row.model);
    const turnCost = costForResolution(turnTokens, resolution);
    const cacheSaved = cacheSavedForResolution(turnTokens, resolution);
    pricedUsdMicros += turnCost;
    cacheUsdSavedMicros += cacheSaved;

    const sentinel = accumulateSentinelTokens(modelId, turnTokens);
    unattributedTokens += sentinel.unattributed;
    checkpointTokens += sentinel.checkpoint;
    if (!sentinel.isSentinel && resolution.status === 'unpriced') {
      addTokens(unpricedTokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
      unpricedModelSet.add(modelId);
    }

    const dayEntry = ensureDay(day);
    dayEntry.sessions.add(row.conversation_id);
    dayEntry.turns += 1;
    addTokens(dayEntry.tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    dayEntry.costMicros += turnCost;

    let modelEntry = modelMap.get(row.model);
    if (!modelEntry) {
      modelEntry = {
        turns: 0,
        sessions: new Set(),
        tokens: emptyTokens(),
        costMicros: 0,
        resolution,
      };
      modelMap.set(row.model, modelEntry);
    }
    modelEntry.turns += 1;
    modelEntry.sessions.add(row.conversation_id);
    addTokens(modelEntry.tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    modelEntry.costMicros += turnCost;

    const dmKey = `${day}\0${row.model}`;
    let dmEntry = dailyModelMap.get(dmKey);
    if (!dmEntry) {
      dmEntry = { day, model: row.model, tokens: 0, costMicros: 0 };
      dailyModelMap.set(dmKey, dmEntry);
    }
    dmEntry.tokens += row.input_tokens + row.cache_read_tokens + row.output_tokens;
    dmEntry.costMicros += turnCost;

    let surfaceEntry = surfaceMap.get(row.surface);
    if (!surfaceEntry) {
      surfaceEntry = {
        sessions: new Set(),
        turns: 0,
        tokens: emptyTokens(),
        costMicros: 0,
      };
      surfaceMap.set(row.surface, surfaceEntry);
    }
    surfaceEntry.sessions.add(row.conversation_id);
    surfaceEntry.turns += 1;
    addTokens(surfaceEntry.tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    surfaceEntry.costMicros += turnCost;

    for (const toolName of parseStringArrayJson(row.tool_names_json)) {
      let toolEntry = toolMap.get(toolName);
      if (!toolEntry) {
        toolEntry = { calls: 0, sessions: new Set() };
        toolMap.set(toolName, toolEntry);
      }
      toolEntry.calls += 1;
      toolEntry.sessions.add(row.conversation_id);
    }
  }

  let totalErrors = 0;
  let nonZeroExitCount = 0;
  for (const err of errorRows) {
    const isExit = err.category === 'exit_code';
    if (isExit) nonZeroExitCount += 1;
    else totalErrors += 1;

    if (err.created_at) {
      const day = localDayFromIso(err.created_at, tzOffsetMinutes);
      const dayEntry = ensureDay(day);
      if (isExit) dayEntry.nonZeroExits += 1;
      else dayEntry.errors += 1;
    }
  }

  const daily: DailyPoint[] = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, entry]) => ({
      day,
      sessions: entry.sessions.size,
      turns: entry.turns,
      tokens: entry.tokens,
      costMicros: asUsdMicros(entry.costMicros),
      errors: entry.errors,
      nonZeroExits: entry.nonZeroExits,
    }));

  const dailyByModel: DailyModelPoint[] = [...dailyModelMap.values()]
    .sort((a, b) => a.day.localeCompare(b.day) || b.costMicros - a.costMicros || b.tokens - a.tokens)
    .map((entry) => ({
      day: entry.day,
      model: asModelId(entry.model),
      tokens: entry.tokens,
      costMicros: asUsdMicros(entry.costMicros),
    }));

  const models: ModelBreakdown[] = [...modelMap.entries()]
    .sort(([, a], [, b]) => totalTokenCount(b.tokens) - totalTokenCount(a.tokens) || b.turns - a.turns)
    .map(([model, entry]) => ({
      model: asModelId(model),
      turns: entry.turns,
      sessions: entry.sessions.size,
      tokens: entry.tokens,
      costMicros: asUsdMicros(entry.costMicros),
      resolution: entry.resolution,
    }));

  const tools: ToolBreakdown[] = [...toolMap.entries()]
    .sort(([nameA, a], [nameB, b]) => b.calls - a.calls || nameA.localeCompare(nameB))
    .slice(0, MAX_TOOLS)
    .map(([name, entry]) => ({
      name,
      calls: entry.calls,
      sessions: entry.sessions.size,
    }));

  const surfaces: SurfaceBreakdown[] = [...surfaceMap.entries()]
    .sort(([, a], [, b]) => b.turns - a.turns)
    .map(([surface, entry]) => ({
      surface,
      sessions: entry.sessions.size,
      turns: entry.turns,
      tokens: entry.tokens,
      costMicros: asUsdMicros(entry.costMicros),
    }));

  return {
    daily,
    dailyByModel,
    models,
    tools,
    surfaces,
    tokens,
    unpricedTokens,
    unpricedModels: [...unpricedModelSet].sort(),
    pricedUsdMicros,
    cacheUsdSavedMicros,
    unattributedTokens,
    checkpointTokens,
    thinkingChars,
    mediaCount,
    totalErrors,
    nonZeroExitCount,
    minDay,
    maxDay,
    sessionSet,
    subagentSessionSet,
  };
}
