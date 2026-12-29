import { useEffect, useState } from 'react';
import type {
  ConversationId,
  FullTurnResult,
  SessionDetailResult,
  SessionExtrasResult,
} from '@stats-antigravity/core/types';
import {
  formatCount,
  formatDateTime,
  formatDuration,
  formatTokens,
  formatUsdMicros,
  isSentinelModel,
  modelDisplayName,
  projectLabel,
  sessionKindLabel,
  surfaceLabel,
  totalTokens,
} from '../../format';
import type { ChartMetric } from '../../charts/chartUtils';
import { TurnChart } from '../../charts/TurnChart';
import { DrawerShell } from '../../components/DrawerShell';
import { MetricToggle } from '../../components/MetricToggle';
import { ArtifactsPanel } from './ArtifactsPanel';
import { ChaptersPanel } from './ChaptersPanel';
import { SubagentsPanel } from './SubagentsPanel';
import { TurnsPanel } from './TurnsPanel';

type DrawerTabId = 'turns' | 'subagents' | 'chapters' | 'artifacts';

interface SessionDetailDrawerProps {
  detail: SessionDetailResult | null;
  loading: boolean;
  error: string | null;
  extras: SessionExtrasResult | null;
  extrasLoading: boolean;
  extrasError: string | null;
  onLoadFullTurn: (conversationId: ConversationId, stepIndex: number) => Promise<FullTurnResult>;
  onClose: () => void;
  onSelectSession: (id: ConversationId) => void;
}

