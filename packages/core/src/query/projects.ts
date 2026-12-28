import type { Database } from 'bun:sqlite';
import type { PricingService } from '../pricing/service.ts';
import {
  asModelId,
  asUsdMicros,
  type ProjectDetailResult,
  type ProjectRecord,
  type ProjectSummaryRow,
  type ProjectsResult,
  type SessionRecord,
  type StatsFilter,
  type TokenUsage,
} from '../types.ts';
import { queryByIdsChunked } from './filter.ts';
import {
  SESSION_SELECT_COLUMNS,
  accumulateSentinelTokens,
  addTokens,
  aggregateTurnsBySession,
  buildDailyModelsTools,
  costForResolution,
  createResolutionCache,
  emptyTokens,
  hydrateSessionRecord,
  queryFilteredErrorRows,
  queryFilteredTurnRows,
  totalTokenCount,
  type SessionDbRow,
} from './rollup.ts';

interface ProjectMetaRow {
  project_id: string;
  name: string;
  source: ProjectRecord['source'];
  environments_json: string;
}

function loadProjectMetaMap(db: Database): Map<string, ProjectMetaRow> {
  const stmt = db.prepare('SELECT project_id, name, source, environments_json FROM projects');
  try {
    const rows = stmt.all() as ProjectMetaRow[];
    return new Map(rows.map((r) => [r.project_id, r]));
  } finally {
    stmt.finalize();
  }
}

function parseProjectEnvNames(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const names: string[] = [];
    for (const item of parsed) {
      if (item !== null && typeof item === 'object' && 'name' in item && typeof item.name === 'string') {
        names.push(item.name);
      }
    }
    return names;
  } catch {
    return [];
  }
}

export function queryProjects(
  db: Database,
  pricing: PricingService,
  summariesDbFiles: string[],
  filter?: StatsFilter,
): ProjectsResult {
  const { rows } = queryFilteredTurnRows(db, filter, summariesDbFiles);
  const metaMap = loadProjectMetaMap(db);
  const getResolution = createResolutionCache(pricing);

  const sessionProject = new Map<string, string>();
  const buckets = new Map<
    string,
    {
      id: string;
      name: string;
      source: ProjectRecord['source'];
      sessions: Set<string>;
      rootSessions: Set<string>;
      subagentSessions: Set<string>;
      turns: number;
      errorCount: number;
      nonZeroExitCount: number;
      tokens: TokenUsage;
      unattributedTokens: number;
      checkpointTokens: number;
      costMicros: number;
      unpricedTokens: TokenUsage;
      environments: Set<string>;
      lastEventAt: string | null;
    }
  >();

  const ensureBucket = (projectId: string, fallbackName: string) => {
    let bucket = buckets.get(projectId);
    if (!bucket) {
      const meta = metaMap.get(projectId);
      bucket = {
        id: projectId,
        name: meta?.name ?? fallbackName,
        source: meta?.source ?? 'unknown',
        sessions: new Set(),
        rootSessions: new Set(),
        subagentSessions: new Set(),
        turns: 0,
        errorCount: 0,
        nonZeroExitCount: 0,
        tokens: emptyTokens(),
        unattributedTokens: 0,
        checkpointTokens: 0,
        costMicros: 0,
        unpricedTokens: emptyTokens(),
        environments: new Set(meta ? parseProjectEnvNames(meta.environments_json) : []),
        lastEventAt: null,
      };
      buckets.set(projectId, bucket);
    }
    return bucket;
  };

  for (const row of rows) {
    const projectId = row.project_id || 'unknown';
    sessionProject.set(row.conversation_id, projectId);
    const bucket = ensureBucket(projectId, row.project_name || projectId);
    bucket.sessions.add(row.conversation_id);
    if (row.session_kind === 'root') bucket.rootSessions.add(row.conversation_id);
    else if (row.session_kind === 'subagent') bucket.subagentSessions.add(row.conversation_id);
    if (row.environment_name) bucket.environments.add(row.environment_name);
    bucket.turns += 1;
    addTokens(bucket.tokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);

    const turnTokens: TokenUsage = {
      input: row.input_tokens,
      cacheRead: row.cache_read_tokens,
      output: row.output_tokens,
    };
    const modelId = asModelId(row.model);
    const resolution = getResolution(row.model);
    bucket.costMicros += costForResolution(turnTokens, resolution);
    const sentinel = accumulateSentinelTokens(modelId, turnTokens);
    bucket.unattributedTokens += sentinel.unattributed;
    bucket.checkpointTokens += sentinel.checkpoint;
    if (!sentinel.isSentinel && resolution.status === 'unpriced') {
      addTokens(bucket.unpricedTokens, row.input_tokens, row.cache_read_tokens, row.output_tokens);
    }
    if (bucket.lastEventAt === null || row.created_at > bucket.lastEventAt) {
      bucket.lastEventAt = row.created_at;
    }
  }

  const errorRows = queryFilteredErrorRows(
    db,
    filter,
    summariesDbFiles,
    filter?.model && filter.model.length > 0 ? new Set(sessionProject.keys()) : undefined,
  );
  for (const err of errorRows) {
    const projectId = sessionProject.get(err.conversation_id);
    if (!projectId) continue;
    const bucket = buckets.get(projectId);
    if (!bucket) continue;
    if (err.category === 'exit_code') bucket.nonZeroExitCount += 1;
    else bucket.errorCount += 1;
  }

  const projects: ProjectSummaryRow[] = [...buckets.values()]
    .map((b) => {
      const prompt = b.tokens.input + b.tokens.cacheRead;
      return {
        id: b.id,
        name: b.name,
        source: b.source,
        sessions: b.sessions.size,
        rootSessions: b.rootSessions.size,
        subagentSessions: b.subagentSessions.size,
        turns: b.turns,
        errorCount: b.errorCount,
        nonZeroExitCount: b.nonZeroExitCount,
        tokens: b.tokens,
        unattributedTokens: b.unattributedTokens,
        checkpointTokens: b.checkpointTokens,
        cacheHitRate: prompt > 0 ? b.tokens.cacheRead / prompt : 0,
        costMicros: asUsdMicros(b.costMicros),
        unpricedTokens: b.unpricedTokens,
        environments: [...b.environments].sort(),
        lastEventAt: b.lastEventAt,
      };
    })
    .sort(
      (a, b) =>
        totalTokenCount(b.tokens) - totalTokenCount(a.tokens) ||
        b.costMicros - a.costMicros ||
        a.name.localeCompare(b.name),
    );

  return { projects, totalProjects: projects.length };
}

