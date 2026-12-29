import type { ReactNode } from 'react';

export interface BarSegment {
  value: number;
  color: string;
  title?: string;
}

export interface BarRow {
  key: string;
  label: string;
  title?: string;
  value: number;
  meta: ReactNode;
  badge?: ReactNode;
  color: string;
  segments?: BarSegment[];
  mono?: boolean;
  selected?: boolean;
  onClick?: () => void;
}

export function HorizontalBars({ rows, emptyText }: { rows: BarRow[]; emptyText: string }) {
  if (rows.length === 0) {
    return <p className="empty-desc">{emptyText}</p>;
  }
  const maxVal = rows.reduce((acc, r) => Math.max(acc, r.value), 0) || 1;

  return (
    <div className="hbar-list">
      {rows.map((row) => {
        const pct = Math.max(2, Math.min(100, (row.value / maxVal) * 100));
        const segTotal = row.segments?.reduce((acc, s) => acc + Math.max(0, s.value), 0) ?? 0;
        const content = (
          <>
            <div className="hbar-top">
              <div className="hbar-name-wrap">
                <span className={`hbar-name ${row.mono ? 'mono' : ''}`} title={row.title ?? row.label}>
                  {row.label}
                </span>
                {row.badge}
              </div>
              <div className="hbar-meta num">{row.meta}</div>
            </div>
            <div className="hbar-track">
              {row.segments && segTotal > 0 ? (
                <div className="hbar-segments" style={{ width: `${pct}%` }}>
                  {row.segments.map((seg, i) => {
                    if (seg.value <= 0) return null;
                    const segPct = (seg.value / segTotal) * 100;
                    return (
                      <span
                        key={i}
                        className="hbar-segment"
                        title={seg.title}
                        style={{ width: `${segPct}%`, background: seg.color }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="hbar-fill" style={{ width: `${pct}%`, background: row.color }} />
              )}
            </div>
          </>
        );

        if (row.onClick) {
          return (
            <button
              key={row.key}
              type="button"
              className={`hbar-item ${row.selected ? 'is-selected' : ''}`}
              onClick={row.onClick}
            >
              {content}
            </button>
          );
        }

        return (
          <div key={row.key} className="hbar-item">
            {content}
          </div>
        );
      })}
    </div>
  );
}