export function SessionDetailDrawer({
  detail,
  loading,
  error,
  extras,
  extrasLoading,
  extrasError,
  onLoadFullTurn,
  onClose,
  onSelectSession,
}: SessionDetailDrawerProps) {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('tokens');
  const [drawerTab, setDrawerTab] = useState<DrawerTabId>('turns');
  const [selectedStepIndex, setSelectedStepIndex] = useState<number | null>(null);

  const sessionId = detail?.session.id ?? null;
  useEffect(() => {
    setDrawerTab('turns');
    setSelectedStepIndex(null);
  }, [sessionId]);

  const session = detail?.session;
  const subCount = (detail?.subagents.length ?? 0) + (detail?.sideQuestions.length ?? 0);
  const chapterEdgeCount = (extras?.chapters.length ?? 0) + (extras?.messageEdges.length ?? 0);
  const artifactTotalCount = (extras?.artifacts.length ?? 0) + (extras?.taskLogCount ?? 0);

  return (
    <DrawerShell
      ariaLabel="Session details"
      title={session ? session.title.trim() || 'Untitled session' : 'Session detail'}
      elevated
      onClose={onClose}
      badges={
        session && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            <span className="badge badge-neutral">{surfaceLabel(session.surface)}</span>
            {session.sessionKind !== 'root' && (
              <span className="badge badge-info">
                {session.sessionKind === 'subagent'
                  ? session.role || session.agentName || 'Subagent'
                  : sessionKindLabel(session.sessionKind)}
              </span>
            )}
            {session.subagentState && (
              <span
                className={`badge ${session.subagentState === 'alive' ? 'badge-exact' : 'badge-neutral'}`}
              >
                {session.subagentState}
              </span>
            )}
            {session.errorCount > 0 && (
              <span className="badge badge-danger num">
                {formatCount(session.errorCount)} errors
              </span>
            )}
            {session.nonZeroExitCount > 0 && (
              <span className="badge badge-seed num">
                {formatCount(session.nonZeroExitCount)} exits
              </span>
            )}
            {extras?.hasFullTranscript && (
              <span className="badge badge-exact">full transcript</span>
            )}
            <span className="badge badge-neutral mono" title={session.id}>
              {session.id.slice(0, 10)}
            </span>
          </div>
        )
      }
    >
      {error && (
        <div className="banner banner-danger">
          <span>{error}</span>
        </div>
      )}

      {loading && !detail && (
        <div className="section-stack">
          <div className="skeleton" style={{ height: 96 }} />
          <div className="skeleton" style={{ height: 140 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
      )}

      {detail && session && (
        <>
          <div className="meta-grid">
            <div className="meta-item">
              <div className="meta-label">Project</div>
              <div className="meta-value" title={session.projectId ?? undefined}>
                {session.projectName || (session.projectId ? projectLabel(session.projectId) : 'None')}
              </div>
              {session.environmentName && (
                <div className="meta-sub">{session.environmentName}</div>
              )}
            </div>
            <div className="meta-item">
              <div className="meta-label">Tokens</div>
              <div className="meta-value num">{formatTokens(totalTokens(session.tokens))}</div>
              <div className="meta-sub num">
                Input {formatTokens(session.tokens.input)}, cache{' '}
                {formatTokens(session.tokens.cacheRead)}, output{' '}
                {formatTokens(session.tokens.output)}
              </div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Estimated API cost</div>
              <div className="meta-value num">{formatUsdMicros(session.costMicros)}</div>
              {totalTokens(session.unpricedTokens) > 0 && (
                <div className="meta-sub num">
                  {formatTokens(totalTokens(session.unpricedTokens))} unpriced
                </div>
              )}
            </div>
            <div className="meta-item">
              <div className="meta-label">Active time</div>
              <div className="meta-value num">{formatDuration(session.activeMs)}</div>
              <div className="meta-sub num">
                Wall {formatDuration(session.wallMs)}, {formatCount(session.idleGapCount)} idle gaps
              </div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Thinking</div>
              <div className="meta-value num">{formatCount(session.thinkingChars)} chars</div>
              <div className="meta-sub num">
                {formatCount(session.mediaCount)} media
                {session.truncatedCount > 0 ? `, ${formatCount(session.truncatedCount)} truncated` : ''}
              </div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Time window</div>
              <div className="meta-value">{formatDateTime(session.lastEventAt)}</div>
              {session.firstEventAt && (
                <div className="meta-sub">Started {formatDateTime(session.firstEventAt)}</div>
              )}
            </div>
          </div>

          {(session.unattributedTokens > 0 || session.checkpointTokens > 0) && (
            <div className="card-subtitle num">
              Excluded tokens include {formatTokens(session.unattributedTokens)} unattributed and{' '}
              {formatTokens(session.checkpointTokens)} checkpoints.
            </div>
          )}

          {session.models.length > 0 && (
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {session.models.map((m) => (
                <span
                  key={m}
                  className={`badge badge-neutral ${isSentinelModel(m) ? '' : 'mono'}`}
                >
                  {modelDisplayName(m)}
                </span>
              ))}
            </div>
          )}

          {detail.turns.length > 0 && (
            <div className="card" style={{ padding: '12px 14px' }}>
              <div className="card-header" style={{ marginBottom: 8 }}>
                <h3 className="card-title">Per-turn usage</h3>
                <MetricToggle
                  value={chartMetric}
                  onChange={setChartMetric}
                  ariaLabel="Turn chart metric"
                />
              </div>
              <TurnChart
                turns={detail.turns}
                metric={chartMetric}
                selectedStepIndex={selectedStepIndex}
                onSelectTurn={(stepIndex) => {
                  setSelectedStepIndex(stepIndex);
                  setDrawerTab('turns');
                }}
              />
            </div>
          )}

          <div className="tabs drawer-tabs" role="tablist" aria-label="Session sections">
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'turns'}
              className={`tab-btn ${drawerTab === 'turns' ? 'is-active' : ''}`}
              onClick={() => setDrawerTab('turns')}
            >
              <span>Turns</span>
              <span className="tab-count num">{formatCount(detail.turns.length)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'subagents'}
              className={`tab-btn ${drawerTab === 'subagents' ? 'is-active' : subCount === 0 ? 'is-dim' : ''}`}
              onClick={() => setDrawerTab('subagents')}
            >
              <span>Subagents</span>
              <span className="tab-count num">{formatCount(subCount)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'chapters'}
              className={`tab-btn ${drawerTab === 'chapters' ? 'is-active' : chapterEdgeCount === 0 ? 'is-dim' : ''}`}
              onClick={() => setDrawerTab('chapters')}
            >
              <span>Chapters</span>
              <span className="tab-count num">{formatCount(chapterEdgeCount)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'artifacts'}
              className={`tab-btn ${drawerTab === 'artifacts' ? 'is-active' : artifactTotalCount === 0 ? 'is-dim' : ''}`}
              onClick={() => setDrawerTab('artifacts')}
            >
              <span>Artifacts</span>
              <span className="tab-count num">{formatCount(artifactTotalCount)}</span>
            </button>
          </div>

          <div hidden={drawerTab !== 'turns'}>
            <TurnsPanel
              key={session.id}
              sessionId={session.id}
              turns={detail.turns}
              focusedStepIndex={selectedStepIndex}
              onLoadFullTurn={onLoadFullTurn}
            />
          </div>

          {drawerTab === 'subagents' && (
            <SubagentsPanel
              subagents={detail.subagents}
              sideQuestions={detail.sideQuestions}
              onSelectSession={onSelectSession}
            />
          )}

          {drawerTab === 'chapters' && (
            <ChaptersPanel
              extras={extras}
              loading={extrasLoading}
              error={extrasError}
            />
          )}

          {drawerTab === 'artifacts' && (
            <ArtifactsPanel
              extras={extras}
              loading={extrasLoading}
              error={extrasError}
            />
          )}
        </>
      )}
    </DrawerShell>
  );
}
