import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, CheckCircle, XCircle, ArrowLeft } from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import * as api from '../../services/workflowReviewApi.js';
import { SessionGate, Status, Refresh, Pager, Steps } from './WorkflowReviewShared.jsx';
import { approverRoles, date } from '../../utils/workflow.js';
import { useRecords } from '../../hooks/useRecords.js';
function Workspace({ role }) {
  const data = useRecords(api.reviews),
    [selected, S] = useState(''),
    [notes, N] = useState(''),
    [error, E] = useState(''),
    [notice, Q] = useState(''),
    [busy, B] = useState(false);
  const pending = useRef(false),
    canDecide = approverRoles.includes(role);
  const item = data.result.items.find((r) => r.id === selected) || data.result.items[0];
  function choose(id) {
    S(id);
    N('');
    E('');
    Q('');
  }
  async function decide(decision) {
    if (pending.current || !canDecide || !item || item.status !== 'PENDING') return;
    if (
      !window.confirm(
        (decision === 'APPROVED' ? 'Approve' : 'Reject') +
          ' this analysis review? This records a decision only; no fleet changes will be executed.',
      )
    )
      return;
    pending.current = true;
    B(true);
    E('');
    Q('');
    try {
      await api.decideReview(item.id, { decision, note: selected === item.id ? notes : '' });
      N('');
      Q(
        decision === 'APPROVED'
          ? 'Analysis approved. Decision saved to PostgreSQL.'
          : 'Analysis rejected. Decision saved to PostgreSQL.',
      );
      data.refresh();
    } catch (e) {
      E(e.message || 'Unable to record decision.');
      data.refresh();
    } finally {
      pending.current = false;
      B(false);
    }
  }
  return (
    <div className="vehicle-page fm-ai-page fm-wf-page">
      <div className="welcome">
        <div>
          <h1>Approvals</h1>
          <p>Review workflow findings and record human decisions.</p>
        </div>
        <div className="fm-ai-actions">
          <Link className="vehicle-primary" to="/ai/workflows">
            <ArrowLeft size={16} /> Workflows
          </Link>
          <Refresh
            onClick={() => {
              E('');
              data.refresh();
            }}
            disabled={busy}
          />
        </div>
      </div>
      {(error || data.error) && (
        <p className="vehicle-live-error" role="alert">
          {error || data.error}
        </p>
      )}
      {notice && (
        <p className="fm-ai-success" role="status">
          {notice}
        </p>
      )}
      <div className="fm-wf-grid fm-wf-review-grid">
        <GlassCard>
          <div className="panel-heading">
            <h2>
              <ShieldCheck size={20} /> Review requests
            </h2>
            <small>Saved records</small>
          </div>
          {data.result.items.length ? (
            data.result.items.map((r) => (
              <button
                type="button"
                className={'fm-wf-review-item ' + (item?.id === r.id ? 'selected' : '')}
                key={r.id}
                onClick={() => choose(r.id)}
                disabled={busy}
              >
                <div>
                  <strong>{r.title}</strong>
                  <small>{date(r.createdAt)}</small>
                </div>
                <Status value={r.status} />
              </button>
            ))
          ) : (
            <p>
              {data.loading ? 'Loading requests…' : 'Run an agent workflow to create a review request.'}
            </p>
          )}
          <Pager {...data} hasNext={data.result.hasNext} disabled={busy || data.loading} />
        </GlassCard>
        <GlassCard>
          <div className="panel-heading">
            <h2>Review details</h2>
            {item && <Status value={item.status} />}
          </div>
          {item ? (
            <>
              <h3>{item.title}</h3>
              <p className="vehicle-live-note">
                Facts captured: {date(item.workflowRun?.output?.capturedAt)}
              </p>
              <Steps run={item.workflowRun} />
              <div className="fm-wf-form">
                {item.status === 'PENDING' ? (
                  canDecide ? (
                    <>
                      <label>
                        Decision note (optional)
                        <textarea
                          maxLength={500}
                          rows={3}
                          value={selected === item.id ? notes : ''}
                          disabled={busy}
                          onChange={(e) => {
                            S(item.id);
                            N(e.target.value);
                          }}
                          placeholder="Record your reasoning…"
                        />
                      </label>
                      <div className="fm-ai-actions">
                        <button
                          type="button"
                          className="vehicle-primary"
                          disabled={busy || data.loading}
                          onClick={() => decide('APPROVED')}
                        >
                          <CheckCircle size={17} /> Approve analysis
                        </button>
                        <button
                          type="button"
                          className="fm-wf-secondary fm-wf-reject"
                          disabled={busy || data.loading}
                          onClick={() => decide('REJECTED')}
                        >
                          <XCircle size={17} /> Reject
                        </button>
                      </div>
                    </>
                  ) : (
                    <p>An owner, admin or manager can decide this request.</p>
                  )
                ) : (
                  <div>
                    <strong>Decision recorded {date(item.decidedAt)}</strong>
                    <p className="fm-ai-run-result">{item.decisionNote || 'No additional note.'}</p>
                  </div>
                )}
                <small>
                  Approval acknowledges the recommendations. It does not assign drivers, dispatch
                  shipments, modify routes or schedule repairs.
                </small>
              </div>
            </>
          ) : (
            <p>Select a request to inspect its analysis.</p>
          )}
        </GlassCard>
      </div>
      <p className="vehicle-live-note">
        Only live workflow review requests appear here. Older browser-only demo approvals are not
        imported.
      </p>
    </div>
  );
}
export default function Approvals() {
  return <SessionGate component={Workspace} />;
}
