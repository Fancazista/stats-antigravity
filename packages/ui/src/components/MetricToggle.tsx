import type { ChartMetric } from '../charts/chartUtils';

export interface MetricOption<T extends string> {
  id: T;
  label: string;
}

const DEFAULT_OPTIONS: ReadonlyArray<MetricOption<ChartMetric>> = [
  { id: 'tokens', label: 'Tokens' },
  { id: 'cost', label: 'API cost' },
];

interface MetricToggleProps<T extends string = ChartMetric> {
  value: T;
  onChange: (metric: T) => void;
  ariaLabel: string;
  options?: ReadonlyArray<MetricOption<T>>;
}

export function MetricToggle<T extends string = ChartMetric>({
  value,
  onChange,
  ariaLabel,
  options,
}: MetricToggleProps<T>) {
  const items = options ?? (DEFAULT_OPTIONS as ReadonlyArray<MetricOption<T>>);
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {items.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`segmented-btn ${value === opt.id ? 'is-active' : ''}`}
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
