import type { SessionExtrasResult } from '@stats-antigravity/core/types';
import { formatBytes, formatCount } from '../../format';

interface ArtifactsPanelProps {
  extras: SessionExtrasResult | null;
  loading: boolean;
  error: string | null;
}

export function ArtifactsPanel({ extras, loading, error }: ArtifactsPanelProps) {
  return (
    <div className="section-stack" style={{ gap: 12 }}>
      {loading && !extras && (
        <div className="skeleton" style={{ height: 120 }} />
      )}
      {error && (
        <div className="banner banner-danger">
          <span>{error}</span>
        </div>
      )}
      {extras && (
        <>
          <div className="metric-strip">
            <div className="meta-item">
              <div className="meta-label">Artifacts</div>
              <div className="meta-value num">{formatCount(extras.artifacts.length)}</div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Task logs</div>
              <div className="meta-value num">{formatCount(extras.taskLogCount)}</div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Step outputs</div>
              <div className="meta-value num">{formatCount(extras.stepOutputCount)}</div>
            </div>
            <div className="meta-item">
              <div className="meta-label">Uploaded files</div>
              <div className="meta-value num">{formatCount(extras.uploadedFileCount)}</div>
            </div>
          </div>

          <div className="section-stack" style={{ gap: 6 }}>
            <h3 className="card-title">Artifacts</h3>
            {extras.artifacts.length === 0 ? (
              <p className="empty-desc">No artifacts recorded.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Kind</th>
                      <th className="align-right">Size</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extras.artifacts.map((art) => (
                      <tr key={art.name}>
                        <td className="mono" style={{ fontSize: 11.5 }}>
                          {art.name}
                        </td>
                        <td>
                          <span className="badge badge-neutral">{art.kind}</span>
                          {art.userFacing && (
                            <span className="badge badge-info" style={{ marginLeft: 4 }}>
                              user
                            </span>
                          )}
                        </td>
                        <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                          {formatBytes(art.sizeBytes)}
                        </td>
                        <td className="card-subtitle" style={{ maxWidth: 220 }}>
                          {art.summary ?? 'None'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="section-stack" style={{ gap: 6 }}>
            <h3 className="card-title">Task logs ({formatCount(extras.taskLogCount)})</h3>
            {extras.taskLogs.length === 0 ? (
              <p className="empty-desc">No task log files recorded.</p>
            ) : (
              <div className="mcp-tool-chips">
                {extras.taskLogs.map((name) => (
                  <span key={name} className="badge badge-neutral mono">
                    {name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
