import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Workflow, Play, Square, ArrowRight, ShieldCheck } from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import * as api from '../../services/workflowReviewApi.js';
import { SessionGate, Status, Refresh, Pager, Steps } from './WorkflowReviewShared.jsx';
import { writeRoles, title, label, date } from '../../utils/workflow.js';
import { useRecords } from '../../hooks/useRecords.js';

function Workspace({ role }) {
  const data = useRecords(api.runs, true),
    [catalog, C] = useState(null),
    [choice, S] = useState('fleet'),
    [mode, M] = useState('LOCAL'),
    [consent, A] = useState(false),
    [selected, I] = useState(''),
    [error, E] = useState(''),
    [notice, N] = useState(''),
    [busy, B] = useState(false);
  const pending = useRef(false);
  const canWrite = writeRoles.includes(role);
  const fetchCatalog = () =>
    api
      .templates()
      .then(C)
      .catch((e) => E(e.message));
  useEffect(() => {
    let active = true;
    api
      .templates()
      .then((v) => {
        if (active) C(v);
      })
      .catch((e) => {
        if (active) E(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const definition = catalog?.templates.find((t) => t.id === choice);
  const run = data.result.items.find((r) => r.id === selected) || data.result.items[0];
  const activeRun = data.result.items.some((r) => r.status === 'RUNNING');
  const refresh = () => {
    data.refresh();
    fetchCatalog();
    E('');
  };
  async function act(fn) {
    if (pending.current) return;
    pending.current = true;
    B(true);
    E('');
    N('');
    try {
      await fn();
    } catch (e) {
      E(e.message || 'Workflow action failed.');
      data.refresh();
    } finally {
      pending.current = false;
      B(false);
    }
  }
  function start() {
    if (
      !canWrite ||
      !definition ||
      busy ||
      activeRun ||
      !catalog?.service.connected ||
      (mode === 'GEMINI' && (!consent || !catalog.service.gemini))
    )
      return;
    act(async () => {
      const r = await api.startWorkflow({
        template: choice,
        mode,
        allowExternal: mode === 'GEMINI' && consent,
      });
      A(false);
      I(r.id);
      data.setPage(1);
      data.refresh();
      N('Workflow started. Progress updates automatically.');
    });
  }
  function cancel() {
    if (
      !run ||
      run.status !== 'RUNNING' ||
      !window.confirm(
        'Cancel this workflow? Already completed analyses will be retained; late results will not be saved.',
      )
    )
      return;
    act(async () => {
      await api.cancelWorkflow(run.id);
      data.refresh();
      N('Workflow cancelled.');
    });
  }
  return (
    <div className="vehicle-page fm-ai-page fm-wf-page">
      <div className="welcome">
        <div>
          <h1>Agent Workflows</h1>
          <p>Run coordinated fleet analyses and review the results before acting.</p>
        </div>
        <div className="fm-ai-actions">
          <Link className="vehicle-primary" to="/ai/approvals">
            <ShieldCheck size={17} /> Approvals
          </Link>
          <Refresh onClick={refresh} disabled={busy} />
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
      <div className="fm-wf-grid">
        <GlassCard>
          <div className="panel-heading">
            <h2>
              <Workflow size={19} /> Configure workflow
            </h2>
            <small>
              {catalog?.service.connected ? 'AI service connected' : 'AI service unavailable'}
            </small>
          </div>
          <div className="fm-wf-form">
            <label>
              Workflow
              <select value={choice} disabled={busy} onChange={(e) => S(e.target.value)}>
                {(catalog?.templates || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <p>{definition?.description || 'Loading templates…'}</p>
            <label>
              Analysis mode
              <select
                value={mode}
                onChange={(e) => {
                  M(e.target.value);
                  A(false);
                }}
                disabled={busy}
              >
                <option value="LOCAL">Local agents</option>
                <option value="GEMINI" disabled={!catalog?.service.gemini}>
                  Local agents + Gemini summary
                </option>
              </select>
            </label>
            {mode === 'GEMINI' && (
              <label className="fm-ai-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => A(e.target.checked)}
                  disabled={busy}
                />{' '}
                Allow the final Gemini summary to use aggregate organization facts. No customer, driver
                or shipment identifiers are sent. The analysis will be saved to PostgreSQL.
              </label>
            )}
            <div className="fm-wf-sequence">
              {[...(definition?.steps || []), ...(mode === 'GEMINI' ? ['gemini-summary'] : [])].map(
                (id, i) => (
                  <span key={id}>
                    {i > 0 && <ArrowRight size={13} />}
                    <span>{label(id)}</span>
                  </span>
                ),
              )}
            </div>
            <button
              type="button"
              className="vehicle-primary"
              onClick={start}
              disabled={
                !canWrite ||
                !definition ||
                busy ||
                activeRun ||
                !catalog?.service.connected ||
                (mode === 'GEMINI' && (!consent || !catalog.service.gemini))
              }
            >
              <Play size={16} />{' '}
              {busy ? 'Please wait…' : activeRun ? 'Workflow running' : 'Run workflow'}
            </button>
            {!canWrite && <small>Your role can view workflow runs.</small>}
            <small>
              All agents are read-only. A completed analysis creates a review request; no operational
              changes are executed.
            </small>
          </div>
        </GlassCard>
        <GlassCard>
          <div className="panel-heading">
            <h2>Workflow progress</h2>
            {run && <Status value={run.status} />}
          </div>
          {run ? (
            <>
              <h3>{title(run)}</h3>
              <p className="vehicle-live-note">
                {date(run.startedAt || run.createdAt)} ·{' '}
                {run.input?.mode === 'GEMINI' ? 'Gemini summary enabled' : 'Local analysis'}
              </p>
              <Steps run={run} />
              {run.status === 'AWAITING_APPROVAL' && (
                <Link className="vehicle-primary" to="/ai/approvals">
                  Review recommendation <ArrowRight size={16} />
                </Link>
              )}
              {canWrite && run.status === 'RUNNING' && (
                <button className="fm-wf-secondary" type="button" onClick={cancel} disabled={busy}>
                  <Square size={15} /> Cancel run
                </button>
              )}
              {run.error && (
                <p className="vehicle-live-error">
                  {run.error}. Check service health and start a fresh run.
                </p>
              )}
            </>
          ) : (
            <p>{data.loading ? 'Loading progress…' : 'Start a workflow to see agent progress here.'}</p>
          )}
        </GlassCard>
      </div>
      <GlassCard>
        <div className="panel-heading">
          <h2>Run history</h2>
          <small>PostgreSQL · live updates</small>
        </div>
        {data.result.items.length ? (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  <th>Workflow</th>
                  <th>Started</th>
                  <th>Status</th>
                  <th>Review</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.result.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{title(r)}</strong>
                    </td>
                    <td>{date(r.startedAt)}</td>
                    <td>
                      <Status value={r.status} />
                    </td>
                    <td>{r.approvals?.[0] ? <Status value={r.approvals[0].status} /> : '—'}</td>
                    <td>
                      <button type="button" className="fm-wf-secondary" onClick={() => I(r.id)}>
                        {run?.id === r.id ? 'Selected' : 'View progress'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{data.loading ? 'Loading history…' : 'No database workflow runs yet.'}</p>
        )}
        <Pager {...data} hasNext={data.result.hasNext} disabled={busy || data.loading} />
      </GlassCard>
      <p className="vehicle-live-note">
        Workflow execution requires the backend and Python AI service to remain running. You can cancel
        and restart an interrupted run.
      </p>
    </div>
  );
}
export default function AgentWorkflows() {
  return <SessionGate component={Workspace} />;
}
