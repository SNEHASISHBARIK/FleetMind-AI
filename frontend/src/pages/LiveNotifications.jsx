import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BellRing,
  CheckCircle,
  Check,
  RefreshCw,
  Database,
  AlertTriangle,
  Clock,
  Wrench,
  Users,
  ClipboardCheck,
  Activity,
  Truck,
  Info,
  XCircle,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { Pager, SessionGate } from './ai/WorkflowReviewShared.jsx';
import { date } from '../utils/workflow.js';
import { useNotificationRuntime } from '../hooks/useNotificationRuntime.js';
import * as api from '../services/notificationInboxApi.js';
import '../styles/fleet-analytics-live.css';
import '../styles/notification-inbox-live.css';

const checks = [
  ['overdueShipments', 'Overdue shipments', Truck, '/shipments'],
  ['markedDelayed', 'Marked delayed', Clock, '/shipments'],
  ['overdueMaintenance', 'Overdue maintenance', Wrench, '/maintenance'],
  ['upcomingMaintenance', 'Maintenance in next 7 days', Wrench, '/maintenance'],
  ['expiredLicenses', 'Expired recorded licences', Users, '/drivers'],
  ['expiringLicenses', 'Licences expiring in 30 days', Users, '/drivers'],
  ['pendingApprovals', 'Pending reviews', ClipboardCheck, '/ai/approvals'],
  ['failedWorkflows', 'Failed workflows in last 24h', Activity, '/ai/workflows'],
];
const severityIcons = { INFO: Info, SUCCESS: CheckCircle, WARNING: AlertTriangle, ERROR: XCircle };
const severityNames = { INFO: 'Information', SUCCESS: 'Success', WARNING: 'Warning', ERROR: 'Error' };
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
function NotificationScreen() {
  const runtime = useNotificationRuntime(),
    [page, P] = useState(1),
    [status, S] = useState('ALL'),
    [severity, V] = useState('ALL'),
    [localRev, R] = useState(0),
    [state, T] = useState({ key: '', result: null, error: '', loading: true }),
    [busy, B] = useState(false),
    [notice, N] = useState(''),
    [error, E] = useState('');
  const updateUnread = runtime?.updateUnread;
  const lock = useRef(false),
    revision = runtime?.revision || 0,
    key = [page, status, severity, localRev, revision].join(':');
  useEffect(() => {
    let alive = true;
    api
      .list(page, status, severity)
      .then((result) => {
        if (alive) {
          updateUnread?.(result.unread);
          T({ key, result, error: '', loading: false });
        }
      })
      .catch((e) => {
        if (alive)
          T(() => ({
            key,
            result: null,
            error: e.message || 'Unable to load notifications.',
            loading: false,
          }));
      });
    return () => {
      alive = false;
    };
  }, [key, page, status, severity, updateUnread]);
  const s = state.key === key ? state.result : null,
    loading = state.key !== key || state.loading,
    latest = runtime?.result;
  async function scan() {
    N('');
    E('');
    if (!runtime) {
      E('Alert runtime unavailable.');
      return;
    }
    const r = await runtime.scan();
    if (r)
      N(
        r.created
          ? r.created + ' new alert digest(s) saved.'
          : 'Scan complete. No new daily alert digests.',
      );
    R((x) => x + 1);
  }
  async function mark(fn, all = false) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    N('');
    E('');
    try {
      const r = await fn();
      runtime?.updateUnread(r.unread, true);
      N(all ? 'All available unread notifications marked read.' : 'Notification marked read.');
      if (all || status === 'UNREAD') P(1);
      R((x) => x + 1);
    } catch (e) {
      E(e.message || 'Unable to mark notifications read.');
    } finally {
      lock.current = false;
      B(false);
    }
  }
  return (
    <section className="vehicle-page fm-la-page fm-notice-page">
      <div className="welcome">
        <div>
          <h1>Notifications</h1>
          <p>Review saved alerts and current fleet conditions.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button
            type="button"
            className="vehicle-primary"
            disabled={loading || busy}
            onClick={() => R((x) => x + 1)}
          >
            <RefreshCw size={16} /> Refresh inbox
          </button>
          <button
            type="button"
            className="vehicle-primary"
            disabled={runtime?.scanning || busy || !runtime}
            onClick={scan}
          >
            <BellRing size={17} /> {runtime?.scanning ? 'Checking…' : 'Scan for alerts'}
          </button>
        </div>
      </div>
      {notice && (
        <p className="fm-notice-success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {runtime?.error && (
        <p role="alert" className="vehicle-live-error">
          Alert scan: {runtime.error}
        </p>
      )}
      {state.key === key && state.error && (
        <p role="alert" className="vehicle-live-error">
          {state.error}
        </p>
      )}
      <div className="fm-notice-kpis">
        <Metric
          icon={Bell}
          title="Unread notifications"
          value={s?.unread ?? '—'}
          note="Your personal inbox"
        />
        <Metric
          icon={CheckCircle}
          title="Read notifications"
          value={s ? s.total - s.unread : '—'}
          note="All saved read items"
        />
        <Metric
          icon={Activity}
          title="Active alert categories"
          value={latest ? Object.values(latest.counts).filter((n) => n > 0).length : '—'}
          note="Latest fleet scan"
        />
        <Metric
          icon={BellRing}
          title="Total notifications"
          value={s?.total ?? '—'}
          note="Your saved history"
        />
      </div>
      <GlassCard>
        <div className="fm-la-panel-head">
          <div>
            <h3>Current fleet conditions</h3>
            <small>
              {latest
                ? 'As of ' + date(latest.capturedAt) + (runtime?.error ? ' · last successful scan' : '')
                : 'Waiting for an alert scan'}
            </small>
          </div>
          <span className="fm-la-chip">Visible-tab checks every 60s</span>
        </div>
        <div className="fm-notice-checks">
          {checks.map(([kind, title, Icon, to]) => (
            <Link key={kind} to={to} className="fm-notice-check">
              <span className="fm-ai-agent-icon">
                <Icon size={18} />
              </span>
              <div>
                <small>{title}</small>
                <strong>{latest ? latest.counts[kind] : '—'}</strong>
              </div>
            </Link>
          ))}
        </div>
        <p className="vehicle-live-note">
          Conditions can overlap. These are recorded facts, not predictions, real-time GPS events or
          vehicle safety clearance. Automatic checks run only while this app is open in a visible
          signed-in tab.
        </p>
      </GlassCard>
      <GlassCard>
        <div className="fm-la-panel-head">
          <div>
            <h3>Inbox {s ? '(' + s.matching + ')' : ''}</h3>
            <small>Notifications are private to your organization membership.</small>
          </div>
          <button
            type="button"
            className="vehicle-primary"
            disabled={busy || loading || !s?.unread}
            onClick={() => {
              if (window.confirm('Mark all unread notifications in your inbox as read?'))
                void mark(api.markAllRead, true);
            }}
          >
            <CheckCircle size={16} /> Mark all as read
          </button>
        </div>
        <div className="fm-notice-filters">
          <label>
            Read status
            <select
              value={status}
              onChange={(e) => {
                S(e.target.value);
                P(1);
              }}
              disabled={busy}
            >
              <option value="ALL">All notifications</option>
              <option value="UNREAD">Unread</option>
              <option value="READ">Read</option>
            </select>
          </label>
          <label>
            Severity
            <select
              value={severity}
              onChange={(e) => {
                V(e.target.value);
                P(1);
              }}
              disabled={busy}
            >
              <option value="ALL">All severities</option>
              {Object.entries(severityNames).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <small>{loading ? 'Loading…' : s ? '20 records per page' : ''}</small>
        </div>
        {s?.items.length ? (
          <div className="fm-notice-list">
            {s.items.map((r) => {
              const Icon = severityIcons[r.severity] || Bell;
              return (
                <article key={r.id} className="fm-notice-item" data-unread={!r.readAt}>
                  <span className="fm-notice-severity" data-level={r.severity}>
                    <Icon size={20} />
                  </span>
                  <div className="fm-notice-message">
                    <div className="fm-notice-title">
                      <strong>{r.title}</strong>
                      <span className="fm-notice-tag" data-level={r.severity}>
                        {severityNames[r.severity] || r.severity}
                      </span>
                      {!r.readAt && <span className="fm-notice-unread">Unread</span>}
                    </div>
                    <p>{r.message}</p>
                    <small>
                      {date(r.createdAt)}
                      {r.readAt ? ' · Read ' + date(r.readAt) : ''}
                    </small>
                  </div>
                  {!r.readAt && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Mark this notification as read"
                      title="Mark as read"
                      disabled={busy}
                      onClick={() => mark(() => api.markRead(r.id))}
                    >
                      <Check size={18} />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        ) : s && !loading ? (
          <div className="fm-la-empty">
            <Bell size={30} />
            No matching notifications.
          </div>
        ) : null}
        {s && <Pager page={page} setPage={P} hasNext={s.hasNext} disabled={busy || loading} />}
        <p className="vehicle-live-note">
          Each positive alert category creates at most one digest per user per UTC day. Saved digests are
          historical snapshots; use the current conditions above for the latest recorded counts. Marking
          read does not resolve the underlying issue.
        </p>
      </GlassCard>
    </section>
  );
}
export default function LiveNotifications() {
  return <SessionGate component={NotificationScreen} />;
}
