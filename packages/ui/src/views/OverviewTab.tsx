import type { ModelId, OverviewResult } from '@stats-antigravity/core/types';
import {
  formatCount,
  formatDuration,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  formatUsdMicros,
  surfaceColor,
  surfaceLabel,
  totalTokens,
} from '../format';
import { ActivityHeatmap } from '../charts/ActivityHeatmap';
import { buildModelBarRows, buildToolBarRows } from '../charts/barRows';
import type { ChartMetric } from '../charts/chartUtils';
import { DailyChart } from '../charts/DailyChart';
import { HorizontalBars } from '../charts/HorizontalBars';
import { MetricToggle } from '../components/MetricToggle';

export function OverviewTab({
  overview,
  loading,
  totalTok,
  unpricedTok,
  realUnpricedModels,
  chartMetric,
  onChartMetricChange,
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
  chartMetric: ChartMetric;
  onChartMetricChange: (m: ChartMetric) => void;
  selectedModel: string;
  onToggleModel: (m: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onOpenPricing: () => void;
}) {
  if (loading && !overview) {
    return (
      <div className="section-stack">
        <div className="kpi-grid">
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
          <div className="skeleton" style={{ height: 92 }} />
        </div>
        <div className="skeleton" style={{ height: 260 }} />
        <div className="two-col">
          <div className="skeleton" style={{ height: 200 }} />
          <div className="skeleton" style={{ height: 200 }} />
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

  const modelRows = buildModelBarRows(overview.models, {
    limit: 12,
    selectedModel,
    onToggleModel,
  });

  const toolRows = buildToolBarRows(overview.tools, 12);

  const totalSurfaceTok = overview.surfaces.reduce((acc, s) => acc + totalTokens(s.tokens), 0);
  const excludedParts: string[] = [];
  if (overview.unattributedTokens > 0) {
    excludedParts.push(`unattributed ${formatTokens(overview.unattributedTokens)}`);
  }
  if (overview.checkpointTokens > 0) {
    excludedParts.push(`checkpoints ${formatTokens(overview.checkpointTokens)}`);
  }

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

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Total tokens</span>
          <span className="kpi-value num">{formatTokens(totalTok)}</span>
          <div className="token-split-bar" aria-hidden="true">
            <div style={{ width: `${cachePct}%`, background: 'var(--chart-cache)' }} />
            <div style={{ width: `${inputPct}%`, background: 'var(--chart-input)' }} />
            <div style={{ width: `${outputPct}%`, background: 'var(--chart-output)' }} />
          </div>
          <span className="kpi-sub num">
            Input {formatTokens(overview.tokens.input)}, cache {formatTokens(overview.tokens.cacheRead)},
            output {formatTokens(overview.tokens.output)}
          </span>
          {excludedParts.length > 0 && (
            <span className="kpi-sub num">Excluded {excludedParts.join(', ')}</span>
          )}
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Cache hit rate</span>
          <span className="kpi-value num">{formatPercent(overview.cacheHitRate)}</span>
          <span className="kpi-sub num">
            {formatUsdMicros(overview.cost.cacheUsdSavedMicros)} saved from cache
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Estimated API cost</span>
          <span className="kpi-value num">{formatUsdMicros(overview.cost.pricedUsdMicros)}</span>
          <span className="kpi-sub">
            <span>If billed at API rates</span>
            {unpricedTok > 0 && (
              <span className="warn-text num">, {formatTokens(unpricedTok)} unpriced</span>
            )}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Sessions</span>
          <span className="kpi-value num">{formatCount(overview.totalSessions)}</span>
          <span className="kpi-sub num">
            <span>{formatCount(overview.totalTurns)} turns</span>
            {overview.totalErrors > 0 ? (
              <span className="err-text">, {formatCount(overview.totalErrors)} errors</span>
            ) : (
              <span>, 0 errors</span>
            )}
            {overview.nonZeroExitCount > 0 ? (
              <span className="warn-text">
                , {formatCount(overview.nonZeroExitCount)} exits
              </span>
            ) : (
              <span>, 0 exits</span>
            )}
          </span>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Daily usage</h3>
            {chartMetric === 'tokens' && (
              <div className="chart-legend" style={{ marginTop: 4 }}>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-cache)' }} />
                  Cache read
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-input)' }} />
                  Input
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-output)' }} />
                  Output
                </span>
              </div>
            )}
          </div>
          <MetricToggle
            value={chartMetric}
            onChange={onChartMetricChange}
            ariaLabel="Chart metric"
          />
        </div>
        <DailyChart
          data={overview.daily}
          metric={chartMetric}
          schemaBoundaries={overview.schemaBoundaries}
        />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Models</h3>
            <span className="card-subtitle">Select to filter</span>
          </div>
          <HorizontalBars rows={modelRows} emptyText="No model calls." />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Tools</h3>
            <span className="card-subtitle">Calls</span>
          </div>
          <HorizontalBars rows={toolRows} emptyText="No tool calls." />
        </div>
      </div>

      <ActivityHeatmap cells={overview.heatmap} activeDayStreak={overview.activeDayStreak} />

      <div className="source-summary">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <h3 className="card-title">By source</h3>
          <span className="card-subtitle num">
            Active {formatDuration(overview.activeMs)}, {formatCount(overview.thinkingChars)} thinking chars,{' '}
            {formatCount(overview.mediaCount)} media, indexed {formatRelativeTime(overview.indexedAt)} in{' '}
            {Math.round(overview.indexDurationMs)}ms
          </span>
        </div>
        <div className="surface-strip">
          <div className="surface-stacked-bar" aria-hidden="true">
            {overview.surfaces.map((s) => {
              const tok = totalTokens(s.tokens);
              const pct = totalSurfaceTok > 0 ? (tok / totalSurfaceTok) * 100 : 0;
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
          <div className="surface-chips">
            {overview.surfaces.map((s) => (
              <div key={s.surface} className="surface-legend-item">
                <span
                  className="legend-swatch"
                  style={{ background: surfaceColor(s.surface), borderRadius: '50%' }}
                />
                <span>{surfaceLabel(s.surface)}</span>
                <span className="card-subtitle num">
                  {formatCount(s.sessions)} {s.sessions === 1 ? 'session' : 'sessions'},{' '}
                  {formatTokens(totalTokens(s.tokens))} tokens, {formatUsdMicros(s.costMicros)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
