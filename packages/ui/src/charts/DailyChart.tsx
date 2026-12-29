import { useMemo, useState } from 'react';
import {
  asUsdMicros,
  type DailyModelPoint,
  type DailyPoint,
  type ModelId,
  type SchemaBoundary,
} from '@stats-antigravity/core/types';
import {
  formatShortDate,
  formatTokens,
  formatUsdMicros,
  modelDisplayName,
} from '../format';
import { type ModelAreaSeries, ModelSplineLayer } from './ModelAreaChart';
import { TokenSeriesLegend } from './TokenSeriesLegend';
import {
  type ChartMetric,
  cumulativeSum,
  movingAverage,
  niceMax,
  svgLinePath,
  useContainerWidth,
  useTokenSeriesToggle,
  visibleTokenTotal,
} from './chartUtils';

export type DailySeriesMode = 'models' | 'breakdown';

interface DailyChartProps {
  data: DailyPoint[];
  metric: ChartMetric;
  dailyByModel?: DailyModelPoint[];
  modelSeries?: ReadonlyArray<{ model: ModelId; color: string }>;
  highlightedModel?: string | null;
  seriesMode?: DailySeriesMode;
  onSeriesModeChange?: (mode: DailySeriesMode) => void;
  schemaBoundaries?: SchemaBoundary[];
  height?: number;
}

function formatAxisValue(metric: ChartMetric, value: number): string {
  if (value === 0) return '0';
  switch (metric) {
    case 'tokens':
      return formatTokens(value);
    case 'cost':
      return formatUsdMicros(asUsdMicros(value), { compact: value >= 100_000_000 });
    case 'sessions':
    case 'turns':
      return String(Math.round(value));
    default: {
      const _exhaustive: never = metric;
      return _exhaustive;
    }
  }
}

function metricAriaLabel(metric: ChartMetric): string {
  switch (metric) {
    case 'tokens':
      return 'Daily token usage chart';
    case 'cost':
      return 'Daily API cost chart';
    case 'sessions':
      return 'Daily sessions chart';
    case 'turns':
      return 'Daily planner turns chart';
    default: {
      const _exhaustive: never = metric;
      return _exhaustive;
    }
  }
}

function metricPointValue(
  point: DailyPoint,
  metric: ChartMetric,
  visibleSeries: { cacheRead: boolean; input: boolean; output: boolean },
): number {
  switch (metric) {
    case 'tokens':
      return visibleTokenTotal(point.tokens, visibleSeries);
    case 'cost':
      return point.costMicros;
    case 'sessions':
      return point.sessions;
    case 'turns':
      return point.turns;
    default: {
      const _exhaustive: never = metric;
      return _exhaustive;
    }
  }
}

