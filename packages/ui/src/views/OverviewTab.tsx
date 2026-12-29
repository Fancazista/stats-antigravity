import { useMemo, useState } from 'react';
import type { ModelId, OverviewResult } from '@stats-antigravity/core/types';
import {
  formatCount,
  formatPercent,
  formatTokens,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  surfaceColor,
  surfaceLabel,
  totalTokens,
} from '../format';
import { ActivityHeatmap } from '../charts/ActivityHeatmap';
import { buildToolBarRows } from '../charts/barRows';
import type { ChartMetric } from '../charts/chartUtils';
import { DailyChart, type DailySeriesMode } from '../charts/DailyChart';
import { HorizontalBars } from '../charts/HorizontalBars';
import { modelLineColor } from '../charts/ModelAreaChart';
import { CloseIcon } from '../components/Icons';
import { MetricToggle } from '../components/MetricToggle';

const DAILY_METRIC_OPTIONS = [
  { id: 'cost', label: 'Cost' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'turns', label: 'Turns' },
] as const;

export function OverviewTab({
  overview,
  loading,
  totalTok,
  unpricedTok,
  realUnpricedModels,
  selectedModel,
  onToggleModel,
  hasActiveFilters,
  onClearFilters,
  onOpenPricing,
}: {
  overview: OverviewResult | null;
  loading: boolean;
  totalTok: number;
  unpricedTok: number;
  realUnpricedModels: ModelId[];
  selectedModel: string;
  onToggleModel: (m: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onOpenPricing: () => void;
}) {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('cost');
  const [seriesMode, setSeriesMode] = useState<DailySeriesMode>('models');
  const [hoveredModel, setHoveredModel] = useState<string | null>(null);
  const [showAllModels, setShowAllModels] = useState(false);
  const [showAllTools, setShowAllTools] = useState(false);

  const rankedModels = useMemo(() => {
    if (!overview) return [];
    const real = overview.models.filter((m) => !isSentinelModel(m.model));
    return [...real].sort((a, b) => {
      switch (chartMetric) {
        case 'cost':
          return b.costMicros - a.costMicros || totalTokens(b.tokens) - totalTokens(a.tokens);
        case 'tokens':
          return totalTokens(b.tokens) - totalTokens(a.tokens) || b.costMicros - a.costMicros;
        case 'turns':
          return b.turns - a.turns || totalTokens(b.tokens) - totalTokens(a.tokens);
        case 'sessions':
          return b.sessions - a.sessions || totalTokens(b.tokens) - totalTokens(a.tokens);
        default: {
          const _exhaustive: never = chartMetric;
          return _exhaustive;
        }
      }
    });
  }, [overview, chartMetric]);

  const modelSeries = useMemo(
    () =>
      rankedModels.slice(0, 6).map((m, i) => ({
        model: m.model,
        color: modelLineColor(i),
      })),
    [rankedModels],
  );

  const modelColorMap = useMemo(() => {
    const map = new Map<string, string>();
    rankedModels.forEach((m, i) => map.set(m.model, modelLineColor(i)));
    return map;
  }, [rankedModels]);

  if (loading && !overview) {
    return (
      <div className="section-stack">
        <div className="kpi-strip">
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
        </div>
        <div className="skeleton" style={{ height: 340 }} />
        <div className="two-col">
          <div className="skeleton" style={{ height: 180 }} />
          <div className="skeleton" style={{ height: 180 }} />
        </div>
      </div>
    );
  }

  if (!overview || overview.totalSessions === 0) {
    return (
      <div className="empty-state">
        <h3 className="empty-title">No data</h3>
        <p className="empty-desc">
          {hasActiveFilters ? 'No sessions match these filters.' : 'No sessions indexed yet.'}
        </p>
        {hasActiveFilters && (
          <button type="button" className="btn btn-primary" onClick={onClearFilters}>
            Clear filters
          </button>
        )}
      </div>
    );
  }

  const inputPct = totalTok > 0 ? (overview.tokens.input / totalTok) * 100 : 0;
  const cachePct = totalTok > 0 ? (overview.tokens.cacheRead / totalTok) * 100 : 0;
  const outputPct = totalTok > 0 ? (overview.tokens.output / totalTok) * 100 : 0;

  const modelCap = Math.min(rankedModels.length, 12);
  const visibleModels = rankedModels.slice(0, showAllModels ? 12 : 6);
  const toolCap = Math.min(overview.tools.length, 12);
  const toolRows = buildToolBarRows(overview.tools, showAllTools ? 12 : 5);

  const totalSurfaceTok = overview.surfaces.reduce((acc, s) => acc + totalTokens(s.tokens), 0);
  const totalSurfaceCost = overview.surfaces.reduce((acc, s) => acc + s.costMicros, 0);
  const totalSurfaceTurns = overview.surfaces.reduce((acc, s) => acc + s.turns, 0);

  const excludedParts: string[] = [];
  if (overview.unattributedTokens > 0) {
    excludedParts.push(`unattributed ${formatTokens(overview.unattributedTokens)}`);
  }
  if (overview.checkpointTokens > 0) {
    excludedParts.push(`checkpoints ${formatTokens(overview.checkpointTokens)}`);
  }

  const totalRealCost = overview.cost.pricedUsdMicros;
  const totalRealTokens = rankedModels.reduce((acc, m) => acc + totalTokens(m.tokens), 0);
  const totalRealTurns = rankedModels.reduce((acc, m) => acc + m.turns, 0);
  const activeHighlight = hoveredModel || selectedModel || null;

  return (
    <div className="section-stack" style={{ opacity: loading ? 0.72 : 1 }}>
      {realUnpricedModels.length > 0 && (
        <div className="banner banner-warning">
          <div className="banner-body">
            <span>
              <strong>
                {realUnpricedModels.length} unpriced{' '}
                {realUnpricedModels.length === 1 ? 'model' : 'models'}
              </strong>{' '}
              ({formatTokens(unpricedTok)} tokens excluded from cost),{' '}
              <span className="mono">{realUnpricedModels.join(', ')}</span>
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onOpenPricing}>
            Set prices
          </button>
        </div>
      )}

      <div className="kpi-strip">
        <div className="kpi-cell is-focal">
          <span className="kpi-label">API cost</span>
          <span className="kpi-value num">{formatUsdMicros(overview.cost.pricedUsdMicros)}</span>
          <span className="kpi-sub">If billed at API rates</span>
        </div>

        <div
          className="kpi-cell"
          title={excludedParts.length > 0 ? `Excluded ${excludedParts.join(', ')}` : undefined}
        >
          <span className="kpi-label">Total tokens</span>
          <span className="kpi-value num">{formatTokens(totalTok)}</span>
          <div className="token-split-bar" aria-hidden="true">
            <div style={{ width: `${cachePct}%`, background: 'var(--chart-cache)' }} />
            <div style={{ width: `${inputPct}%`, background: 'var(--chart-input)' }} />
            <div style={{ width: `${outputPct}%`, background: 'var(--chart-output)' }} />
          </div>
          <span className="kpi-sub num">
            Cache {formatTokens(overview.tokens.cacheRead)} · In {formatTokens(overview.tokens.input)}{' '}
            · Out {formatTokens(overview.tokens.output)}
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Cache hit rate</span>
          <span className="kpi-value num">{formatPercent(overview.cacheHitRate)}</span>
          <span className="kpi-sub num">
            {formatUsdMicros(overview.cost.cacheUsdSavedMicros)} saved
          </span>
        </div>

        <div className="kpi-cell">
          <span className="kpi-label">Sessions</span>
          <span className="kpi-value num">{formatCount(overview.totalSessions)}</span>
          <span className="kpi-sub num">
            <span>{formatCount(overview.totalTurns)} turns</span>
            {overview.subagentSessions > 0 && (
              <span>· {formatCount(overview.subagentSessions)} subagents</span>
            )}
            {overview.totalErrors > 0 && (
              <span className="err-text">· {formatCount(overview.totalErrors)} errors</span>
            )}
          </span>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Daily activity</h3>
          <MetricToggle
            value={chartMetric}
            onChange={setChartMetric}
            ariaLabel="Daily activity metric"
            options={DAILY_METRIC_OPTIONS}
          />
        </div>

        <DailyChart
          data={overview.daily}
          metric={chartMetric}
          dailyByModel={overview.dailyByModel}
          modelSeries={modelSeries}
          highlightedModel={activeHighlight}
          seriesMode={seriesMode}
          onSeriesModeChange={setSeriesMode}
          schemaBoundaries={overview.schemaBoundaries}
        />

        {rankedModels.length > 0 && (
          <div className="chart-model-list">
            {visibleModels.map((m, idx) => {
              const tok = totalTokens(m.tokens);
              const dotColor = modelColorMap.get(m.model) ?? 'var(--chart-unknown)';
              const hasCurve = idx < 6;
              const isSelected = selectedModel === m.model;
              const isDim = activeHighlight !== null && activeHighlight !== m.model;

              const primaryValue =
                chartMetric === 'cost'
                  ? m.resolution.status === 'unpriced'
                    ? 'Unpriced'
                    : formatUsdMicros(m.costMicros)
                  : chartMetric === 'tokens'
                    ? formatTokens(tok)
                    : chartMetric === 'turns'
                      ? formatCount(m.turns)
                      : formatCount(m.sessions);

              const shareText =
                chartMetric === 'cost' && totalRealCost > 0
                  ? `${((m.costMicros / totalRealCost) * 100).toFixed(1)}% of cost`
                  : chartMetric === 'tokens' && totalRealTokens > 0
                    ? `${((tok / totalRealTokens) * 100).toFixed(1)}% of tokens`
                    : chartMetric === 'turns' && totalRealTurns > 0
                      ? `${((m.turns / totalRealTurns) * 100).toFixed(1)}% of turns`
                      : null;

              const secondaryValue =
                chartMetric === 'cost'
                  ? formatTokens(tok)
                  : formatUsdMicros(m.costMicros);

              return (
                <button
                  key={m.model}
                  type="button"
                  className={`model-clean-row ${isSelected ? 'is-selected' : ''} ${isDim ? 'is-dim' : ''}`}
                  onMouseEnter={hasCurve ? () => setHoveredModel(m.model) : undefined}
                  onMouseLeave={hasCurve ? () => setHoveredModel(null) : undefined}
                  onClick={() => onToggleModel(m.model)}
                  title={`${m.model} (${isSelected ? 'click to clear filter' : 'click to filter'})`}
                >
                  <div className="model-clean-left">
                    <div className="model-clean-title">
                      <span
                        className="model-clean-dot"
                        style={{ background: dotColor }}
                        aria-hidden="true"
                      />
                      <span>{modelDisplayName(m.model)}</span>
                      {m.resolution.status === 'unpriced' && (
                        <span className="badge badge-unpriced">unpriced</span>
                      )}
                    </div>
                    <div className="model-clean-meta num">
                      {shareText ? `${shareText} · ` : ''}
                      {formatCount(m.sessions)} {m.sessions === 1 ? 'session' : 'sessions'} ·{' '}
                      {secondaryValue}
                    </div>
                  </div>
                  <div className="model-clean-right">
                    <span className="model-clean-value num">{primaryValue}</span>
                    {isSelected && <CloseIcon />}
                  </div>
                </button>
              );
            })}
            {rankedModels.length > 6 && (
              <div>
                <button
                  type="button"
                  className="card-link-btn"
                  onClick={() => setShowAllModels((prev) => !prev)}
                >
                  {showAllModels ? 'Show top 6' : `Show all ${modelCap}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Sources</h3>
            <span className="card-subtitle num">
              {chartMetric === 'cost'
                ? formatUsdMicros(totalSurfaceCost)
                : chartMetric === 'turns'
                  ? `${formatCount(totalSurfaceTurns)} turns`
                  : formatTokens(totalSurfaceTok)}
            </span>
          </div>
          <div className="surface-strip">
            <div className="surface-stacked-bar" aria-hidden="true">
              {overview.surfaces.map((s) => {
                const tok = totalTokens(s.tokens);
                const val =
                  chartMetric === 'cost'
                    ? s.costMicros
                    : chartMetric === 'turns'
                      ? s.turns
                      : chartMetric === 'sessions'
                        ? s.sessions
                        : tok;
                const total =
                  chartMetric === 'cost'
                    ? totalSurfaceCost
                    : chartMetric === 'turns'
                      ? totalSurfaceTurns
                      : chartMetric === 'sessions'
                        ? overview.totalSessions
                        : totalSurfaceTok;
                const pct = total > 0 ? (val / total) * 100 : 0;
                if (pct <= 0) return null;
                return (
                  <div
                    key={s.surface}
                    title={`${surfaceLabel(s.surface)}, ${pct.toFixed(1)}%`}
                    style={{ width: `${pct}%`, background: surfaceColor(s.surface) }}
                  />
                );
              })}
            </div>
            <div className="surface-clean-rows">
              {overview.surfaces.map((s) => {
                const tok = totalTokens(s.tokens);
                const val =
                  chartMetric === 'cost'
                    ? s.costMicros
                    : chartMetric === 'turns'
                      ? s.turns
                      : chartMetric === 'sessions'
                        ? s.sessions
                        : tok;
                const total =
                  chartMetric === 'cost'
                    ? totalSurfaceCost
                    : chartMetric === 'turns'
                      ? totalSurfaceTurns
                      : chartMetric === 'sessions'
                        ? overview.totalSessions
                        : totalSurfaceTok;
                const share = total > 0 ? `${((val / total) * 100).toFixed(0)}%` : '0%';
                const activeValue =
                  chartMetric === 'cost'
                    ? formatUsdMicros(s.costMicros)
                    : chartMetric === 'turns'
                      ? `${formatCount(s.turns)} turns`
                      : chartMetric === 'sessions'
                        ? `${formatCount(s.sessions)} sessions`
                        : formatTokens(tok);
                return (
                  <div key={s.surface} className="surface-clean-row">
                    <span className="legend-item">
                      <span
                        className="model-clean-dot"
                        style={{ background: surfaceColor(s.surface) }}
                      />
                      <span>{surfaceLabel(s.surface)}</span>
                    </span>
                    <span className="card-subtitle num">
                      {share} · {formatCount(s.sessions)} {s.sessions === 1 ? 'session' : 'sessions'} ·{' '}
                      <strong style={{ color: 'var(--color-text-primary, var(--fb-text-primary))' }}>
                        {activeValue}
                      </strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Top tools</h3>
            <span className="card-subtitle">Calls</span>
          </div>
          <HorizontalBars rows={toolRows} emptyText="No tool calls." />
          {overview.tools.length > 5 && (
            <button
              type="button"
              className="card-link-btn"
              onClick={() => setShowAllTools((prev) => !prev)}
            >
              {showAllTools ? 'Show top 5' : `Show all ${toolCap}`}
            </button>
          )}
        </div>
      </div>

      <ActivityHeatmap cells={overview.heatmap} activeDayStreak={overview.activeDayStreak} />
    </div>
  );
}
