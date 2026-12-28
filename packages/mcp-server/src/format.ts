import type { OverviewResult } from '@stats-antigravity/core';
import { formatCount, totalTokens } from '@stats-antigravity/core/shared';

const MAX_TRAJECTORY_BYTES = 900 * 1024;

function formatUsd(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(2)}`;
}

export { formatCount };

export function formatOverviewSummary(overview: OverviewResult): string {
  const total = totalTokens(overview.tokens);
  const hitPct = (overview.cacheHitRate * 100).toFixed(1);
  const range =
    overview.dateRange.from && overview.dateRange.to
      ? `${overview.dateRange.from} to ${overview.dateRange.to}`
      : 'no dated events';
  const unpricedCount = overview.cost.unpricedModels.length;
  const cacheSaved =
    overview.cost.cacheUsdSavedMicros > 0
      ? `, cache saved ${formatUsd(overview.cost.cacheUsdSavedMicros)}`
      : '';
  const lines = [
    `Stats (${range}): ${formatCount(overview.totalSessions)} sessions, ${formatCount(overview.totalTurns)} turns, ${formatCount(overview.totalErrors)} errors, ${formatCount(overview.nonZeroExitCount)} non-zero exits.`,
    `Tokens: ${formatCount(total)} total (input ${formatCount(overview.tokens.input)}, cache ${formatCount(overview.tokens.cacheRead)}, output ${formatCount(overview.tokens.output)}, cache hit ${hitPct}%).`,
    `Estimated API cost ${formatUsd(overview.cost.pricedUsdMicros)}${cacheSaved}${unpricedCount > 0 ? ` (${unpricedCount} unpriced model${unpricedCount === 1 ? '' : 's'})` : ''}.`,
  ];
  return lines.join('\n');
}

export function compactOverviewForTrajectory(overview: OverviewResult): OverviewResult {
  if (Buffer.byteLength(JSON.stringify(overview), 'utf8') <= MAX_TRAJECTORY_BYTES) {
    return overview;
  }
  const compacted: OverviewResult = {
    ...overview,
    daily: overview.daily.slice(-180),
    tools: overview.tools.slice(0, 100),
    models: overview.models.slice(0, 100),
    heatmap: overview.heatmap.slice(0, 168),
    availableProjects: overview.availableProjects.slice(0, 200),
  };
  if (Buffer.byteLength(JSON.stringify(compacted), 'utf8') <= MAX_TRAJECTORY_BYTES) {
    return compacted;
  }
  const tight: OverviewResult = {
    ...compacted,
    daily: compacted.daily.slice(-60),
    tools: compacted.tools.slice(0, 40),
    models: compacted.models.slice(0, 40),
    availableModels: compacted.availableModels.slice(0, 50),
    availableProjects: compacted.availableProjects
      .slice(0, 50)
      .map((p) => (p.name.length > 80 ? { id: p.id, name: p.name.slice(0, 80) } : p)),
    pricingStatus: {
      ...compacted.pricingStatus,
      models: compacted.pricingStatus.models.slice(0, 50),
    },
  };
  if (Buffer.byteLength(JSON.stringify(tight), 'utf8') <= MAX_TRAJECTORY_BYTES) {
    return tight;
  }
  return {
    ...tight,
    heatmap: [],
    availableProjects: [],
  };
}
