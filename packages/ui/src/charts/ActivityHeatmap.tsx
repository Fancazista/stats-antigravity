import { useMemo } from 'react';
import type { HeatmapCell } from '@stats-antigravity/core/types';
import { formatCount, formatTokens } from '../format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const HEATMAP_LEVELS = [0, 1, 2, 3, 4] as const;

function heatmapLevel(turns: number, maxTurns: number): 0 | 1 | 2 | 3 | 4 {
  if (turns <= 0 || maxTurns <= 0) return 0;
  const ratio = Math.sqrt(turns / maxTurns);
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
  const { byKey, maxTurns, totalTurns } = useMemo(() => {
    const map = new Map<string, HeatmapCell>();
    let max = 0;
    let total = 0;
    for (const c of cells) {
      map.set(`${c.weekday}-${c.hour}`, c);
      if (c.turns > max) max = c.turns;
      total += c.turns;
    }
    return { byKey: map, maxTurns: max, totalTurns: total };
  }, [cells]);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Work rhythm</h3>
          <span className="card-subtitle">Local time turns by weekday and hour</span>
        </div>
        <div className="heatmap-meta">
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

      {totalTurns === 0 ? (
        <p className="empty-desc">No activity timestamps in the selected range.</p>
      ) : (
        <div className="heatmap-scroll">
          <div className="heatmap-grid" role="grid" aria-label="Weekday and hour activity heatmap">
            <div className="heatmap-corner" aria-hidden="true" />
            {HOURS.map((h) => (
              <div key={`h-${h}`} className="heatmap-hour-label num" aria-hidden="true">
                {h === 0 || h === 6 || h === 12 || h === 18 || h === 23 ? h : ''}
              </div>
            ))}

            {WEEKDAYS.map((dayName, wd) => (
              <div key={dayName} className="heatmap-row" role="row">
                <div className="heatmap-day-label" role="rowheader">
                  {dayName}
                </div>
                {HOURS.map((h) => {
                  const cell = byKey.get(`${wd}-${h}`);
                  const turns = cell?.turns ?? 0;
                  const tokens = cell?.tokens ?? 0;
                  const lvl = heatmapLevel(turns, maxTurns);
                  const hourText = String(h).padStart(2, '0');
                  const label = `${dayName} ${hourText}h, ${formatCount(turns)} ${turns === 1 ? 'turn' : 'turns'}, ${formatTokens(tokens)} tokens`;
                  return (
                    <div
                      key={`${wd}-${h}`}
                      role="gridcell"
                      className={`heatmap-cell hm-${lvl}`}
                      title={label}
                      aria-label={label}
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
