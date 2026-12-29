import { Fragment, useEffect, useRef, useState } from 'react';
import type {
  ConversationId,
  FullTurnResult,
  SessionDetailTurn,
} from '@stats-antigravity/core/types';
import {
  formatTimeOnly,
  formatTokens,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  resolutionBadge,
  totalTokens,
} from '../../format';

type FullTurnEntry =
  | { status: 'loading' }
  | { status: 'ready'; data: FullTurnResult }
  | { status: 'error'; error: string };

function renderFullTurnBody(entry: FullTurnEntry | undefined) {
  if (!entry) return null;
  switch (entry.status) {
    case 'loading':
      return <div className="skeleton" style={{ height: 96, marginTop: 8 }} />;
    case 'error':
      return (
        <div className="banner banner-danger" style={{ marginTop: 8 }}>
          <span>{entry.error}</span>
        </div>
      );
    case 'ready':
      return entry.data.found ? (
        <pre className="json-panel mono">
          {JSON.stringify(entry.data.raw, null, 2)}
        </pre>
      ) : (
        <p className="empty-desc" style={{ marginTop: 8 }}>
          Full transcript payload is not available for this turn.
        </p>
      );
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

interface TurnsPanelProps {
  sessionId: ConversationId;
  turns: SessionDetailTurn[];
  focusedStepIndex?: number | null;
  onLoadFullTurn: (conversationId: ConversationId, stepIndex: number) => Promise<FullTurnResult>;
}

export function TurnsPanel({
  sessionId,
  turns,
  focusedStepIndex = null,
  onLoadFullTurn,
}: TurnsPanelProps) {
  const [expandedTurn, setExpandedTurn] = useState<number | null>(null);
  const [fullTurns, setFullTurns] = useState<Map<number, FullTurnEntry>>(() => new Map());
  const mountedRef = useRef(false);
  const rowRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (focusedStepIndex === null) return;
    const row = rowRefs.current.get(focusedStepIndex);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focusedStepIndex]);

  const handleInspectTurn = async (stepIndex: number) => {
    if (expandedTurn === stepIndex) {
      setExpandedTurn(null);
      return;
    }
    setExpandedTurn(stepIndex);
    const existing = fullTurns.get(stepIndex);
    if (existing?.status === 'ready' || existing?.status === 'loading') return;

    setFullTurns((prev) => {
      const next = new Map(prev);
      next.set(stepIndex, { status: 'loading' });
      return next;
    });
    try {
      const result = await onLoadFullTurn(sessionId, stepIndex);
      if (!mountedRef.current) return;
      setFullTurns((prev) => {
        const next = new Map(prev);
        next.set(stepIndex, { status: 'ready', data: result });
        return next;
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setFullTurns((prev) => {
        const next = new Map(prev);
        next.set(stepIndex, {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
        return next;
      });
    }
  };

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Time</th>
            <th>Model</th>
            <th className="align-right">Tokens</th>
            <th className="align-right">Cost</th>
            <th>Tools</th>
          </tr>
        </thead>
        <tbody>
          {turns.map((turn) => {
            const sentinel = isSentinelModel(turn.model);
            const badge = sentinel ? null : resolutionBadge(turn.resolution);
            const isExpanded = expandedTurn === turn.stepIndex;
            const fullTurnEntry = fullTurns.get(turn.stepIndex);
            return (
              <Fragment key={turn.stepIndex}>
                <tr
                  ref={(el) => {
                    if (el) rowRefs.current.set(turn.stepIndex, el);
                    else rowRefs.current.delete(turn.stepIndex);
                  }}
                  className={focusedStepIndex === turn.stepIndex ? 'is-focused' : undefined}
                >
                  <td className="num">{turn.stepIndex}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatTimeOnly(turn.createdAt)}</td>
                  <td>
                    <div className={sentinel ? '' : 'mono'} style={{ fontSize: 11 }}>
                      {modelDisplayName(turn.model)}
                    </div>
                    {sentinel ? (
                      <span className="badge badge-neutral">excluded</span>
                    ) : badge ? (
                      <span className={`badge badge-${badge.kind}`}>{badge.label}</span>
                    ) : null}
                  </td>
                  <td
                    className="align-right num"
                    title={`Input ${turn.tokens.input}, cache ${turn.tokens.cacheRead}, output ${turn.tokens.output}`}
                  >
                    {formatTokens(totalTokens(turn.tokens))}
                  </td>
                  <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                    {sentinel
                      ? 'N/A'
                      : turn.resolution.status === 'unpriced'
                        ? 'Unpriced'
                        : formatUsdMicros(turn.costMicros)}
                  </td>
                  <td>
                    <div className="tool-pills">
                      {turn.errorCount > 0 && (
                        <span className="badge badge-danger num">
                          {turn.errorCount} {turn.errorCount === 1 ? 'error' : 'errors'}
                        </span>
                      )}
                      {turn.truncatedCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleInspectTurn(turn.stepIndex)}
                        >
                          {isExpanded ? 'Hide' : 'Inspect'}
                        </button>
                      )}
                      {turn.toolNames.slice(0, 4).map((name, idx) => (
                        <span key={`${name}-${idx}`} className="badge badge-neutral mono">
                          {name}
                        </span>
                      ))}
                      {turn.toolNames.length > 4 && (
                        <span className="badge badge-neutral">
                          +{turn.toolNames.length - 4}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
                {isExpanded && (
                  <tr className="editor-row">
                    <td colSpan={6}>
                      <div className="inline-inspect-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="card-title" style={{ fontSize: 12 }}>
                            Full turn step {turn.stepIndex}
                          </span>
                          {fullTurnEntry?.status === 'ready' && (
                            <span className="badge badge-neutral mono">
                              {fullTurnEntry.data.source}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setExpandedTurn(null)}
                        >
                          Close
                        </button>
                      </div>
                      {renderFullTurnBody(fullTurnEntry)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
