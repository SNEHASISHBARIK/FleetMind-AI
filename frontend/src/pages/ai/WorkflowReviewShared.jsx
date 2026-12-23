import { RefreshCw, CheckCircle, Clock, AlertTriangle, Play } from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import { useFleetMindAuth } from '../../hooks/useFleetMindAuth.js';
import '../../styles/vehicles.css';
import '../../styles/vehicles-live.css';
import '../../styles/ai-command-live.css';
import '../../styles/workflow-review-live.css';

import { label } from '../../utils/workflow.js';
const STATUS = {
  RUNNING: 'Running',
  AWAITING_APPROVAL: 'Awaiting review',
  SUCCEEDED: 'Completed / approved',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
export function SessionGate({ component: Component }) {
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Component
      key={session.organization.id + ':' + session.memberId + ':' + session.role}
      role={session.role}
    />
  ) : (
    <GlassCard>Checking session…</GlassCard>
  );
}
export function Status({ value }) {
  return (
    <span className="fm-wf-status" data-status={value}>
      {STATUS[value] || value}
    </span>
  );
}
export function Refresh({ onClick, disabled }) {
  return (
    <button
      type="button"
      aria-label="Refresh records"
      title="Refresh"
      className="icon-button"
      onClick={onClick}
      disabled={disabled}
    >
      <RefreshCw size={17} />
    </button>
  );
}
export function Pager({ page, setPage, hasNext, disabled }) {
  return (
    <div className="fm-ai-pagination">
      <button
        type="button"
        className="icon-button"
        disabled={page === 1 || disabled}
        onClick={() => setPage(page - 1)}
      >
        Previous
      </button>
      <span>Page {page}</span>
      <button
        type="button"
        className="icon-button"
        disabled={!hasNext || disabled}
        onClick={() => setPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
export function Steps({ run }) {
  const expected = run?.input?.steps || [],
    actual = run?.agentRuns || [];
  return (
    <div className="fm-wf-steps">
      {expected.map((id, i) => {
        const row = actual.find((r) => r.input?.index === i);
        const status = row?.status || (run.status === 'RUNNING' ? 'QUEUED' : 'NOT_RUN');
        const Icon =
          status === 'SUCCEEDED'
            ? CheckCircle
            : status === 'FAILED'
              ? AlertTriangle
              : status === 'RUNNING'
                ? Play
                : Clock;
        return (
          <div className="fm-wf-step" key={i}>
            <span className="fm-ai-agent-icon">
              <Icon size={19} />
            </span>
            <div>
              <strong>{label(id)}</strong>
              <small>
                {status === 'SUCCEEDED'
                  ? 'Completed'
                  : status === 'QUEUED'
                    ? 'Waiting'
                    : status === 'NOT_RUN'
                      ? 'Not run'
                      : STATUS[status] || status}
              </small>
              {row?.output?.answer && (
                <details>
                  <summary>
                    View analysis · {row.output.source === 'GEMINI' ? 'Gemini' : 'Local'}
                  </summary>
                  <p className="fm-ai-run-result">{row.output.answer}</p>
                </details>
              )}
              {row?.error && <small className="vehicle-live-error">{row.error}</small>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
