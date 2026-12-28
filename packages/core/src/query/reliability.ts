import type { Database } from 'bun:sqlite';
import type { ErrorCategory, ReliabilityResult, StatsFilter } from '../types.ts';
import { SCHEMA_BOUNDARIES, localDayFromIso, queryByIdsChunked } from './filter.ts';
import {
  parseNumberArrayJson,
  queryFilteredErrorRows,
  queryFilteredTurnRows,
} from './rollup.ts';

function computePercentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((pct / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]!);
}

export function queryReliability(
  db: Database,
  summariesDbFiles: string[],
  filter?: StatsFilter,
): ReliabilityResult {
  const { rows: turnRows } = queryFilteredTurnRows(db, filter, summariesDbFiles);
  const sessionIds = new Set(turnRows.map((r) => r.conversation_id));
  const restrictBySession = Boolean(filter?.model && filter.model.length > 0);
  const errorRows = queryFilteredErrorRows(
    db,
    filter,
    summariesDbFiles,
    restrictBySession ? sessionIds : undefined,
  );

  let totalErrors = 0;
  let nonZeroExitCount = 0;
  const catMap = new Map<ErrorCategory, number>();
  const exitMap = new Map<number, { count: number; fieldCount: number; regexCount: number }>();
  const dailyMap = new Map<string, { errors: number; nonZeroExits: number }>();

  for (const err of errorRows) {
    const cat = err.category as ErrorCategory;
    catMap.set(cat, (catMap.get(cat) ?? 0) + 1);
    const isExit = cat === 'exit_code';
    if (isExit) {
      nonZeroExitCount += 1;
      if (err.exit_code !== null) {
        let entry = exitMap.get(err.exit_code);
        if (!entry) {
          entry = { count: 0, fieldCount: 0, regexCount: 0 };
          exitMap.set(err.exit_code, entry);
        }
        entry.count += 1;
        if (err.exit_code_source === 'field') entry.fieldCount += 1;
        else if (err.exit_code_source === 'regex') entry.regexCount += 1;
      }
    } else {
      totalErrors += 1;
    }

    if (err.created_at) {
      const day = localDayFromIso(err.created_at, filter?.tzOffsetMinutes);
      let dEntry = dailyMap.get(day);
      if (!dEntry) {
        dEntry = { errors: 0, nonZeroExits: 0 };
        dailyMap.set(day, dEntry);
      }
      if (isExit) dEntry.nonZeroExits += 1;
      else dEntry.errors += 1;
    }
  }

  const u2pLatencies: number[] = [];
  const stepLatencies: number[] = [];
  const activeSessionMs: number[] = [];
  let idleGapCount = 0;
  let truncatedEvents = 0;

  if (sessionIds.size > 0) {
    const sessionRows = queryByIdsChunked<{
      active_ms: number;
      idle_gap_count: number;
      truncated_count: number;
      u2p_latencies_json: string;
      step_latencies_json: string;
    }>(
      db,
      [...sessionIds],
      (placeholders) =>
        `SELECT active_ms, idle_gap_count, truncated_count, u2p_latencies_json, step_latencies_json
         FROM sessions
         WHERE conversation_id IN (${placeholders})`,
    );

    for (const s of sessionRows) {
      if (s.active_ms > 0) activeSessionMs.push(s.active_ms);
      idleGapCount += s.idle_gap_count;
      truncatedEvents += s.truncated_count;
      u2pLatencies.push(...parseNumberArrayJson(s.u2p_latencies_json));
      stepLatencies.push(...parseNumberArrayJson(s.step_latencies_json));
    }
  }

  const daemonStmt = db.prepare(
    `SELECT version, COUNT(*) AS count, MAX(observed_at) AS last_seen_at
     FROM daemon_versions
     WHERE source_kind = 'hub'
     GROUP BY version
     ORDER BY last_seen_at DESC, version DESC`,
  );
  const crashStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM daemon_versions WHERE source_kind = 'crash'",
  );
  let daemonVersions: ReliabilityResult['daemonVersions'];
  let crashCount: number;
  try {
    daemonVersions = (
      daemonStmt.all() as Array<{ version: string; count: number; last_seen_at: string }>
    ).map((r) => ({ version: r.version, count: r.count, lastSeenAt: r.last_seen_at }));
    crashCount = ((crashStmt.get() as { count: number } | null)?.count) ?? 0;
  } finally {
    daemonStmt.finalize();
    crashStmt.finalize();
  }

  return {
    totalErrors,
    nonZeroExitCount,
    errorsByCategory: [...catMap.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    exitCodes: [...exitMap.entries()]
      .map(([code, entry]) => ({ code, ...entry }))
      .sort((a, b) => b.count - a.count || a.code - b.code),
    errorDaily: [...dailyMap.entries()]
      .map(([day, entry]) => ({ day, ...entry }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    latency: {
      userToPlannerP50Ms: computePercentile(u2pLatencies, 50),
      userToPlannerP95Ms: computePercentile(u2pLatencies, 95),
      stepP50Ms: computePercentile(stepLatencies, 50),
      stepP95Ms: computePercentile(stepLatencies, 95),
      medianActiveSessionMs: computePercentile(activeSessionMs, 50),
      p95ActiveSessionMs: computePercentile(activeSessionMs, 95),
      idleGapCount,
    },
    truncatedEvents,
    daemonVersions,
    crashCount,
    schemaBoundaries: SCHEMA_BOUNDARIES,
  };
}
