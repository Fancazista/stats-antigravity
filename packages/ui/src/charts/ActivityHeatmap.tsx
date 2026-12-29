import { useMemo, useState } from 'react';
import type { HeatmapCell } from '@stats-antigravity/core/types';
import { MetricToggle } from '../components/MetricToggle';
import { formatCount, formatTokens } from '../format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const HEATMAP_LEVELS = [0, 1, 2, 3, 4] as const;

type HeatmapMetric = 'turns' | 'tokens';

const HEATMAP_METRIC_OPTIONS = [
  { id: 'turns', label: 'Turns' },
  { id: 'tokens', label: 'Tokens' },
] as const;

function heatmapLevel(val: number, maxVal: number): 0 | 1 | 2 | 3 | 4 {
  if (val <= 0 || maxVal <= 0) return 0;
  const ratio = Math.sqrt(val / maxVal);
  if (ratio <= 0.3) return 1;
  if (ratio <= 0.55) return 2;
  if (ratio <= 0.8) return 3;
  return 4;
}

export function ActivityHeatmap({
  cells,
  activeDayStreak,
}: {
  cells: HeatmapCell[];
  activeDayStreak: number;
}) {
  const [metric, setMetric] = useState<HeatmapMetric>('turns');
  const [hoverCell, setHoverCell] = useState<{ wd: number; h: number } | null>(null);

  const { byKey, maxVal, totalVal, peakLabel } = useMemo(() => {
    const map = new Map<string, HeatmapCell>();
    let max = 0;
    let total = 0;
    let peak: { wd: number; h: number; val: number } | null = null;
    for (const c of cells) {
      map.set(`${c.weekday}-${c.hour}`, c);
      const val = metric === 'turns' ? c.turns : c.tokens;
      if (val > max) {
        max = val;
        peak = { wd: c.weekday, h: c.hour, val };
      }
      total += val;
    }
    const peakText =
      peak && peak.val > 0
        ? `Peak ${WEEKDAYS[peak.wd] ?? ''} ${String(peak.h).padStart(2, '0')}h · ${
            metric === 'turns' ? `${formatCount(peak.val)} turns` : formatTokens(peak.val)
          }`
        : null;
    return { byKey: map, maxVal: max, totalVal: total, peakLabel: peakText };
  }, [cells, metric]);

  return (
    <div className="card" onMouseLeave={() => setHoverCell(null)}>
      <div className="card-header">
        <div>
          <h3 className="card-title">Work rhythm</h3>
          <span className="card-subtitle num">
            {peakLabel ?? 'Local time activity by weekday and hour'}
          </span>
        </div>
        <div className="heatmap-meta">
          <MetricToggle
            value={metric}
            onChange={setMetric}
            ariaLabel="Work rhythm metric"
            options={HEATMAP_METRIC_OPTIONS}
          />
          <span className="badge badge-info num">
            {formatCount(activeDayStreak)} day streak
          </span>
          <div className="heatmap-legend" aria-hidden="true">
            <span>Less</span>
            {HEATMAP_LEVELS.map((lvl) => (
              <span key={lvl} className={`heatmap-cell hm-${lvl}`} />
            ))}
            <span>More</span>
          </div>
        </div>
      </div>

      {totalVal === 0 ? (
        <p className="empty-desc">No activity timestamps in the selected range.</p>
      ) : (
        <div className="heatmap-scroll">
          <div className="heatmap-grid" role="grid" aria-label="Weekday and hour activity heatmap">
            <div className="heatmap-corner" aria-hidden="true" />
            {HOURS.map((h) => (
              <div
                key={`h-${h}`}
                className={`heatmap-hour-label num ${hoverCell?.h === h ? 'is-hover' : ''}`}
                aria-hidden="true"
              >
                {h === 0 || h === 6 || h === 12 || h === 18 || h === 23 ? h : ''}
              </div>
            ))}

            {WEEKDAYS.map((dayName, wd) => (
              <div key={dayName} className="heatmap-row" role="row">
                <div
                  className={`heatmap-day-label ${hoverCell?.wd === wd ? 'is-hover' : ''}`}
                  role="rowheader"
                >
                  {dayName}
                </div>
                {HOURS.map((h) => {
                  const cell = byKey.get(`${wd}-${h}`);
                  const turns = cell?.turns ?? 0;
                  const tokens = cell?.tokens ?? 0;
                  const val = metric === 'turns' ? turns : tokens;
                  const lvl = heatmapLevel(val, maxVal);
                  const hourText = String(h).padStart(2, '0');
                  const label = `${dayName} ${hourText}h, ${formatCount(turns)} ${turns === 1 ? 'turn' : 'turns'}, ${formatTokens(tokens)} tokens`;
                  const isCrosshair = hoverCell !== null && (hoverCell.wd === wd || hoverCell.h === h);
                  return (
                    <div
                      key={`${wd}-${h}`}
                      role="gridcell"
                      className={`heatmap-cell hm-${lvl} ${isCrosshair ? 'hm-crosshair' : ''}`}
                      title={label}
                      aria-label={label}
                      onMouseEnter={() => setHoverCell({ wd, h })}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
