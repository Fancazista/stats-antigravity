import type { ConversationId, SessionDetailResult } from '@stats-antigravity/core/types';
import {
  formatTokens,
  formatUsdMicros,
  sessionKindLabel,
  totalTokens,
} from '../../format';

interface SubagentsPanelProps {
  subagents: SessionDetailResult['subagents'];
  sideQuestions: SessionDetailResult['sideQuestions'];
  onSelectSession: (id: ConversationId) => void;
}

export function SubagentsPanel({
  subagents,
  sideQuestions,
  onSelectSession,
}: SubagentsPanelProps) {
  const totalCount = subagents.length + sideQuestions.length;

  return (
    <div className="section-stack" style={{ gap: 12 }}>
      {subagents.length > 0 && (
        <div className="section-stack" style={{ gap: 6 }}>
          <h3 className="card-title">Subagents ({subagents.length})</h3>
          <div className="subagent-list">
            {subagents.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className="subagent-row"
                onClick={() => onSelectSession(sub.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="session-title-text">
                    {sub.title || sub.role || sub.agentName || sub.id.slice(0, 12)}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 3 }}>
                    {sub.role && (
                      <span className="badge badge-info">{sub.role}</span>
                    )}
                    {sub.agentName && sub.agentName !== sub.role && (
                      <span className="badge badge-neutral">{sub.agentName}</span>
                    )}
                    {sub.nestingDepth > 0 && (
                      <span className="badge badge-neutral num">
                        depth {sub.nestingDepth}
                      </span>
                    )}
                    {sub.subagentState && (
                      <span
                        className={`badge ${sub.subagentState === 'alive' ? 'badge-exact' : 'badge-neutral'}`}
                      >
                        {sub.subagentState}
                      </span>
                    )}
                  </div>
                </div>
                <div className="hbar-meta num">
                  <span>{formatTokens(totalTokens(sub.tokens))}</span>
                  <strong>{formatUsdMicros(sub.costMicros)}</strong>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {sideQuestions.length > 0 && (
        <div className="section-stack" style={{ gap: 6 }}>
          <h3 className="card-title">Side questions ({sideQuestions.length})</h3>
          <div className="subagent-list">
            {sideQuestions.map((sq) => (
              <button
                key={sq.id}
                type="button"
                className="subagent-row"
                onClick={() => onSelectSession(sq.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="session-title-text">
                    {sq.title || sq.id.slice(0, 12)}
                  </div>
                  <span className="badge badge-info" style={{ marginTop: 3 }}>
                    {sessionKindLabel('side_question')}
                  </span>
                </div>
                <div className="hbar-meta num">
                  <span>{formatTokens(totalTokens(sq.tokens))}</span>
                  <strong>{formatUsdMicros(sq.costMicros)}</strong>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {totalCount === 0 && (
        <p className="empty-desc">No subagents or side questions linked to this session.</p>
      )}
    </div>
  );
}
