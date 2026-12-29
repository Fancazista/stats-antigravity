import { useId } from 'react';
import type { ModelId } from '@stats-antigravity/core/types';
import { monotoneSplinePath } from './chartUtils';

export const MODEL_LINE_COLORS = [
  'var(--model-color-1, #a78bfa)',
  'var(--model-color-2, var(--color-text-info, #60a5fa))',
  'var(--model-color-3, var(--color-text-success, #34d399))',
  'var(--model-color-4, var(--color-text-warning, #fbbf24))',
  'var(--model-color-5, #fb923c)',
  'var(--model-color-6, var(--color-text-tertiary, #707784))',
] as const;

export function modelLineColor(index: number): string {
  if (index >= MODEL_LINE_COLORS.length) return 'var(--chart-unknown)';
  return MODEL_LINE_COLORS[index] ?? 'var(--chart-unknown)';
}

export interface ModelAreaSeries {
  model: ModelId;
  color: string;
  values: number[];
}

interface ModelSplineLayerProps {
  series: ModelAreaSeries[];
  xAt: (index: number) => number;
  yAt: (value: number) => number;
  baseY: number;
  highlightedModel: string | null;
}

export function ModelSplineLayer({
  series,
  xAt,
  yAt,
  baseY,
  highlightedModel,
}: ModelSplineLayerProps) {
  const uid = useId().replace(/:/g, '');

  return (
    <g>
      <defs>
        {series.map((s, idx) => (
          <linearGradient
            key={s.model}
            id={`ms-grad-${uid}-${idx}`}
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
            <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
          </linearGradient>
        ))}
      </defs>

      {series.map((s, idx) => {
        if (s.values.length === 0) return null;
        const coords = s.values.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
        const linePath = monotoneSplinePath(coords);
        const firstX = coords[0]!.x.toFixed(1);
        const lastX = coords[coords.length - 1]!.x.toFixed(1);
        const areaPath =
          coords.length > 1
            ? `${linePath} L${lastX},${baseY.toFixed(1)} L${firstX},${baseY.toFixed(1)} Z`
            : '';
        const isDim = highlightedModel !== null && highlightedModel !== s.model;
        return (
          <g
            key={s.model}
            style={{
              opacity: isDim ? 0.16 : 1,
              transition: 'opacity 140ms ease',
            }}
          >
            {areaPath && <path d={areaPath} fill={`url(#ms-grad-${uid}-${idx})`} />}
            {coords.length > 1 ? (
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth={highlightedModel === s.model ? 2.4 : 1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <circle cx={coords[0]!.x} cy={coords[0]!.y} r={3.5} fill={s.color} />
            )}
          </g>
        );
      })}
    </g>
  );
}
