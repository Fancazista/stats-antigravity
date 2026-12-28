import type { Database } from 'bun:sqlite';
import {
  asModelId,
  type ModelId,
  type StatsFilter,
  type TelemetryResult,
} from '../types.ts';
import {
  MAX_TOOLS,
  buildFilterWhere,
  isDayInFilter,
  localDayFromIso,
  queryByIdsChunked,
  shiftIsoDay,
} from './filter.ts';
import {
  buildHeatmapFromTurns,
  parseStringArrayJson,
  queryFilteredTurnRows,
} from './rollup.ts';

const PLANNING_TOOL_NAMES = new Set([
  'task_boundary',
  'notify_user',
  'update_steps',
  'todowrite',
  'todo_write',
  'enter_plan_mode',
  'exit_plan_mode',
]);

interface ToolCallRow {
  conversation_id: string;
  byte_offset: number;
  tool_name: string;
  mcp_server: string | null;
  mcp_tool: string | null;
  command_exec: string | null;
  bypass_sandbox: number;
  is_daemon: number;
  file_ext: string | null;
  skill_name: string | null;
  subagent_type: string | null;
  subagent_model: string | null;
  created_at: string;
}

function queryFilteredToolCalls(
  db: Database,
  filter: StatsFilter | undefined,
  summariesDbFiles: string[],
): ToolCallRow[] {
  const where = buildFilterWhere(filter, summariesDbFiles, { table: 'sessions' });
  if (where.empty) return [];

  const clauses: string[] = [];
  const params: (string | number)[] = [...where.params];
  if (where.sql) clauses.push(where.sql.slice('WHERE '.length));

  const hasModelFilter = Boolean(filter?.model && filter.model.length > 0);
  const hasTzShift =
    typeof filter?.tzOffsetMinutes === 'number' &&
    Number.isFinite(filter.tzOffsetMinutes) &&
    filter.tzOffsetMinutes !== 0;

  let joinTurn = '';
  if (hasModelFilter) {
    joinTurn =
      'INNER JOIN turn_events te ON te.conversation_id = tc.conversation_id AND te.byte_offset = tc.byte_offset';
    clauses.push(`te.model IN (${filter!.model!.map(() => '?').join(',')})`);
    params.push(...filter!.model!);
  }
  if (filter?.from) {
    clauses.push('substr(tc.created_at, 1, 10) >= ?');
    params.push(hasTzShift ? shiftIsoDay(filter.from, -1) : filter.from);
  }
  if (filter?.to) {
    clauses.push('substr(tc.created_at, 1, 10) <= ?');
    params.push(hasTzShift ? shiftIsoDay(filter.to, 1) : filter.to);
  }

  const selectSql = `SELECT tc.conversation_id, tc.byte_offset, tc.tool_name, tc.mcp_server, tc.mcp_tool,
            tc.command_exec, tc.bypass_sandbox, tc.is_daemon, tc.file_ext, tc.skill_name,
            tc.subagent_type, tc.subagent_model, tc.created_at
     FROM tool_calls tc
     INNER JOIN sessions s ON s.conversation_id = tc.conversation_id
     ${joinTurn}`;
  let rows: ToolCallRow[];
  if (where.matchedIds) {
    const prefix = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')} AND ` : 'WHERE ';
    rows = queryByIdsChunked<ToolCallRow>(
      db,
      where.matchedIds,
      (placeholders) => `${selectSql} ${prefix}s.conversation_id IN (${placeholders})`,
      params,
    );
  } else {
    const sql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const stmt = db.prepare(`${selectSql} ${sql}`);
    try {
      rows = stmt.all(...params) as ToolCallRow[];
    } finally {
      stmt.finalize();
    }
  }

  return hasTzShift
    ? rows.filter((row) =>
        row.created_at
          ? isDayInFilter(localDayFromIso(row.created_at, filter?.tzOffsetMinutes), filter)
          : false,
      )
    : rows;
}

