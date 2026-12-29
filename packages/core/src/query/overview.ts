import type { Database } from 'bun:sqlite';
import type { PricingService } from '../pricing/service.ts';
import {
  asModelId,
  asUsdMicros,
  type ModelId,
  type OverviewResult,
  type PricingStatus,
  type SessionSurface,
  type StatsFilter,
} from '../types.ts';
import { SCHEMA_BOUNDARIES, queryByIdsChunked } from './filter.ts';
import {
  buildDailyModelsTools,
  buildHeatmapFromTurns,
  computeActiveDayStreak,
  createResolutionCache,
  queryFilteredErrorRows,
  queryFilteredTurnRows,
} from './rollup.ts';

function sumActiveMs(db: Database, sessionIds: Set<string>): number {
  if (sessionIds.size === 0) return 0;
  const rows = queryByIdsChunked<{ total_active_ms: number }>(
    db,
    [...sessionIds],
    (placeholders) =>
      `SELECT COALESCE(SUM(active_ms), 0) AS total_active_ms
       FROM sessions
       WHERE conversation_id IN (${placeholders})`,
  );
  return rows.reduce((sum, r) => sum + r.total_active_ms, 0);
}

export function buildPricingStatus(db: Database, pricing: PricingService): PricingStatus {
  const stmt = db.prepare(
    'SELECT model, COUNT(*) as turns FROM turn_events GROUP BY model ORDER BY turns DESC, model ASC',
  );
  let rows: Array<{ model: string; turns: number }>;
  try {
    rows = stmt.all() as Array<{ model: string; turns: number }>;
  } finally {
    stmt.finalize();
  }

  const models = rows.map((row) => {
    const model = asModelId(row.model);
    return {
      model,
      turns: row.turns,
      resolution: pricing.resolve(model),
    };
  });

  const meta = pricing.getMeta();
  return {
    models,
    catalogSize: meta.catalogSize,
    lastAttemptAt: meta.lastAttemptAt,
    lastSuccessAt: meta.lastSuccessAt,
    lastSource: meta.lastSource,
    lastError: meta.lastError,
    ttlHours: meta.ttlHours,
    isStale: meta.isStale,
  };
}

export function queryOverview(
  db: Database,
  pricing: PricingService,
  summariesDbFiles: string[],
  filter: StatsFilter | undefined,
  indexedAt: string,
  indexDurationMs: number,
): OverviewResult {
  const { rows } = queryFilteredTurnRows(db, filter, summariesDbFiles);
  const getResolution = createResolutionCache(pricing);

  const sessionSet = new Set(rows.map((r) => r.conversation_id));
  const restrictErrorsBySession = Boolean(filter?.model && filter.model.length > 0);
  const errorRows = queryFilteredErrorRows(
    db,
    filter,
    summariesDbFiles,
    restrictErrorsBySession ? sessionSet : undefined,
  );

  const agg = buildDailyModelsTools(rows, errorRows, getResolution, filter?.tzOffsetMinutes);
  const promptTotal = agg.tokens.input + agg.tokens.cacheRead;
  const cacheHitRate = promptTotal > 0 ? agg.tokens.cacheRead / promptTotal : 0;
  const heatmap = buildHeatmapFromTurns(rows, filter?.tzOffsetMinutes);
  const activeDayStreak = computeActiveDayStreak(
    agg.daily.filter((d) => d.turns > 0).map((d) => d.day),
  );
  const activeMs = sumActiveMs(db, agg.sessionSet);

  const modelsStmt = db.prepare('SELECT DISTINCT model FROM turn_events ORDER BY model ASC');
  const projectsStmt = db.prepare(
    "SELECT project_id, MAX(project_name) AS project_name FROM sessions WHERE project_id IS NOT NULL AND project_id != '' GROUP BY project_id ORDER BY project_name ASC, project_id ASC",
  );
  const surfacesStmt = db.prepare('SELECT DISTINCT surface FROM sessions ORDER BY surface ASC');

  let availableModels: ModelId[];
  let availableProjects: Array<{ id: string; name: string }>;
  let availableSurfaces: SessionSurface[];
  try {
    availableModels = (modelsStmt.all() as Array<{ model: string }>).map((r) => asModelId(r.model));
    availableProjects = (
      projectsStmt.all() as Array<{ project_id: string; project_name: string }>
    ).map((r) => ({ id: r.project_id, name: r.project_name }));
    availableSurfaces = (surfacesStmt.all() as Array<{ surface: SessionSurface }>).map(
      (r) => r.surface,
    );
  } finally {
    modelsStmt.finalize();
    projectsStmt.finalize();
    surfacesStmt.finalize();
  }

  return {
    totalSessions: agg.sessionSet.size,
    subagentSessions: agg.subagentSessionSet.size,
    totalTurns: rows.length,
    totalErrors: agg.totalErrors,
    nonZeroExitCount: agg.nonZeroExitCount,
    activeMs,
    unattributedTokens: agg.unattributedTokens,
    checkpointTokens: agg.checkpointTokens,
    thinkingChars: agg.thinkingChars,
    mediaCount: agg.mediaCount,
    tokens: agg.tokens,
    cacheHitRate,
    cost: {
      pricedUsdMicros: asUsdMicros(agg.pricedUsdMicros),
      cacheUsdSavedMicros: asUsdMicros(agg.cacheUsdSavedMicros),
      unpricedTokens: agg.unpricedTokens,
      unpricedModels: agg.unpricedModels,
      unattributedTokens: agg.unattributedTokens,
      checkpointTokens: agg.checkpointTokens,
    },
    dateRange: { from: agg.minDay, to: agg.maxDay },
    daily: agg.daily,
    dailyByModel: agg.dailyByModel,
    models: agg.models,
    tools: agg.tools,
    surfaces: agg.surfaces,
    heatmap,
    activeDayStreak,
    schemaBoundaries: SCHEMA_BOUNDARIES,
    availableModels,
    availableProjects,
    availableSurfaces,
    pricingStatus: buildPricingStatus(db, pricing),
    indexedAt,
    indexDurationMs,
  };
}
