import { useMemo, useState } from 'react';
import {
  asUsdMicros,
  type SessionDetailTurn,
} from '@stats-antigravity/core/types';
import {
  formatTimeOnly,
  formatTokens,
  formatUsdMicros,
  totalTokens,
} from '../format';
import { TokenSeriesLegend } from './TokenSeriesLegend';
import {
  type ChartMetric,
  cumulativeSum,
  niceMax,
  useContainerWidth,
  useTokenSeriesToggle,
  visibleTokenTotal,
} from './chartUtils';

interface TurnChartProps {
  turns: SessionDetailTurn[];
  metric: ChartMetric;
  selectedStepIndex?: number | null;
  onSelectTurn?: (stepIndex: number) => void;
}

export function TurnChart({
  turns,
  metric,
  selectedStepIndex = null,
  onSelectTurn,
}: TurnChartProps) {
  const [containerRef, width] = useContainerWidth(560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [visibleSeries, toggleSeries] = useTokenSeriesToggle();
  const [cumulative, setCumulative] = useState(false);
  const [showErrors, setShowErrors] = useState(true);

  const values = useMemo(() => {
    const raw = turns.map((t) =>
      metric === 'cost' ? t.costMicros : visibleTokenTotal(t.tokens, visibleSeries),
    );
    return cumulative ? cumulativeSum(raw) : raw;
  }, [turns, metric, visibleSeries, cumulative]);

  if (turns.length === 0) return null;

  const height = 148;
  const padTop = 14;
  const padRight = 8;
  const padBottom = 22;
  const padLeft = 44;
  const innerW = Math.max(80, width - padLeft - padRight);
  const innerH = height - padTop - padBottom;

  const yMax = niceMax(values.reduce((acc, v) => Math.max(acc, v), 0));
  const step = innerW / turns.length;
  const barW = Math.min(24, Math.max(2, step * 0.72));
  const labelStride = Math.max(1, Math.ceil(turns.length / Math.max(2, Math.floor(innerW / 56))));
  const hasErrors = turns.some((t) => t.errorCount > 0);

  const hovered = hoverIdx !== null ? turns[hoverIdx] : undefined;
  const tooltipLeft =
    hoverIdx !== null
      ? Math.min(Math.max(padLeft + hoverIdx * step - 88, 4), Math.max(4, width - 204))
      : 4;

  return (
    <div ref={containerRef} className="chart-shell is-compact" onMouseLeave={() => setHoverIdx(null)}>
      <div className="chart-controls">
        {metric === 'tokens' ? (
          <TokenSeriesLegend visible={visibleSeries} onToggle={toggleSeries} />
        ) : (
          <div className="chart-legend">
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: 'var(--chart-cost)' }} />
              <span>API cost</span>
            </span>
          </div>
        )}
        <div className="chart-overlays" role="group" aria-label="Turn chart overlays">
          <button
            type="button"
            className={`series-chip ${cumulative ? 'is-active' : ''}`}
            aria-pressed={cumulative}
            onClick={() => setCumulative((v) => !v)}
          >
            Cumulative
          </button>
          {hasErrors && (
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
              />
              <span>Errors</span>
            </button>
          )}
        </div>
      </div>

      <svg
        className="chart-svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Per-turn usage chart"
      >
        {[0, 0.5, 1].map((t) => {
          const y = padTop + innerH - t * innerH;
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
                x={padLeft - 5}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
              >
                {metric === 'cost'
                  ? formatUsdMicros(asUsdMicros(yMax * t), { compact: true })
                  : formatTokens(yMax * t)}
              </text>
            </g>
          );
        })}

        {turns.map((turn, i) => {
          const xCenter = padLeft + i * step + step / 2;
          const x = xCenter - barW / 2;
          const plotted = values[i] ?? 0;
          const totalH = (plotted / yMax) * innerH;
          const isSelected = selectedStepIndex === turn.stepIndex;
          const showStacked = metric === 'tokens' && !cumulative;
          const cacheH = visibleSeries.cacheRead ? (turn.tokens.cacheRead / yMax) * innerH : 0;
          const inputH = visibleSeries.input ? (turn.tokens.input / yMax) * innerH : 0;
          const outputH = visibleSeries.output ? (turn.tokens.output / yMax) * innerH : 0;
          const showLabel = i === 0 || i === turns.length - 1 || i % labelStride === 0;
          const markerY = Math.max(padTop + 4, padTop + innerH - totalH - 6);

          return (
            <g key={turn.stepIndex}>
              {(hoverIdx === i || isSelected) && (
                <rect
                  x={padLeft + i * step}
                  y={padTop}
                  width={step}
                  height={innerH}
                  fill={
                    isSelected
                      ? 'var(--color-background-info, var(--fb-bg-info))'
                      : 'var(--color-background-tertiary, var(--fb-bg-tertiary))'
                  }
                  opacity={isSelected ? 0.8 : 0.55}
                />
              )}
              {showStacked ? (
                <>
                  {cacheH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH}
                      width={barW}
                      height={cacheH}
                      fill="var(--chart-cache)"
                    />
                  )}
                  {inputH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH - inputH}
                      width={barW}
                      height={inputH}
                      fill="var(--chart-input)"
                    />
                  )}
                  {outputH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH - inputH - outputH}
                      width={barW}
                      height={outputH}
                      fill="var(--chart-output)"
                    />
                  )}
                </>
              ) : (
                plotted > 0 && (
                  <rect
                    x={x}
                    y={padTop + innerH - totalH}
                    width={barW}
                    height={Math.max(1.5, totalH)}
                    fill={metric === 'cost' ? 'var(--chart-cost)' : 'var(--chart-input)'}
                    opacity={cumulative ? 0.72 : 1}
                  />
                )
              )}

              {showErrors && turn.errorCount > 0 && (
                <circle
                  cx={xCenter}
                  cy={markerY}
                  r={2.5}
                  fill="var(--color-text-danger, var(--fb-text-danger))"
                  pointerEvents="none"
                />
              )}

              {showLabel && (
                <text
                  x={xCenter}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
                >
                  {i === 0 ? `T${i + 1}` : `${i + 1}`}
                </text>
              )}

              <rect
                x={padLeft + i * step}
                y={padTop}
                width={step}
                height={innerH}
                fill="transparent"
                style={{ cursor: onSelectTurn ? 'pointer' : undefined }}
                onMouseEnter={() => setHoverIdx(i)}
                onClick={onSelectTurn ? () => onSelectTurn(turn.stepIndex) : undefined}
              />
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="chart-tooltip" style={{ left: `${tooltipLeft}px` }}>
          <div className="tooltip-title">
            Step {hovered.stepIndex}, {formatTimeOnly(hovered.createdAt)}
          </div>
          <div className="tooltip-row">
            <span>Total tokens</span>
            <strong className="num">{formatTokens(totalTokens(hovered.tokens))}</strong>
          </div>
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
              Cost
            </span>
            <strong className="num">{formatUsdMicros(hovered.costMicros)}</strong>
          </div>
          {hovered.errorCount > 0 && (
            <div className="tooltip-row">
              <span className="legend-item">
                <span
                  className="legend-swatch"
                  style={{
                    background: 'var(--color-text-danger, var(--fb-text-danger))',
                    borderRadius: '50%',
                  }}
                />
                Errors
              </span>
              <strong className="num">{hovered.errorCount}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