export function queryTelemetry(
  db: Database,
  summariesDbFiles: string[],
  filter?: StatsFilter,
): TelemetryResult {
  const toolRows = queryFilteredToolCalls(db, filter, summariesDbFiles);
  const { rows: turnRows } = queryFilteredTurnRows(db, filter, summariesDbFiles);

  const mcpMap = new Map<
    string,
    { calls: number; sessions: Set<string>; tools: Map<string, number> }
  >();
  const cmdMap = new Map<string, { calls: number; sessions: Set<string> }>();
  const extMap = new Map<string, { reads: number; edits: number; writes: number; total: number }>();
  const skillMap = new Map<string, { reads: number; sessions: Set<string> }>();
  const planningMap = new Map<string, number>();
  const spawnMap = new Map<string, { typeName: string; model: string; count: number }>();
  let bypassSandboxCount = 0;
  let daemonCommandCount = 0;

  for (const row of toolRows) {
    if (row.mcp_server) {
      let entry = mcpMap.get(row.mcp_server);
      if (!entry) {
        entry = { calls: 0, sessions: new Set(), tools: new Map() };
        mcpMap.set(row.mcp_server, entry);
      }
      entry.calls += 1;
      entry.sessions.add(row.conversation_id);
      const tName = row.mcp_tool ?? 'unknown';
      entry.tools.set(tName, (entry.tools.get(tName) ?? 0) + 1);
    }

    if (row.command_exec) {
      let entry = cmdMap.get(row.command_exec);
      if (!entry) {
        entry = { calls: 0, sessions: new Set() };
        cmdMap.set(row.command_exec, entry);
      }
      entry.calls += 1;
      entry.sessions.add(row.conversation_id);
    }

    if (row.bypass_sandbox !== 0) bypassSandboxCount += 1;
    if (row.is_daemon !== 0) daemonCommandCount += 1;

    if (row.file_ext) {
      let entry = extMap.get(row.file_ext);
      if (!entry) {
        entry = { reads: 0, edits: 0, writes: 0, total: 0 };
        extMap.set(row.file_ext, entry);
      }
      if (row.tool_name === 'read_file') entry.reads += 1;
      else if (row.tool_name === 'edit_file') entry.edits += 1;
      else if (row.tool_name === 'write_file') entry.writes += 1;
      entry.total += 1;
    }

    if (row.skill_name) {
      let entry = skillMap.get(row.skill_name);
      if (!entry) {
        entry = { reads: 0, sessions: new Set() };
        skillMap.set(row.skill_name, entry);
      }
      entry.reads += 1;
      entry.sessions.add(row.conversation_id);
    }

    if (PLANNING_TOOL_NAMES.has(row.tool_name)) {
      planningMap.set(row.tool_name, (planningMap.get(row.tool_name) ?? 0) + 1);
    }

    if (row.subagent_type) {
      const model = row.subagent_model ?? 'default';
      const key = `${row.subagent_type}\0${model}`;
      let entry = spawnMap.get(key);
      if (!entry) {
        entry = { typeName: row.subagent_type, model, count: 0 };
        spawnMap.set(key, entry);
      }
      entry.count += 1;
    }
  }

  const thinkingMap = new Map<string, { turns: number; thinkingChars: number }>();
  const mediaMap = new Map<string, number>();
  let totalTurnTools = 0;
  let parallelTurnCount = 0;

  for (const turn of turnRows) {
    if (turn.thinking_chars > 0) {
      let entry = thinkingMap.get(turn.model);
      if (!entry) {
        entry = { turns: 0, thinkingChars: 0 };
        thinkingMap.set(turn.model, entry);
      }
      entry.turns += 1;
      entry.thinkingChars += turn.thinking_chars;
    }

    for (const mime of parseStringArrayJson(turn.media_types_json)) {
      mediaMap.set(mime, (mediaMap.get(mime) ?? 0) + 1);
    }

    const tools = parseStringArrayJson(turn.tool_names_json);
    totalTurnTools += tools.length;
    if (tools.length >= 2) parallelTurnCount += 1;
  }

  const mcpServers = [...mcpMap.entries()]
    .map(([server, entry]) => ({
      server,
      calls: entry.calls,
      sessions: entry.sessions.size,
      tools: [...entry.tools.entries()]
        .map(([name, calls]) => ({ name, calls }))
        .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.calls - a.calls || a.server.localeCompare(b.server));

  const commandExecutables = [...cmdMap.entries()]
    .map(([exec, entry]) => ({ exec, calls: entry.calls, sessions: entry.sessions.size }))
    .sort((a, b) => b.calls - a.calls || a.exec.localeCompare(b.exec))
    .slice(0, MAX_TOOLS);

  const fileExtensions = [...extMap.entries()]
    .map(([ext, entry]) => ({ ext, ...entry }))
    .sort((a, b) => b.total - a.total || a.ext.localeCompare(b.ext))
    .slice(0, MAX_TOOLS);

  const skillsRead = [...skillMap.entries()]
    .map(([skill, entry]) => ({ skill, reads: entry.reads, sessions: entry.sessions.size }))
    .sort((a, b) => b.reads - a.reads || a.skill.localeCompare(b.skill));

  const planningTools = [...planningMap.entries()]
    .map(([name, calls]) => ({ name, calls }))
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));

  const subagentSpawns = [...spawnMap.values()].sort(
    (a, b) => b.count - a.count || a.typeName.localeCompare(b.typeName) || a.model.localeCompare(b.model),
  );

  const thinkingByModel = [...thinkingMap.entries()]
    .map(([model, entry]) => ({ model: asModelId(model) as ModelId, ...entry }))
    .sort((a, b) => b.thinkingChars - a.thinkingChars || a.model.localeCompare(b.model));

  const mediaByType = [...mediaMap.entries()]
    .map(([mimeType, count]) => ({ mimeType, count }))
    .sort((a, b) => b.count - a.count || a.mimeType.localeCompare(b.mimeType));

  return {
    mcpServers,
    commandExecutables,
    bypassSandboxCount,
    daemonCommandCount,
    fileExtensions,
    skillsRead,
    planningTools,
    subagentSpawns,
    thinkingByModel,
    mediaByType,
    avgToolsPerTurn: turnRows.length > 0 ? totalTurnTools / turnRows.length : 0,
    parallelTurnCount,
    heatmap: buildHeatmapFromTurns(turnRows, filter?.tzOffsetMinutes),
  };
}
