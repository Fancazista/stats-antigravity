import { type ReactNode, useEffect, useRef } from 'react';
import type { FilterToggleKey } from '../hooks/useFilterState';

export interface FilterToggleItem {
  key: FilterToggleKey;
  label: string;
  checked: boolean;
}

interface FiltersPopoverProps {
  toggles: FilterToggleItem[];
  activeCount: number;
  onToggleChange: (key: FilterToggleKey, checked: boolean) => void;
  mobileSelects?: ReactNode;
}

export function FiltersPopover({
  toggles,
  activeCount,
  onToggleChange,
  mobileSelects,
}: FiltersPopoverProps) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const el = detailsRef.current;
      if (!el?.open) return;
      if (event.target instanceof Node && !el.contains(event.target)) {
        el.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const el = detailsRef.current;
      if (!el?.open || event.key !== 'Escape') return;
      el.open = false;
      el.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <details ref={detailsRef} className="popover-menu">
      <summary className="btn popover-trigger">
        <span>Filters</span>
        {activeCount > 0 && <span className="tab-count num">{activeCount}</span>}
      </summary>
      <div className="popover-panel">
        {mobileSelects && <div className="popover-mobile-selects">{mobileSelects}</div>}
        <div className="popover-checks">
          {toggles.map((item) => (
            <label key={item.key} className="popover-check">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => onToggleChange(item.key, e.target.checked)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </div>
    </details>
  );
}