export function DailyChart({
  data,
  metric,
  dailyByModel,
  modelSeries,
  highlightedModel = null,
  seriesMode = 'breakdown',
  onSeriesModeChange,
  schemaBoundaries = [],
  height = 230,
}: DailyChartProps) {
  const [containerRef, width] = useContainerWidth(680);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visibleSeries, toggleSeries] = useTokenSeriesToggle();
  const [cumulative, setCumulative] = useState(false);
  const [showCostLine, setShowCostLine] = useState(false);
  const [showAvg, setShowAvg] = useState(false);
  const [showErrors, setShowErrors] = useState(true);

  const canShowByModel =
    Boolean(dailyByModel && modelSeries && modelSeries.length > 0) &&
    (metric === 'cost' || metric === 'tokens');
  const activeMode: DailySeriesMode = canShowByModel && seriesMode === 'models' ? 'models' : 'breakdown';

  const visibleBoundaries = useMemo(() => {
    const first = data[0];
    const last = data[data.length - 1];
    if (!first || !last || schemaBoundaries.length === 0) return [];
    const firstDay = first.day;
    const lastDay = last.day;
    const placed: Array<SchemaBoundary & { dayIndex: number }> = [];
    for (const boundary of schemaBoundaries) {
      if (boundary.date < firstDay || boundary.date > lastDay) continue;
      const idx = data.findIndex((d) => d.day >= boundary.date);
      if (idx >= 0) placed.push({ ...boundary, dayIndex: idx });
    }
    return placed;
  }, [data, schemaBoundaries]);

  const computed = useMemo(() => {
    const rawTotals = data.map((d) => metricPointValue(d, metric, visibleSeries));
    const plottedTotals = cumulative ? cumulativeSum(rawTotals) : rawTotals;
    const rawCosts = data.map((d) => d.costMicros);
    const plottedCosts = cumulative ? cumulativeSum(rawCosts) : rawCosts;
    const avgValues =
      showAvg && !cumulative && activeMode === 'breakdown' ? movingAverage(rawTotals, 7) : [];

    let splineSeries: ModelAreaSeries[] = [];
    let splineMax = 0;
    if (canShowByModel && dailyByModel && modelSeries) {
      const byModelDay = new Map<string, { tokens: number; costMicros: number }>();
      for (const pt of dailyByModel) {
        byModelDay.set(`${pt.model}\0${pt.day}`, {
          tokens: pt.tokens,
          costMicros: pt.costMicros,
        });
      }
      splineSeries = modelSeries.map((s) => {
        const raw = data.map((d) => {
          const entry = byModelDay.get(`${s.model}\0${d.day}`);
          if (!entry) return 0;
          return metric === 'cost' ? entry.costMicros : entry.tokens;
        });
        const values = cumulative ? cumulativeSum(raw) : raw;
        for (const v of values) {
          if (v > splineMax) splineMax = v;
        }
        return { model: s.model, color: s.color, values };
      });
    }

    let peakIdx = -1;
    let peakVal = 0;
    let sum = 0;
    for (let i = 0; i < rawTotals.length; i += 1) {
      const v = rawTotals[i] ?? 0;
      sum += v;
      if (v > peakVal) {
        peakVal = v;
        peakIdx = i;
      }
    }
    const avgPerDay = rawTotals.length > 0 ? sum / rawTotals.length : 0;

    return {
      plottedTotals,
      plottedCosts,
      avgValues,
      splineSeries,
      splineMax,
      peakDay: peakIdx >= 0 ? data[peakIdx]?.day ?? null : null,
      peakVal,
      avgPerDay,
    };
  }, [data, metric, visibleSeries, cumulative, showAvg, activeMode, canShowByModel, dailyByModel, modelSeries]);

  if (data.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '24px 12px' }}>
        <p className="empty-desc">No daily activity in the selected range.</p>
      </div>
    );
  }

  const hasCostOverlay = showCostLine && metric !== 'cost' && activeMode === 'breakdown';
  const showRightAxis = hasCostOverlay && width >= 460;
  const padTop = 18;
  const padRight = showRightAxis ? 54 : 10;
  const padBottom = 26;
  const padLeft = 54;
  const innerW = Math.max(80, width - padLeft - padRight);
  const innerH = height - padTop - padBottom;
  const baseY = padTop + innerH;

  const yMax = niceMax(
    activeMode === 'models'
      ? computed.splineMax
      : computed.plottedTotals.reduce((acc, v) => Math.max(acc, v), 0),
  );
  const costMax = niceMax(
    computed.plottedCosts.reduce((acc, v) => Math.max(acc, v), 0),
  );
  const ticks = [0, 1 / 3, 2 / 3, 1];

  const step = innerW / data.length;
  const barW = Math.min(40, Math.max(2, step * 0.72));
  const labelStride = Math.max(1, Math.ceil(data.length / Math.max(3, Math.floor(innerW / 72))));
  const xCenterBar = (i: number) => padLeft + i * step + step / 2;
  const xAtSpline = (i: number) =>
    data.length === 1 ? padLeft + innerW / 2 : padLeft + (i / (data.length - 1)) * innerW;
  const xAt = activeMode === 'models' ? xAtSpline : xCenterBar;
  const yAt = (v: number) => baseY - (v / yMax) * innerH;

  const costLinePath = hasCostOverlay
    ? svgLinePath(
        computed.plottedCosts.map((c, i) => ({
          x: xCenterBar(i),
          y: baseY - (c / costMax) * innerH,
        })),
      )
    : '';

  const avgLinePath =
    showAvg && !cumulative && activeMode === 'breakdown' && computed.avgValues.length > 1
      ? svgLinePath(
          computed.avgValues.map((v, i) => ({
            x: xCenterBar(i),
            y: yAt(v),
          })),
        )
      : '';

  const hasAnyError = data.some((d) => d.errors > 0 || d.nonZeroExits > 0);
  const hovered = hoverIdx !== null ? data[hoverIdx] : undefined;
  const hoveredBoundaries = hovered
    ? visibleBoundaries.filter((b) => b.date === hovered.day || data[b.dayIndex]?.day === hovered.day)
    : [];
  const tooltipX = hoverIdx !== null ? xAt(hoverIdx) : 0;
  const tooltipLeft = Math.min(Math.max(tooltipX - 96, 4), Math.max(4, width - 224));

  const hoveredModelRows =
    hoverIdx !== null && activeMode === 'models'
      ? computed.splineSeries
          .map((s) => ({
            model: s.model,
            color: s.color,
            value: s.values[hoverIdx] ?? 0,
          }))
          .filter((r) => r.value > 0)
          .sort((a, b) => b.value - a.value)
      : [];

  const barFillForMetric =
    metric === 'cost'
      ? 'var(--chart-cost)'
      : metric === 'sessions'
        ? 'var(--chart-input)'
        : 'var(--chart-cache)';

  return (
    <div ref={containerRef} className="chart-shell" onMouseLeave={() => setHoverIdx(null)}>
      <div className="chart-controls">
        <div className="chart-legend">
          {canShowByModel && onSeriesModeChange && (
            <div className="chart-overlays" role="group" aria-label="Chart series mode">
              <button
                type="button"
                className={`series-chip ${activeMode === 'models' ? 'is-active' : ''}`}
                aria-pressed={activeMode === 'models'}
                onClick={() => onSeriesModeChange('models')}
              >
                By model
              </button>
              <button
                type="button"
                className={`series-chip ${activeMode === 'breakdown' ? 'is-active' : ''}`}
                aria-pressed={activeMode === 'breakdown'}
                onClick={() => onSeriesModeChange('breakdown')}
              >
                {metric === 'tokens' ? 'Token split' : 'Total'}
              </button>
            </div>
          )}
          {activeMode === 'breakdown' && metric === 'tokens' && (
            <TokenSeriesLegend visible={visibleSeries} onToggle={toggleSeries} />
          )}
        </div>

        <div className="chart-overlays" role="group" aria-label="Chart overlays">
          <button
            type="button"
            className={`series-chip ${cumulative ? 'is-active' : ''}`}
            aria-pressed={cumulative}
            onClick={() => setCumulative((v) => !v)}
          >
            Cumulative
          </button>
          {metric !== 'cost' && activeMode === 'breakdown' && (
            <button
              type="button"
              className={`series-chip ${showCostLine ? 'is-active' : ''}`}
              aria-pressed={showCostLine}
              onClick={() => setShowCostLine((v) => !v)}
            >
              <span
                className="legend-line-swatch"
                style={{ background: 'var(--chart-cost)' }}
                aria-hidden="true"
              />
              <span>Cost line</span>
            </button>
          )}
          {!cumulative && activeMode === 'breakdown' && (
            <button
              type="button"
              className={`series-chip ${showAvg ? 'is-active' : ''}`}
              aria-pressed={showAvg}
              onClick={() => setShowAvg((v) => !v)}
            >
              7d avg
            </button>
          )}
          {hasAnyError && (
            <button
              type="button"
              className={`series-chip ${showErrors ? 'is-active' : ''}`}
              aria-pressed={showErrors}
              onClick={() => setShowErrors((v) => !v)}
            >
              <span
                className="legend-swatch"
                style={{
                  background: 'var(--color-text-danger, var(--fb-text-danger))',
                  borderRadius: '50%',
                }}
                aria-hidden="true"
              />
              <span>Errors</span>
            </button>
          )}
          {computed.peakDay && (
            <span className="chart-summary num">
              Peak {formatShortDate(computed.peakDay)} {formatAxisValue(metric, computed.peakVal)} · Avg{' '}
              {formatAxisValue(metric, computed.avgPerDay)}/day
            </span>
          )}
        </div>
      </div>

      <svg
        className="chart-svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={metricAriaLabel(metric)}
      >
        {ticks.map((t) => {
          const y = baseY - t * innerH;
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--color-border-secondary, var(--fb-border-secondary))"
                strokeDasharray={t === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
              >
                {formatAxisValue(metric, yMax * t)}
              </text>
              {showRightAxis && (
                <text
                  x={width - padRight + 8}
                  y={y + 3}
                  textAnchor="start"
                  fontSize={10}
                  fill="var(--chart-cost)"
                >
                  {formatUsdMicros(asUsdMicros(costMax * t), { compact: true })}
                </text>
              )}
            </g>
          );
        })}

        {activeMode === 'models' ? (
          <ModelSplineLayer
            series={computed.splineSeries}
            xAt={xAtSpline}
            yAt={yAt}
            baseY={baseY}
            highlightedModel={highlightedModel}
          />
        ) : (
          data.map((d, i) => {
            const cx = xCenterBar(i);
            const x = cx - barW / 2;
            const plotted = computed.plottedTotals[i] ?? 0;
            const showStacked = metric === 'tokens' && !cumulative;
            const cacheH = visibleSeries.cacheRead ? (d.tokens.cacheRead / yMax) * innerH : 0;
            const inputH = visibleSeries.input ? (d.tokens.input / yMax) * innerH : 0;
            const outputH = visibleSeries.output ? (d.tokens.output / yMax) * innerH : 0;
            const totalH = (plotted / yMax) * innerH;

            return (
              <g key={d.day}>
                {hoverIdx === i && (
                  <rect
                    x={padLeft + i * step}
                    y={padTop}
                    width={step}
                    height={innerH}
                    fill="var(--color-background-tertiary, var(--fb-bg-tertiary))"
                    opacity={0.55}
                  />
                )}
                {plotted <= 0 ? (
                  <rect
                    x={cx - Math.min(barW / 2, 4)}
                    y={baseY - 1.5}
                    width={Math.min(barW, 8)}
                    height={1.5}
                    fill="var(--color-border-primary, var(--fb-border-primary))"
                    opacity={0.6}
                  />
                ) : showStacked ? (
                  <>
                    {cacheH > 0 && (
                      <rect x={x} y={baseY - cacheH} width={barW} height={cacheH} rx={1} fill="var(--chart-cache)" />
                    )}
                    {inputH > 0 && (
                      <rect
                        x={x}
                        y={baseY - cacheH - inputH}
                        width={barW}
                        height={inputH}
                        rx={1}
                        fill="var(--chart-input)"
                      />
                    )}
                    {outputH > 0 && (
                      <rect
                        x={x}
                        y={baseY - cacheH - inputH - outputH}
                        width={barW}
                        height={outputH}
                        rx={1}
                        fill="var(--chart-output)"
                      />
                    )}
                  </>
                ) : (
                  <rect
                    x={x}
                    y={baseY - totalH}
                    width={barW}
                    height={Math.max(1.5, totalH)}
                    rx={2}
                    fill={metric === 'tokens' ? 'var(--chart-input)' : barFillForMetric}
                    opacity={cumulative ? 0.72 : 1}
                  />
                )}
              </g>
            );
          })
        )}

        {activeMode === 'models' && hoverIdx !== null && (
          <g pointerEvents="none">
            <line
              x1={xAtSpline(hoverIdx)}
              x2={xAtSpline(hoverIdx)}
              y1={padTop}
              y2={baseY}
              stroke="var(--color-border-primary, var(--fb-border-primary))"
              strokeDasharray="3 3"
            />
            {computed.splineSeries.map((s) => {
              const v = s.values[hoverIdx] ?? 0;
              if (v <= 0) return null;
              const isDim = highlightedModel !== null && highlightedModel !== s.model;
              return (
                <circle
                  key={s.model}
                  cx={xAtSpline(hoverIdx)}
                  cy={yAt(v)}
                  r={isDim ? 2.5 : 3.5}
                  fill={s.color}
                  opacity={isDim ? 0.25 : 1}
                />
              );
            })}
          </g>
        )}

        {showErrors &&
          data.map((d, i) => {
            if (d.errors <= 0 && d.nonZeroExits <= 0) return null;
            const topVal =
              activeMode === 'models'
                ? computed.splineSeries.reduce((m, s) => Math.max(m, s.values[i] ?? 0), 0)
                : computed.plottedTotals[i] ?? 0;
            const markerY = Math.max(padTop + 4, yAt(topVal) - 6);
            return (
              <circle
                key={`err-${d.day}`}
                cx={xAt(i)}
                cy={markerY}
                r={d.errors > 0 ? 3 : 2.5}
                fill={
                  d.errors > 0
                    ? 'var(--color-text-danger, var(--fb-text-danger))'
                    : 'var(--color-text-warning, var(--fb-text-warning))'
                }
                pointerEvents="none"
              />
            );
          })}

        {avgLinePath && (
          <path
            d={avgLinePath}
            fill="none"
            stroke="var(--color-text-primary, var(--fb-text-primary))"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            opacity={0.7}
            pointerEvents="none"
          />
        )}

        {costLinePath && (
          <path
            d={costLinePath}
            fill="none"
            stroke="var(--chart-cost)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            pointerEvents="none"
          />
        )}

        {visibleBoundaries.map((b) => {
          const x = xAt(b.dayIndex);
          return (
            <g key={`${b.date}-${b.label}`} pointerEvents="none">
              <line
                x1={x}
                x2={x}
                y1={padTop}
                y2={baseY}
                stroke="var(--color-text-tertiary, var(--fb-text-tertiary))"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.75}
              />
              <circle cx={x} cy={padTop} r={2.5} fill="var(--color-text-tertiary, var(--fb-text-tertiary))" />
            </g>
          );
        })}

        {data.map((d, i) => {
          const showLabel = i % labelStride === 0 || i === data.length - 1;
          if (!showLabel) return null;
          return (
            <text
              key={`lbl-${d.day}`}
              x={xAt(i)}
              y={height - 8}
              textAnchor={
                activeMode === 'models' && data.length > 1
                  ? i === 0
                    ? 'start'
                    : i === data.length - 1
                      ? 'end'
                      : 'middle'
                  : 'middle'
              }
              fontSize={10}
              fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
            >
              {formatShortDate(d.day)}
            </text>
          );
        })}

        {data.map((d, i) => {
          const rx =
            activeMode === 'models'
              ? i === 0
                ? padLeft
                : (xAtSpline(i - 1) + xAtSpline(i)) / 2
              : padLeft + i * step;
          const rw =
            activeMode === 'models'
              ? Math.max(
                  2,
                  (i === data.length - 1 ? width - padRight : (xAtSpline(i) + xAtSpline(i + 1)) / 2) - rx,
                )
              : step;
          return (
            <rect
              key={`hit-${d.day}`}
              x={rx}
              y={padTop}
              width={rw}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}
      </svg>

      {visibleBoundaries.length > 0 && (
        <div className="boundary-legend">
          {visibleBoundaries.map((b) => (
            <span key={`${b.date}-${b.label}`} className="boundary-item" title={`${b.date}, ${b.label}`}>
              <span className="boundary-dash" aria-hidden="true" />
              <span className="num">{formatShortDate(b.date)}</span>
              <span>{b.label}</span>
            </span>
          ))}
        </div>
      )}

      {hovered && (
        <div className="chart-tooltip" style={{ left: `${tooltipLeft}px` }}>
          <div className="tooltip-title">{hovered.day}</div>
          {activeMode === 'models' ? (
            hoveredModelRows.map((row) => (
              <div key={row.model} className="tooltip-row">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: row.color, borderRadius: '50%' }} />
                  <span>{modelDisplayName(row.model)}</span>
                </span>
                <strong className="num">
                  {metric === 'cost' ? formatUsdMicros(asUsdMicros(row.value)) : formatTokens(row.value)}
                </strong>
              </div>
            ))
          ) : (
            <>
              <div className="tooltip-row">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-cache)' }} />
                  Cache read
                </span>
                <span className="num">{formatTokens(hovered.tokens.cacheRead)}</span>
              </div>
              <div className="tooltip-row">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-input)' }} />
                  Input
                </span>
                <span className="num">{formatTokens(hovered.tokens.input)}</span>
              </div>
              <div className="tooltip-row">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-output)' }} />
                  Output
                </span>
                <span className="num">{formatTokens(hovered.tokens.output)}</span>
              </div>
              <div className="tooltip-row">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: 'var(--chart-cost)' }} />
                  Est. API cost
                </span>
                <strong className="num">{formatUsdMicros(hovered.costMicros)}</strong>
              </div>
            </>
          )}
          <div className="tooltip-note num">
            {hovered.sessions} sessions · {hovered.turns} turns
            {(hovered.errors > 0 || hovered.nonZeroExits > 0) &&
              ` · ${hovered.errors} errors / ${hovered.nonZeroExits} exits`}
          </div>
          {hoveredBoundaries.map((b) => (
            <div key={`${b.date}-${b.label}`} className="tooltip-note">
              {b.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
