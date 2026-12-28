import type { SessionExtrasResult } from '@stats-antigravity/core/types';
import { formatCount } from '../../format';

interface ChaptersPanelProps {
  extras: SessionExtrasResult | null;
  loading: boolean;
  error: string | null;
}

export function ChaptersPanel({ extras, loading, error }: ChaptersPanelProps) {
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
          <div className="section-stack" style={{ gap: 6 }}>
            <h3 className="card-title">Chapters ({extras.chapters.length})</h3>
            {extras.chapters.length === 0 ? (
              <p className="empty-desc">No chapters recorded for this session.</p>
            ) : (
              <div className="mcp-server-list">
                {extras.chapters.map((ch, idx) => (
                  <div key={`${ch.title}-${idx}`} className="mcp-server-item">
                    <div className="hbar-top">
                      <span className="hbar-name">{ch.title}</span>
                      {(ch.startStep !== null || ch.endStep !== null) && (
                        <span className="card-subtitle num">
                          Step {ch.startStep ?? 0} to {ch.endStep ?? ch.startStep ?? 0}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="section-stack" style={{ gap: 6 }}>
            <h3 className="card-title">Message edges ({extras.messageEdges.length})</h3>
            {extras.messageEdges.length === 0 ? (
              <p className="empty-desc">No inter-agent messages recorded.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sender</th>
                      <th>Recipient</th>
                      <th>Priority</th>
                      <th>Tool</th>
                      <th className="align-right">Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extras.messageEdges.map((edge, idx) => (
                      <tr key={`${edge.sender}-${edge.recipient}-${idx}`}>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {edge.sender}
                        </td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {edge.recipient}
                        </td>
                        <td>{edge.priority ?? 'None'}</td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {edge.sourceTool ?? 'None'}
                        </td>
                        <td className="align-right num">{formatCount(edge.count)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
