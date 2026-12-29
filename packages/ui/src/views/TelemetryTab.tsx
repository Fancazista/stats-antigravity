import { useState } from 'react';
import type { ReliabilityResult, TelemetryResult } from '@stats-antigravity/core/types';
import {
  errorCategoryLabel,
  formatCount,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
  isSentinelModel,
  modelDisplayName,
} from '../format';
import { HorizontalBars } from '../charts/HorizontalBars';

interface TelemetryTabProps {
  telemetry: TelemetryResult | null;
  reliability: ReliabilityResult | null;
  loading: boolean;
  error: string | null;
}

export function TelemetryTab({ telemetry, reliability, loading, error }: TelemetryTabProps) {
  const [section, setSection] = useState<'workflow' | 'reliability'>('workflow');

  if (loading && !telemetry && !reliability) {
    return (
      <div className="section-stack">
        <div className="skeleton" style={{ height: 64 }} />
        <div className="two-col">
          <div className="skeleton" style={{ height: 220 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
        <div className="skeleton" style={{ height: 180 }} />
      </div>
    );
  }

  return (
    <div className="section-stack" style={{ gap: 18, opacity: loading ? 0.72 : 1 }}>
      {error && (
        <div className="banner banner-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div
        className="segmented"
        role="group"
        aria-label="Telemetry section"
        style={{ alignSelf: 'flex-start' }}
      >
        <button
          type="button"
          className={`segmented-btn ${section === 'workflow' ? 'is-active' : ''}`}
          aria-pressed={section === 'workflow'}
          onClick={() => setSection('workflow')}
        >
          Workflow
        </button>
        <button
          type="button"
          className={`segmented-btn ${section === 'reliability' ? 'is-active' : ''}`}
          aria-pressed={section === 'reliability'}
          onClick={() => setSection('reliability')}
        >
          Reliability
        </button>
      </div>

      {section === 'workflow' && telemetry && <WorkflowSection telemetry={telemetry} />}
      {section === 'reliability' && reliability && <ReliabilitySection reliability={reliability} />}
    </div>
  );
}

function WorkflowSection({ telemetry }: { telemetry: TelemetryResult }) {
  const execRows = telemetry.commandExecutables.slice(0, 12).map((item) => ({
    key: item.exec,
    label: item.exec,
    mono: true,
    value: item.calls,
    color: 'var(--chart-input)',
    meta: (
      <>
        <strong>{formatCount(item.calls)}</strong>
        <span>
          {formatCount(item.sessions)} {item.sessions === 1 ? 'session' : 'sessions'}
        </span>
      </>
    ),
  }));

  const skillRows = telemetry.skillsRead.slice(0, 12).map((item) => ({
    key: item.skill,
    label: item.skill,
    mono: true,
    value: item.reads,
    color: 'var(--chart-cache)',
    meta: (
      <>
        <strong>{formatCount(item.reads)}</strong>
        <span>
          {formatCount(item.sessions)} {item.sessions === 1 ? 'session' : 'sessions'}
        </span>
      </>
    ),
  }));

  const mediaRows = telemetry.mediaByType.slice(0, 10).map((item) => ({
    key: item.mimeType,
    label: item.mimeType,
    mono: true,
    value: item.count,
    color: 'var(--chart-output)',
    meta: <strong>{formatCount(item.count)}</strong>,
  }));

  const planningRows = telemetry.planningTools.slice(0, 10).map((item) => ({
    key: item.name,
    label: item.name,
    mono: true,
    value: item.calls,
    color: 'var(--chart-ide)',
    meta: <strong>{formatCount(item.calls)}</strong>,
  }));

  return (
    <section className="section-stack" style={{ gap: 12 }}>
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h2 className="section-heading">Workflow</h2>
        <span className="card-subtitle">Tools, commands, files, and subagent activity</span>
      </div>

      <div className="metric-strip">
        <div className="meta-item">
          <div className="meta-label">Avg tools per turn</div>
          <div className="meta-value num">{telemetry.avgToolsPerTurn.toFixed(2)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Parallel turns</div>
          <div className="meta-value num">{formatCount(telemetry.parallelTurnCount)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Sandbox bypasses</div>
          <div className="meta-value num">{formatCount(telemetry.bypassSandboxCount)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Daemon commands</div>
          <div className="meta-value num">{formatCount(telemetry.daemonCommandCount)}</div>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">MCP servers</h3>
            <span className="card-subtitle">{formatCount(telemetry.mcpServers.length)} servers</span>
          </div>
          {telemetry.mcpServers.length === 0 ? (
            <p className="empty-desc">No MCP tool calls.</p>
          ) : (
            <div className="mcp-server-list">
              {telemetry.mcpServers.slice(0, 12).map((srv) => (
                <div key={srv.server} className="mcp-server-item">
                  <div className="hbar-top">
                    <span className="hbar-name mono">{srv.server}</span>
                    <span className="hbar-meta num">
                      <strong>{formatCount(srv.calls)}</strong>
                      <span>
                        {formatCount(srv.sessions)} {srv.sessions === 1 ? 'session' : 'sessions'}
                      </span>
                    </span>
                  </div>
                  {srv.tools.length > 0 && (
                    <div className="mcp-tool-chips">
                      {srv.tools.slice(0, 6).map((t) => (
                        <span key={t.name} className="badge badge-neutral mono num">
                          {t.name} {formatCount(t.calls)}
                        </span>
                      ))}
                      {srv.tools.length > 6 && (
                        <span className="badge badge-neutral num">+{srv.tools.length - 6}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Command executables</h3>
            <span className="card-subtitle">Calls</span>
          </div>
          <HorizontalBars rows={execRows} emptyText="No command calls." />
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">File extensions</h3>
            <span className="card-subtitle">Reads, edits, and writes</span>
          </div>
          {telemetry.fileExtensions.length === 0 ? (
            <p className="empty-desc">No file operations.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Extension</th>
                    <th className="align-right">Reads</th>
                    <th className="align-right">Edits</th>
                    <th className="align-right">Writes</th>
                    <th className="align-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetry.fileExtensions.slice(0, 12).map((row) => (
                    <tr key={row.ext}>
                      <td className="mono">{row.ext || 'none'}</td>
                      <td className="align-right num">{formatCount(row.reads)}</td>
                      <td className="align-right num">{formatCount(row.edits)}</td>
                      <td className="align-right num">{formatCount(row.writes)}</td>
                      <td className="align-right num" style={{ fontWeight: 500 }}>
                        {formatCount(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Skills read</h3>
            <span className="card-subtitle">Reads</span>
          </div>
          <HorizontalBars rows={skillRows} emptyText="No skill reads." />
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Subagent spawns</h3>
            <span className="card-subtitle">By type and model</span>
          </div>
          {telemetry.subagentSpawns.length === 0 ? (
            <p className="empty-desc">No subagent spawns.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Model</th>
                    <th className="align-right">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetry.subagentSpawns.slice(0, 12).map((row) => (
                    <tr key={`${row.typeName}-${row.model}`}>
                      <td className="mono">{row.typeName}</td>
                      <td className="mono" style={{ fontSize: 11.5 }}>
                        {row.model}
                      </td>
                      <td className="align-right num">{formatCount(row.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Thinking by model</h3>
            <span className="card-subtitle">Characters</span>
          </div>
          {telemetry.thinkingByModel.length === 0 ? (
            <p className="empty-desc">No thinking characters recorded.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="align-right">Turns</th>
                    <th className="align-right">Thinking chars</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetry.thinkingByModel.slice(0, 12).map((row) => (
                    <tr key={row.model}>
                      <td className={isSentinelModel(row.model) ? undefined : 'mono'} style={{ fontSize: 11.5 }}>
                        {modelDisplayName(row.model)}
                      </td>
                      <td className="align-right num">{formatCount(row.turns)}</td>
                      <td className="align-right num">{formatCount(row.thinkingChars)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {(mediaRows.length > 0 || planningRows.length > 0) && (
        <div className="two-col">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Media types</h3>
              <span className="card-subtitle">Attachments</span>
            </div>
            <HorizontalBars rows={mediaRows} emptyText="No media attachments." />
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Planning tools</h3>
              <span className="card-subtitle">Calls</span>
            </div>
            <HorizontalBars rows={planningRows} emptyText="No planning tool calls." />
          </div>
        </div>
      )}
    </section>
  );
}

function ReliabilitySection({ reliability }: { reliability: ReliabilityResult }) {
  const errorRows = reliability.errorsByCategory.map((item) => ({
    key: item.category,
    label: errorCategoryLabel(item.category),
    value: item.count,
    color:
      item.category === 'exit_code' || item.category === 'canceled'
        ? 'var(--color-text-warning, var(--fb-text-warning))'
        : 'var(--color-text-danger, var(--fb-text-danger))',
    meta: <strong>{formatCount(item.count)}</strong>,
  }));

  const { latency } = reliability;

  return (
    <section className="section-stack" style={{ gap: 12 }}>
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h2 className="section-heading">Reliability</h2>
        <span className="card-subtitle">Errors, exit codes, latency percentiles, and runtime health</span>
      </div>

      <div className="metric-strip">
        <div className="meta-item">
          <div className="meta-label">User to planner p50</div>
          <div className="meta-value num">{formatDuration(latency.userToPlannerP50Ms)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">User to planner p95</div>
          <div className="meta-value num">{formatDuration(latency.userToPlannerP95Ms)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Step p50</div>
          <div className="meta-value num">{formatDuration(latency.stepP50Ms)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Step p95</div>
          <div className="meta-value num">{formatDuration(latency.stepP95Ms)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Active session median</div>
          <div className="meta-value num">{formatDuration(latency.medianActiveSessionMs)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Active session p95</div>
          <div className="meta-value num">{formatDuration(latency.p95ActiveSessionMs)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Idle gaps</div>
          <div className="meta-value num">{formatCount(latency.idleGapCount)}</div>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Error categories</h3>
            <span className="card-subtitle num">{formatCount(reliability.totalErrors)} total</span>
          </div>
          <HorizontalBars rows={errorRows} emptyText="No error events." />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Non-zero exit codes</h3>
            <span className="card-subtitle num">
              {formatCount(reliability.nonZeroExitCount)} total
            </span>
          </div>
          {reliability.exitCodes.length === 0 ? (
            <p className="empty-desc">No non-zero exit codes.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th className="align-right">Total</th>
                    <th className="align-right">Field</th>
                    <th className="align-right">Regex</th>
                  </tr>
                </thead>
                <tbody>
                  {reliability.exitCodes.slice(0, 12).map((row) => (
                    <tr key={row.code}>
                      <td className="mono">{row.code}</td>
                      <td className="align-right num" style={{ fontWeight: 500 }}>
                        {formatCount(row.count)}
                      </td>
                      <td className="align-right num">{formatCount(row.fieldCount)}</td>
                      <td className="align-right num">{formatCount(row.regexCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="metric-strip">
        <div className="meta-item">
          <div className="meta-label">Truncated events</div>
          <div className="meta-value num">{formatCount(reliability.truncatedEvents)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Crash count</div>
          <div className="meta-value num">{formatCount(reliability.crashCount)}</div>
        </div>
        <div className="meta-item">
          <div className="meta-label">Daemon versions</div>
          <div className="meta-value num">{formatCount(reliability.daemonVersions.length)}</div>
        </div>
      </div>

      {reliability.daemonVersions.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Daemon version</th>
                <th className="align-right">Hubs</th>
                <th className="align-right">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {reliability.daemonVersions.map((dv) => (
                <tr key={dv.version}>
                  <td className="mono">{dv.version}</td>
                  <td className="align-right num">{formatCount(dv.count)}</td>
                  <td className="align-right" title={formatDateTime(dv.lastSeenAt)}>
                    {formatRelativeTime(dv.lastSeenAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
