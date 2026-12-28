import type { ChartMetric } from '../charts/chartUtils';

interface MetricToggleProps {
  value: ChartMetric;
  onChange: (metric: ChartMetric) => void;
  ariaLabel: string;
}

export function MetricToggle({ value, onChange, ariaLabel }: MetricToggleProps) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      <button
        type="button"
        className={`segmented-btn ${value === 'tokens' ? 'is-active' : ''}`}
        onClick={() => onChange('tokens')}
      >
        Tokens
      </button>
      <button
        type="button"
        className={`segmented-btn ${value === 'cost' ? 'is-active' : ''}`}
        onClick={() => onChange('cost')}
      >
        API cost
      </button>
    </div>
  );
}
