import type { TokenSeriesKey, TokenSeriesState } from './chartUtils';

const SERIES_ITEMS: ReadonlyArray<{
  key: TokenSeriesKey;
  label: string;
  color: string;
}> = [
  { key: 'cacheRead', label: 'Cache read', color: 'var(--chart-cache)' },
  { key: 'input', label: 'Input', color: 'var(--chart-input)' },
  { key: 'output', label: 'Output', color: 'var(--chart-output)' },
];

interface TokenSeriesLegendProps {
  visible: TokenSeriesState;
  onToggle: (key: TokenSeriesKey) => void;
}

export function TokenSeriesLegend({ visible, onToggle }: TokenSeriesLegendProps) {
  return (
    <div className="chart-legend" role="group" aria-label="Token series visibility">
      {SERIES_ITEMS.map((item) => {
        const active = visible[item.key];
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={active}
            className={`series-chip ${active ? 'is-active' : 'is-hidden'}`}
            onClick={() => onToggle(item.key)}
            title={active ? `Hide ${item.label}` : `Show ${item.label}`}
          >
            <span className="legend-swatch" style={{ background: item.color }} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
