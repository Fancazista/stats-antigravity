import { useState } from 'react';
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
import { type ChartMetric, niceMax, useContainerWidth } from './chartUtils';

interface TurnChartProps {
  turns: SessionDetailTurn[];
  metric: ChartMetric;
}

export function TurnChart({ turns, metric }: TurnChartProps) {
  const [containerRef, width] = useContainerWidth(560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (turns.length === 0) return null;

  const height = 136;
  const padTop = 8;
  const padRight = 8;
  const padBottom = 20;
  const padLeft = 44;
  const innerW = Math.max(80, width - padLeft - padRight);
  const innerH = height - padTop - padBottom;

  const rawMax = turns.reduce((acc, t) => {
    const val = metric === 'tokens' ? totalTokens(t.tokens) : t.costMicros;
    return Math.max(acc, val);
  }, 0);
  const yMax = niceMax(rawMax);
  const step = innerW / turns.length;
  const barW = Math.min(24, Math.max(2, step * 0.72));
  const hovered = hoverIdx !== null ? turns[hoverIdx] : undefined;
  const tooltipLeft =
    hoverIdx !== null
      ? Math.min(Math.max(padLeft + hoverIdx * step - 80, 4), Math.max(4, width - 190))
      : 4;

  return (
    <div ref={containerRef} className="chart-shell is-compact" onMouseLeave={() => setHoverIdx(null)}>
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
                  ? formatUsdMicros(asUsdMicros(yMax * t))
                  : formatTokens(yMax * t)}
              </text>
            </g>
          );
        })}

        {turns.map((turn, i) => {
          const x = padLeft + i * step + (step - barW) / 2;
          const cacheH = (turn.tokens.cacheRead / yMax) * innerH;
          const inputH = (turn.tokens.input / yMax) * innerH;
          const outputH = (turn.tokens.output / yMax) * innerH;
          const costH = (turn.costMicros / yMax) * innerH;
          return (
            <g key={turn.stepIndex}>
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
              {metric === 'tokens' ? (
                <>
                  {cacheH > 0 && (
                    <rect x={x} y={padTop + innerH - cacheH} width={barW} height={cacheH} fill="var(--chart-cache)" />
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
                costH > 0 && (
                  <rect
                    x={x}
                    y={padTop + innerH - costH}
                    width={barW}
                    height={Math.max(1.5, costH)}
                    fill="var(--chart-cost)"
                  />
                )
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

        <text
          x={padLeft}
          y={height - 5}
          fontSize={10}
          fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
        >
          Turn 1
        </text>
        {turns.length > 1 && (
          <text
            x={width - padRight}
            y={height - 5}
            textAnchor="end"
            fontSize={10}
            fill="var(--color-text-tertiary, var(--fb-text-tertiary))"
          >
            Turn {turns.length}
          </text>
        )}
      </svg>

      {hovered && (
        <div className="chart-tooltip" style={{ left: `${tooltipLeft}px` }}>
          <div className="tooltip-title">
            Step {hovered.stepIndex}, {formatTimeOnly(hovered.createdAt)}
          </div>
          <div className="tooltip-row">
            <span>Tokens</span>
            <strong className="num">{formatTokens(totalTokens(hovered.tokens))}</strong>
          </div>
          <div className="tooltip-row">
            <span>Cost</span>
            <strong className="num">{formatUsdMicros(hovered.costMicros)}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
