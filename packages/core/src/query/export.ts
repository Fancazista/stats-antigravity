import type { Database } from 'bun:sqlite';
import type { PricingService } from '../pricing/service.ts';
import type {
  ExportFormat,
  ExportResult,
  ExportScope,
  StatsFilter,
} from '../types.ts';
import { queryOverview } from './overview.ts';
import { queryProjects } from './projects.ts';
import { queryReliability } from './reliability.ts';
import { queryTelemetry } from './telemetry.ts';

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');
}

export function buildExportReport(
  db: Database,
  pricing: PricingService,
  summariesDbFiles: string[],
  opts: { format: ExportFormat; scope: ExportScope; filter?: StatsFilter },
  indexedAt: string,
  indexDurationMs: number,
): ExportResult {
  const filename = `stats-antigravity-${opts.scope}.${opts.format}`;
  const mimeType = opts.format === 'json' ? 'application/json' : 'text/csv';

  let jsonPayload: unknown;
  let csvContent = '';

  switch (opts.scope) {
    case 'overview': {
      const ov = queryOverview(db, pricing, summariesDbFiles, opts.filter, indexedAt, indexDurationMs);
      jsonPayload = {
        scope: 'overview',
        totalSessions: ov.totalSessions,
        totalTurns: ov.totalTurns,
        totalErrors: ov.totalErrors,
        nonZeroExitCount: ov.nonZeroExitCount,
        activeMs: ov.activeMs,
        tokens: ov.tokens,
        unattributedTokens: ov.unattributedTokens,
        checkpointTokens: ov.checkpointTokens,
        thinkingChars: ov.thinkingChars,
        mediaCount: ov.mediaCount,
        cacheHitRate: ov.cacheHitRate,
        cost: ov.cost,
        dateRange: ov.dateRange,
        activeDayStreak: ov.activeDayStreak,
        surfaces: ov.surfaces,
        schemaBoundaries: ov.schemaBoundaries,
      };
      if (opts.format === 'csv') {
        csvContent = toCsv(
          ['section', 'key', 'value'],
          [
            ['summary', 'total_sessions', ov.totalSessions],
            ['summary', 'total_turns', ov.totalTurns],
            ['summary', 'total_errors', ov.totalErrors],
            ['summary', 'non_zero_exit_count', ov.nonZeroExitCount],
            ['summary', 'active_ms', ov.activeMs],
            ['summary', 'input_tokens', ov.tokens.input],
            ['summary', 'cache_read_tokens', ov.tokens.cacheRead],
            ['summary', 'output_tokens', ov.tokens.output],
            ['summary', 'unattributed_tokens', ov.unattributedTokens],
            ['summary', 'checkpoint_tokens', ov.checkpointTokens],
            ['summary', 'thinking_chars', ov.thinkingChars],
            ['summary', 'media_count', ov.mediaCount],
            ['summary', 'cache_hit_rate', ov.cacheHitRate],
            ['summary', 'priced_usd_micros', ov.cost.pricedUsdMicros],
            ['summary', 'cache_usd_saved_micros', ov.cost.cacheUsdSavedMicros],
            ['summary', 'active_day_streak', ov.activeDayStreak],
            ['summary', 'date_from', ov.dateRange.from],
            ['summary', 'date_to', ov.dateRange.to],
            ...ov.surfaces.map((s) => ['surface', `${s.surface}_turns`, s.turns]),
          ],
        );
      }
      break;
    }
    case 'projects': {
      const res = queryProjects(db, pricing, summariesDbFiles, opts.filter);
      jsonPayload = res;
      if (opts.format === 'csv') {
        csvContent = toCsv(
          [
            'id',
            'name',
            'source',
            'sessions',
            'root_sessions',
            'subagent_sessions',
            'turns',
            'error_count',
            'non_zero_exit_count',
            'input_tokens',
            'cache_read_tokens',
            'output_tokens',
            'unattributed_tokens',
            'checkpoint_tokens',
            'cache_hit_rate',
            'cost_micros',
            'last_event_at',
          ],
          res.projects.map((p) => [
            p.id,
            p.name,
            p.source,
            p.sessions,
            p.rootSessions,
            p.subagentSessions,
            p.turns,
            p.errorCount,
            p.nonZeroExitCount,
            p.tokens.input,
            p.tokens.cacheRead,
            p.tokens.output,
            p.unattributedTokens,
            p.checkpointTokens,
            p.cacheHitRate,
            p.costMicros,
            p.lastEventAt,
          ]),
        );
      }
      break;
    }
    case 'models': {
      const ov = queryOverview(db, pricing, summariesDbFiles, opts.filter, indexedAt, indexDurationMs);
      jsonPayload = { models: ov.models };
      if (opts.format === 'csv') {
        csvContent = toCsv(
          [
            'model',
            'turns',
            'input_tokens',
            'cache_read_tokens',
            'output_tokens',
            'cost_micros',
            'resolution_status',
            'price_source',
          ],
          ov.models.map((m) => [
            m.model,
            m.turns,
            m.tokens.input,
            m.tokens.cacheRead,
            m.tokens.output,
            m.costMicros,
            m.resolution.status,
            m.resolution.status === 'unpriced' ? '' : m.resolution.price.source,
          ]),
        );
      }
      break;
    }
    case 'daily': {
      const ov = queryOverview(db, pricing, summariesDbFiles, opts.filter, indexedAt, indexDurationMs);
      jsonPayload = { daily: ov.daily };
      if (opts.format === 'csv') {
        csvContent = toCsv(
          [
            'day',
            'sessions',
            'turns',
            'input_tokens',
            'cache_read_tokens',
            'output_tokens',
            'cost_micros',
            'errors',
            'non_zero_exits',
          ],
          ov.daily.map((d) => [
            d.day,
            d.sessions,
            d.turns,
            d.tokens.input,
            d.tokens.cacheRead,
            d.tokens.output,
            d.costMicros,
            d.errors,
            d.nonZeroExits,
          ]),
        );
      }
      break;
    }
    case 'telemetry': {
      const tel = queryTelemetry(db, summariesDbFiles, opts.filter);
      jsonPayload = tel;
      if (opts.format === 'csv') {
        csvContent = toCsv(
          ['section', 'key', 'value'],
          [
            ['summary', 'bypass_sandbox_count', tel.bypassSandboxCount],
            ['summary', 'daemon_command_count', tel.daemonCommandCount],
            ['summary', 'avg_tools_per_turn', tel.avgToolsPerTurn],
            ['summary', 'parallel_turn_count', tel.parallelTurnCount],
            ...tel.mcpServers.map((s) => ['mcp_server', s.server, s.calls]),
            ...tel.commandExecutables.map((c) => ['command_exec', c.exec, c.calls]),
            ...tel.fileExtensions.map((e) => ['file_ext', e.ext, e.total]),
            ...tel.skillsRead.map((sk) => ['skill', sk.skill, sk.reads]),
            ...tel.subagentSpawns.map((sp) => [
              'subagent_spawn',
              `${sp.typeName}:${sp.model}`,
              sp.count,
            ]),
            ...tel.mediaByType.map((m) => ['media', m.mimeType, m.count]),
          ],
        );
      }
      break;
    }
    case 'reliability': {
      const rel = queryReliability(db, summariesDbFiles, opts.filter);
      jsonPayload = rel;
      if (opts.format === 'csv') {
        csvContent = toCsv(
          ['section', 'key', 'value'],
          [
            ['summary', 'total_errors', rel.totalErrors],
            ['summary', 'non_zero_exit_count', rel.nonZeroExitCount],
            ['summary', 'truncated_events', rel.truncatedEvents],
            ['summary', 'crash_count', rel.crashCount],
            ['latency', 'user_to_planner_p50_ms', rel.latency.userToPlannerP50Ms],
            ['latency', 'user_to_planner_p95_ms', rel.latency.userToPlannerP95Ms],
            ['latency', 'step_p50_ms', rel.latency.stepP50Ms],
            ['latency', 'step_p95_ms', rel.latency.stepP95Ms],
            ['latency', 'median_active_session_ms', rel.latency.medianActiveSessionMs],
            ['latency', 'p95_active_session_ms', rel.latency.p95ActiveSessionMs],
            ['latency', 'idle_gap_count', rel.latency.idleGapCount],
            ...rel.errorsByCategory.map((e) => ['error_category', e.category, e.count]),
            ...rel.exitCodes.map((e) => ['exit_code', String(e.code), e.count]),
            ...rel.daemonVersions.map((v) => ['daemon_version', v.version, v.count]),
          ],
        );
      }
      break;
    }
    default: {
      const exhaustive: never = opts.scope;
      return exhaustive;
    }
  }

  return {
    format: opts.format,
    scope: opts.scope,
    filename,
    mimeType,
    content: opts.format === 'json' ? JSON.stringify(jsonPayload, null, 2) : csvContent,
  };
}
