import { useEffect, useRef } from 'react';
import type { PricingStatus } from '@stats-antigravity/core/types';
import { formatDuration, formatRelativeTime } from '../format';
import { DatabaseIcon, RefreshIcon } from './Icons';

interface SyncMenuProps {
  pricingStatus: PricingStatus | undefined;
  indexedAt: string | undefined;
  indexDurationMs: number | undefined;
  connected: boolean;
  refreshingPrices: boolean;
  reindexing: boolean;
  onRefreshPrices: () => void;
  onReindex: () => void;
}

export function SyncMenu({
  pricingStatus,
  indexedAt,
  indexDurationMs,
  connected,
  refreshingPrices,
  reindexing,
  onRefreshPrices,
  onReindex,
}: SyncMenuProps) {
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

  const dotClass = pricingStatus?.lastError
    ? 'is-error'
    : pricingStatus?.isStale || pricingStatus?.lastSource === 'seed'
      ? 'is-stale'
      : '';

  const pricingSummary = pricingStatus
    ? pricingStatus.lastSource
      ? `Pricing: ${pricingStatus.lastSource}, ${pricingStatus.lastSuccessAt ? formatRelativeTime(pricingStatus.lastSuccessAt) : 'offline'}`
      : 'Pricing: offline'
    : 'Pricing: loading...';

  const indexSummary = indexedAt
    ? `Indexed ${formatRelativeTime(indexedAt)}${indexDurationMs !== undefined ? ` (${formatDuration(indexDurationMs)})` : ''}`
    : 'Index: loading...';

  const triggerTitle = pricingStatus?.lastError
    ? `Pricing failed. ${pricingStatus.lastError}`
    : pricingStatus?.lastSuccessAt
      ? `Prices updated ${pricingStatus.lastSuccessAt}`
      : 'Sync status and actions';

  return (
    <details ref={detailsRef} className="popover-menu">
      <summary className="btn popover-trigger" title={triggerTitle}>
        <span className={`freshness-dot ${dotClass}`} aria-hidden="true" />
        <span>Sync</span>
      </summary>
      <div className="popover-panel">
        <div className="popover-status">
          <span>{pricingSummary}</span>
          <span>{indexSummary}</span>
          {pricingStatus?.lastError && (
            <span className="popover-status-error">{pricingStatus.lastError}</span>
          )}
        </div>
        <div className="popover-actions">
          <button
            type="button"
            className="btn"
            disabled={!connected || refreshingPrices}
            onClick={onRefreshPrices}
          >
            <RefreshIcon spinning={refreshingPrices} />
            <span>{refreshingPrices ? 'Refreshing...' : 'Refresh prices'}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={!connected || reindexing}
            onClick={onReindex}
          >
            <DatabaseIcon spinning={reindexing} />
            <span>{reindexing ? 'Indexing...' : 'Reindex'}</span>
          </button>
        </div>
      </div>
    </details>
  );
}
