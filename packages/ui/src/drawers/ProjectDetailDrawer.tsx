import { useState } from 'react';
import type {
  ConversationId,
  ProjectDetailResult,
  SchemaBoundary,
} from '@stats-antigravity/core/types';
import {
  formatCount,
  formatPercent,
  formatShortDate,
  formatTokens,
  formatUsdMicros,
  projectSourceLabel,
  surfaceLabel,
  totalTokens,
} from '../format';
import { buildModelBarRows, buildToolBarRows } from '../charts/barRows';
import type { ChartMetric } from '../charts/chartUtils';
import { DailyChart } from '../charts/DailyChart';
import { HorizontalBars } from '../charts/HorizontalBars';
import { DrawerShell } from '../components/DrawerShell';
import { MetricToggle } from '../components/MetricToggle';

interface ProjectDetailDrawerProps {
  detail: ProjectDetailResult | null;
  loading: boolean;
  error: string | null;
  isTopmost: boolean;
  schemaBoundaries: SchemaBoundary[];
  onClose: () => void;
  onSelectSession: (id: ConversationId) => void;
}

export function ProjectDetailDrawer({
  detail,
  loading,
  error,
  isTopmost,
  schemaBoundaries,
  onClose,
  onSelectSession,
}: ProjectDetailDrawerProps) {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('tokens');

  const project = detail?.project;

  const modelRows = detail ? buildModelBarRows(detail.models, { limit: 8 }) : [];

  const toolRows = detail ? buildToolBarRows(detail.tools, 8) : [];

  return (
    <DrawerShell
      ariaLabel="Project details"
      title={project ? project.name : 'Project detail'}
      isTopmost={isTopmost}
      onClose={onClose}
      badges={
        project && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            <span className="badge badge-neutral">{projectSourceLabel(project.source)}</span>
            <span className="badge badge-neutral num">
              {formatCount(project.sessions)} sessions
            </span>
            {project.errorCount > 0 && (
              <span className="badge badge-danger num">
                {formatCount(project.errorCount)} errors
              </span>
            )}
            {project.nonZeroExitCount > 0 && (
              <span className="badge badge-seed num">
                {formatCount(project.nonZeroExitCount)} exits
              </span>
            )}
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
              <div className="skeleton" style={{ height: 84 }} />
              <div className="skeleton" style={{ height: 180 }} />
              <div className="skeleton" style={{ height: 180 }} />
            </div>
          )}

          {detail && project && (
            <>
              <div className="meta-grid">
                <div className="meta-item">
                  <div className="meta-label">Total tokens</div>
                  <div className="meta-value num">{formatTokens(totalTokens(project.tokens))}</div>
                  <div className="meta-sub num">
                    Input {formatTokens(project.tokens.input)}, cache{' '}
                    {formatTokens(project.tokens.cacheRead)}, output{' '}
                    {formatTokens(project.tokens.output)}
                  </div>
                </div>
                <div className="meta-item">
                  <div className="meta-label">Estimated API cost</div>
                  <div className="meta-value num">{formatUsdMicros(project.costMicros)}</div>
                  {totalTokens(project.unpricedTokens) > 0 && (
                    <div className="meta-sub num">
                      {formatTokens(totalTokens(project.unpricedTokens))} unpriced
                    </div>
                  )}
                </div>
                <div className="meta-item">
                  <div className="meta-label">Sessions</div>
                  <div className="meta-value num">{formatCount(project.sessions)}</div>
                  <div className="meta-sub num">
                    {formatCount(project.rootSessions)} root, {formatCount(project.subagentSessions)}{' '}
                    subagents, {formatCount(project.turns)} turns
                  </div>
                </div>
                <div className="meta-item">
                  <div className="meta-label">Cache hit rate</div>
                  <div className="meta-value num">{formatPercent(project.cacheHitRate)}</div>
                </div>
                {(project.unattributedTokens > 0 || project.checkpointTokens > 0) && (
                  <div className="meta-item">
                    <div className="meta-label">Excluded tokens</div>
                    <div className="meta-value num">
                      {formatTokens(project.unattributedTokens + project.checkpointTokens)}
                    </div>
                    <div className="meta-sub num">
                      Unattributed {formatTokens(project.unattributedTokens)}, checkpoints{' '}
                      {formatTokens(project.checkpointTokens)}
                    </div>
                  </div>
                )}
              </div>

              {detail.environments.length > 0 && (
                <div className="section-stack" style={{ gap: 6 }}>
                  <h3 className="card-title">Environments</h3>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Environment</th>
                          <th className="align-right">Sessions</th>
                          <th className="align-right">Tokens</th>
                          <th className="align-right">API cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.environments.map((env) => (
                          <tr key={env.name}>
                            <td className="mono" style={{ fontSize: 11.5 }}>
                              {env.name}
                            </td>
                            <td className="align-right num">{formatCount(env.sessions)}</td>
                            <td className="align-right num">{formatTokens(env.tokens)}</td>
                            <td className="align-right num">{formatUsdMicros(env.costMicros)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="card" style={{ padding: '12px 14px' }}>
                <div className="card-header" style={{ marginBottom: 8 }}>
                  <h3 className="card-title">Daily usage</h3>
                  <MetricToggle
                    value={chartMetric}
                    onChange={setChartMetric}
                    ariaLabel="Project chart metric"
                  />
                </div>
                <DailyChart
                  data={detail.daily}
                  metric={chartMetric}
                  schemaBoundaries={schemaBoundaries}
                  height={176}
                />
              </div>

              <div className="two-col">
                <div className="section-stack" style={{ gap: 6 }}>
                  <h3 className="card-title">Top models</h3>
                  <HorizontalBars rows={modelRows} emptyText="No model calls." />
                </div>
                <div className="section-stack" style={{ gap: 6 }}>
                  <h3 className="card-title">Top tools</h3>
                  <HorizontalBars rows={toolRows} emptyText="No tool calls." />
                </div>
              </div>

              <div className="section-stack" style={{ gap: 6 }}>
                <h3 className="card-title">Top sessions</h3>
                {detail.topSessions.length === 0 ? (
                  <p className="empty-desc">No sessions for this project.</p>
                ) : (
                  <div className="subagent-list">
                    {detail.topSessions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="subagent-row"
                        onClick={() => onSelectSession(s.id)}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="session-title-text">
                            {s.title.trim() || s.preview.trim() || 'Untitled session'}
                          </div>
                          <div className="card-subtitle">
                            {surfaceLabel(s.surface)}, {formatShortDate(s.lastEventAt)},{' '}
                            {formatCount(s.plannerTurns)} turns
                          </div>
                        </div>
                        <div className="hbar-meta num">
                          <span>{formatTokens(totalTokens(s.tokens))}</span>
                          <strong>{formatUsdMicros(s.costMicros)}</strong>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
    </DrawerShell>
  );
}