export function queryProjectDetail(
  db: Database,
  pricing: PricingService,
  summariesDbFiles: string[],
  projectId: string,
  filter?: StatsFilter,
): ProjectDetailResult | null {
  if (filter?.projectId && filter.projectId.length > 0 && !filter.projectId.includes(projectId)) {
    return null;
  }

  const scopedFilter: StatsFilter = { ...filter, projectId: [projectId] };
  const projectList = queryProjects(db, pricing, summariesDbFiles, scopedFilter);
  const project = projectList.projects.find((p) => p.id === projectId);
  if (!project) return null;

  const { rows } = queryFilteredTurnRows(db, scopedFilter, summariesDbFiles);
  const getResolution = createResolutionCache(pricing);
  const sessionIds = new Set(rows.map((r) => r.conversation_id));
  const errorRows = queryFilteredErrorRows(
    db,
    scopedFilter,
    summariesDbFiles,
    filter?.model && filter.model.length > 0 ? sessionIds : undefined,
  );
  const agg = buildDailyModelsTools(rows, errorRows, getResolution, filter?.tzOffsetMinutes);

  const envMap = new Map<
    string,
    { sessions: Set<string>; tokens: number; costMicros: number }
  >();
  const sessionAgg = aggregateTurnsBySession(rows, getResolution);

  for (const row of rows) {
    const envName = row.environment_name ?? 'default';
    let envEntry = envMap.get(envName);
    if (!envEntry) {
      envEntry = { sessions: new Set(), tokens: 0, costMicros: 0 };
      envMap.set(envName, envEntry);
    }
    const turnTokens: TokenUsage = {
      input: row.input_tokens,
      cacheRead: row.cache_read_tokens,
      output: row.output_tokens,
    };
    const resolution = getResolution(row.model);
    const turnCost = costForResolution(turnTokens, resolution);
    envEntry.sessions.add(row.conversation_id);
    envEntry.tokens += totalTokenCount(turnTokens);
    envEntry.costMicros += turnCost;
  }

  const ids = [...sessionAgg.keys()];
  let topSessions: SessionRecord[] = [];
  if (ids.length > 0) {
    const sessionRows = queryByIdsChunked<SessionDbRow>(
      db,
      ids,
      (placeholders) =>
        `SELECT ${SESSION_SELECT_COLUMNS}
         FROM sessions s
         WHERE s.conversation_id IN (${placeholders})`,
    );
    topSessions = sessionRows
      .map((row) => hydrateSessionRecord(row, sessionAgg.get(row.conversation_id)!))
      .sort(
        (a, b) =>
          totalTokenCount(b.tokens) - totalTokenCount(a.tokens) ||
          b.costMicros - a.costMicros ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 20);
  }

  const environments = [...envMap.entries()]
    .map(([name, entry]) => ({
      name,
      sessions: entry.sessions.size,
      tokens: entry.tokens,
      costMicros: asUsdMicros(entry.costMicros),
    }))
    .sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));

  return {
    project,
    daily: agg.daily,
    models: agg.models,
    tools: agg.tools,
    environments,
    topSessions,
  };
}
