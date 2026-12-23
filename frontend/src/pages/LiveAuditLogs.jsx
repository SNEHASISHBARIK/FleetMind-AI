import { cell } from '../utils/csv.js';
import { useEffect, useState } from 'react';
import {
  Activity,
  Users,
  Clock,
  ShieldCheck,
  Database,
  RefreshCw,
  Download,
  Search,
  X,
  ClipboardList,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { SessionGate, Pager } from './ai/WorkflowReviewShared.jsx';
import { date } from '../utils/workflow.js';
import * as api from '../services/auditHistoryApi.js';
import '../styles/fleet-analytics-live.css';
import '../styles/audit-history-live.css';

const resources = [
  'VEHICLE',
  'DRIVER',
  'VEHICLE_ASSIGNMENT',
  'SHIPMENT',
  'ROUTE_PLAN',
  'AGENT_RUN',
  'WORKFLOW_RUN',
  'PREDICTION',
  'FUEL_RECORD',
  'MAINTENANCE_RECORD',
  'EXPENSE',
  'APPROVAL',
  'ORGANIZATION',
  'ORGANIZATION_SETTINGS',
  'USER',
  'NOTIFICATION',
  'REPORT',
];
const words = (v) =>
  String(v || '')
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (s) => s.toUpperCase());
const actorName = (r) =>
  r.actor
    ? r.actor.name || 'Unnamed member'
    : r.hasActor
      ? 'Unavailable member'
      : 'System / unattributed';
