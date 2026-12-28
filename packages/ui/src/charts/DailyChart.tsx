import { useMemo, useState } from 'react';
import {
  asUsdMicros,
  type DailyPoint,
  type SchemaBoundary,
} from '@stats-antigravity/core/types';
import {
  formatShortDate,
  formatTokens,
  formatUsdMicros,
  totalTokens,
} from '../format';
import { type ChartMetric, niceMax, useContainerWidth } from './chartUtils';

interface DailyChartProps {
  data: DailyPoint[];
  metric: ChartMetric;
  schemaBoundaries?: SchemaBoundary[];
  height?: number;
}

export function DailyChart({
  data,
  metric,
  schemaBoundaries = [],
  height = 210,
}: DailyChartProps) {
  const [containerRef, width] = useContainerWidth(680);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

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
      if (idx >= 0) {
        placed.push({ ...boundary, dayIndex: idx });
      }
    }
    return placed;
  }, [data, schemaBoundaries]);

  if (data.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '24px 12px' }}>
        <p className="empty-desc">No daily activity in the selected range.</p>
      </div>
    );
  }

  const padTop = 14;
  const padRight = 10;
  const padBottom = 26;
  const padLeft = metric === 'cost' ? 50 : 48;
  const innerW = Math.max(80, width - padLeft - padRight);
  const innerH = height - padTop - padBottom;

  const rawMax = data.reduce((acc, d) => {
    const val = metric === 'tokens' ? totalTokens(d.tokens) : d.costMicros;
    return Math.max(acc, val);
  }, 0);
  const yMax = niceMax(rawMax);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const step = innerW / data.length;
  const barW = Math.min(40, Math.max(2, step * 0.72));
  const labelStride = Math.max(1, Math.ceil(data.length / Math.max(3, Math.floor(innerW / 68))));

  const hovered = hoverIdx !== null ? data[hoverIdx] : undefined;
  const hoveredBoundaries = hovered
    ? visibleBoundaries.filter((b) => b.date === hovered.day || data[b.dayIndex]?.day === hovered.day)
    : [];
  const tooltipX = hoverIdx !== null ? padLeft + hoverIdx * step + step / 2 : 0;
  const tooltipLeft = Math.min(Math.max(tooltipX - 90, 4), Math.max(4, width - 210));

  return (
    <div ref={containerRef} className="chart-shell" onMouseLeave={() => setHoverIdx(null)}>
      <svg
        className="chart-svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={metric === 'tokens' ? 'Daily token usage chart' : 'Daily API cost chart'}
      >
        {ticks.map((t) => {
          const y = padTop + innerH - t * innerH;
          const val = yMax * t;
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
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
              >
                {metric === 'cost'
                  ? formatUsdMicros(asUsdMicros(val), { compact: true })
                  : formatTokens(val)}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const xCenter = padLeft + i * step + step / 2;
          const x = xCenter - barW / 2;
          const isHover = hoverIdx === i;

          const inputH = (d.tokens.input / yMax) * innerH;
          const cacheH = (d.tokens.cacheRead / yMax) * innerH;
          const outputH = (d.tokens.output / yMax) * innerH;
          const costH = (d.costMicros / yMax) * innerH;

          const showLabel = i % labelStride === 0 || i === data.length - 1;

          return (
            <g key={d.day}>
              {isHover && (
                <rect
                  x={padLeft + i * step}
                  y={padTop}
                  width={step}
                  height={innerH}
                  fill="var(--color-background-tertiary, var(--fb-bg-tertiary))"
                  opacity={0.55}
                />
              )}

              {metric === 'tokens' ? (
                <>
                  {cacheH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH}
                      width={barW}
                      height={cacheH}
                      rx={1}
                      fill="var(--chart-cache)"
                    />
                  )}
                  {inputH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH - inputH}
                      width={barW}
                      height={inputH}
                      rx={1}
                      fill="var(--chart-input)"
                    />
                  )}
                  {outputH > 0 && (
                    <rect
                      x={x}
                      y={padTop + innerH - cacheH - inputH - outputH}
                      width={barW}
                      height={outputH}
                      rx={1}
                      fill="var(--chart-output)"
                    />
                  )}
                </>
              ) : (
                costH > 0 && (
                  <rect
                    x={x}
                    y={padTop + innerH - costH}
                    width={barW}
                    height={Math.max(1.5, costH)}
                    rx={2}
                    fill="var(--chart-cost)"
                  />
                )
              )}

              {showLabel && (
                <text
                  x={xCenter}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
                >
                  {formatShortDate(d.day)}
                </text>
              )}

              <rect
                x={padLeft + i * step}
                y={padTop}
                width={step}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {visibleBoundaries.map((b) => {
          const x = padLeft + b.dayIndex * step;
          return (
            <g key={`${b.date}-${b.label}`} pointerEvents="none">
              <line
                x1={x}
                x2={x}
                y1={padTop}
                y2={padTop + innerH}
                stroke="var(--color-text-tertiary, var(--fb-text-tertiary))"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.75}
              />
              <circle
                cx={x}
                cy={padTop}
                r={2.5}
                fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
              />
            </g>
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
          <div className="tooltip-row">
            <span>Sessions / turns</span>
            <strong className="num">
              {hovered.sessions} / {hovered.turns}
            </strong>
          </div>
          <div className="tooltip-row">
            <span>Total tokens</span>
            <strong className="num">{formatTokens(totalTokens(hovered.tokens))}</strong>
          </div>
          <div className="tooltip-row">
            <span>Input</span>
            <span className="num">{formatTokens(hovered.tokens.input)}</span>
          </div>
          <div className="tooltip-row">
            <span>Cache read</span>
            <span className="num">{formatTokens(hovered.tokens.cacheRead)}</span>
          </div>
          <div className="tooltip-row">
            <span>Output</span>
            <span className="num">{formatTokens(hovered.tokens.output)}</span>
          </div>
          <div className="tooltip-row">
            <span>Est. API cost</span>
            <strong className="num">{formatUsdMicros(hovered.costMicros)}</strong>
          </div>
          {(hovered.errors > 0 || hovered.nonZeroExits > 0) && (
            <div className="tooltip-row">
              <span>Errors / exits</span>
              <strong className="num">
                {hovered.errors} / {hovered.nonZeroExits}
              </strong>
            </div>
          )}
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