function Metric({ icon: Icon, title, value, note }) {
  return (
    <GlassCard className="fm-la-metric">
      <span className="fm-ai-agent-icon">
        <Icon size={20} />
      </span>
      <small>{title}</small>
      <strong>{value}</strong>
      <small>{note}</small>
    </GlassCard>
  );
}
function exportPage(items) {
  const rows = [
    ['Timestamp UTC', 'Actor', 'Current role', 'Action', 'Resource type', 'Resource ID', 'Event ID'],
    ...items.map((r) => [
      r.occurredAt,
      actorName(r),
      r.actor?.role,
      r.action,
      r.resourceType,
      r.resourceId,
      r.id,
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob([rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'fleetmind-audit-page.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function AuditScreen() {
  const [days, D] = useState('30'),
    [resource, R] = useState('ALL'),
    [actor, A] = useState('ALL'),
    [page, P] = useState(1),
    [input, I] = useState(''),
    [query, Q] = useState(''),
    [revision, V] = useState(0),
    [state, S] = useState({ key: '', data: null, loading: true, error: '' }),
    [selected, U] = useState(null),
    [record, T] = useState({ id: null, data: null, error: '' });
  const key = JSON.stringify([days, resource, actor, page, query, revision]),
    s = state.key === key ? state.data : null,
    loading = state.key !== key || state.loading;
  useEffect(() => {
    let alive = true;
    api
      .records(days, page, resource, actor, query)
      .then((data) => {
        if (alive) S({ key, data, loading: false, error: '' });
      })
      .catch((e) => {
        if (alive)
          S({ key, data: null, loading: false, error: e.message || 'Unable to load audit history.' });
      });
    return () => {
      alive = false;
    };
  }, [key, days, page, resource, actor, query]);
  useEffect(() => {
    let alive = true;
    if (selected) {
      api
        .detail(selected)
        .then((data) => {
          if (alive) T({ id: selected, data, error: '' });
        })
        .catch((e) => {
          if (alive) T({ id: selected, data: null, error: e.message || 'Unable to load event.' });
        });
    }
    return () => {
      alive = false;
    };
  }, [selected]);
  function change(fn, value) {
    fn(value);
    P(1);
    U(null);
  }
  const detail = record.id === selected ? record.data : null;
  return (
    <section className="vehicle-page fm-la-page fm-audit-page">
      <div className="welcome">
        <div>
          <h1>Audit Logs</h1>
          <p>Review recorded organization activity and trace operational changes.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button
            className="vehicle-primary"
            type="button"
            disabled={loading}
            onClick={() => V((v) => v + 1)}
          >
            <RefreshCw size={16} /> Refresh
          </button>
          <button
            className="vehicle-primary"
            type="button"
            disabled={loading || !s?.items.length}
            onClick={() => exportPage(s.items)}
          >
            <Download size={16} /> Export page CSV
          </button>
        </div>
      </div>
      {state.key === key && state.error && (
        <p role="alert" className="vehicle-live-error">
          {state.error}
        </p>
      )}
      <GlassCard>
        <form
          className="fm-audit-filters"
          onSubmit={(e) => {
            e.preventDefault();
            change(Q, input.trim());
          }}
        >
          <label>
            Activity period
            <select value={days} onChange={(e) => change(D, e.target.value)}>
              <option value="7">Last 7 UTC calendar days</option>
              <option value="30">Last 30 UTC calendar days</option>
              <option value="90">Last 90 UTC calendar days</option>
              <option value="ALL">All recorded history</option>
            </select>
          </label>
          <label>
            Resource
            <select value={resource} onChange={(e) => change(R, e.target.value)}>
              <option value="ALL">All resources</option>
              {resources.map((x) => (
                <option key={x} value={x}>
                  {words(x)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Actor
            <select value={actor} onChange={(e) => change(A, e.target.value)}>
              <option value="ALL">All actors</option>
              <option value="SYSTEM">System / unattributed</option>
              {actor !== 'ALL' && actor !== 'SYSTEM' && !s?.actors.some((a) => a.id === actor) && (
                <option value={actor}>Selected member</option>
              )}
              {s?.actors.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name || 'Unnamed member'} · {words(a.role)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search actions or resource IDs
            <div className="fm-audit-search">
              <input
                value={input}
                onChange={(e) => I(e.target.value)}
                maxLength={80}
                placeholder="Action, actor or ID"
              />
              <button type="submit" className="icon-button" aria-label="Search audit logs">
                <Search size={18} />
              </button>
            </div>
          </label>
          <button
            type="button"
            className="icon-button"
            onClick={() => {
              D('30');
              R('ALL');
              A('ALL');
              P(1);
              I('');
              Q('');
              U(null);
            }}
          >
            Clear filters
          </button>
        </form>
        <p className="vehicle-live-note">
          {loading ? 'Loading records…' : s ? 'As of ' + date(s.capturedAt) : 'No data loaded'}
          {s?.moreActors
            ? ' · Actor filter lists the first 100 current members. Use search for others.'
            : ''}
        </p>
      </GlassCard>
      <div className="fm-audit-kpis">
        <Metric
          icon={Activity}
          title="Matching events"
          value={s?.matching ?? '—'}
          note="Selected filters"
        />
        <Metric
          icon={Users}
          title="Member-attributed"
          value={s?.memberActions ?? '—'}
          note="Recorded actor ID"
        />
        <Metric
          icon={ShieldCheck}
          title="System / unattributed"
          value={s?.system ?? '—'}
          note="No recorded actor ID"
        />
        <Metric
          icon={Clock}
          title="Latest matching event"
          value={s ? date(s.latestAt) : '—'}
          note="Recorded timestamp"
        />
      </div>
      <GlassCard>
        <div className="fm-la-panel-head">
          <div>
            <h3>Activity history {s ? '(' + s.matching + ')' : ''}</h3>
            <small>Read-only · 20 events per page</small>
          </div>
          <span className="fm-la-chip">Organization scope</span>
        </div>
        {s?.items.length ? (
          <div className="fm-la-scroll">
            <table className="fm-audit-table">
              <thead>
                <tr>
                  {['Date / time', 'Actor', 'Action', 'Resource', 'Resource ID', 'Details'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.items.map((r) => (
                  <tr key={r.id}>
                    <td>{date(r.occurredAt)}</td>
                    <td>
                      <strong>{actorName(r)}</strong>
                      <small>{r.actor ? 'Current role: ' + words(r.actor.role) : ''}</small>
                    </td>
                    <td>
                      <span className="fm-la-chip">{words(r.action)}</span>
                    </td>
                    <td>{words(r.resourceType)}</td>
                    <td>
                      <code title={r.resourceId || ''}>
                        {r.resourceId ? r.resourceId.slice(0, 8) + '…' : '—'}
                      </code>
                    </td>
                    <td>
                      <button
                        className="icon-button"
                        type="button"
                        onClick={() => U(r.id)}
                        aria-expanded={selected === r.id}
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : s && !loading ? (
          <div className="fm-la-empty">
            <ClipboardList size={30} />
            No matching recorded events.
          </div>
        ) : null}
        {s && (
          <Pager
            page={page}
            setPage={(p) => {
              P(p);
              U(null);
            }}
            hasNext={s.hasNext}
            disabled={loading}
          />
        )}
        <p className="vehicle-live-note">
          CSV exports only this page and excludes metadata. Actor names and roles reflect current
          membership records.
        </p>
      </GlassCard>
      {selected && (
        <GlassCard>
          <div className="fm-la-panel-head">
            <h3>Audit event details</h3>
            <button
              className="icon-button"
              type="button"
              aria-label="Close event details"
              onClick={() => U(null)}
            >
              <X size={20} />
            </button>
          </div>
          {record.id === selected && record.error ? (
            <p role="alert" className="vehicle-live-error">
              {record.error}
            </p>
          ) : detail ? (
            <>
              <dl className="fm-audit-details">
                {[
                  ['Action', detail.action],
                  ['Timestamp', date(detail.occurredAt)],
                  ['Actor', actorName(detail)],
                  ['Resource', words(detail.resourceType)],
                  ['Resource ID', detail.resourceId || '—'],
                  ['Event ID', detail.id],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <h4>Recorded change details</h4>
              {Object.keys(detail.details || {}).length ? (
                <pre className="fm-audit-metadata">{JSON.stringify(detail.details, null, 2)}</pre>
              ) : (
                <p>No displayable change details recorded.</p>
              )}
              <p className="vehicle-live-note">
                Only approved structured metadata is displayed. Private fields and raw error messages are
                omitted.
              </p>
            </>
          ) : (
            <p>Loading event…</p>
          )}
        </GlassCard>
      )}
      <p className="vehicle-live-note">
        This viewer shows existing recorded events. It is not a complete access log or tamper-proof
        security archive.
      </p>
    </section>
  );
}
function Access({ role }) {
  return ['OWNER', 'ADMIN', 'MANAGER'].includes(role) ? (
    <AuditScreen />
  ) : (
    <GlassCard>
      <h1>Audit Logs</h1>
      <p>Only an organization owner, administrator or manager can view audit history.</p>
    </GlassCard>
  );
}
export default function LiveAuditLogs() {
  return <SessionGate component={Access} />;
}
