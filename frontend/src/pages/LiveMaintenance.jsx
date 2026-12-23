import { useVehicleOptions } from '../hooks/useVehicleOptions.js';
import { cell } from '../utils/csv.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wrench,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Download,
  Database,
  Pencil,
  X,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { Pager, SessionGate } from './ai/WorkflowReviewShared.jsx';
import { date, writeRoles } from '../utils/workflow.js';
import * as api from '../services/maintenanceApi.js';
import '../styles/fleet-analytics-live.css';
import '../styles/fuel-analytics-live.css';
import '../styles/maintenance-live.css';

const labels = {
  ALL: 'All statuses',
  OVERDUE: 'Overdue',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const money = (n, c = 'INR') =>
  n == null
    ? '—'
    : (() => {
        try {
          return Number(n).toLocaleString('en-IN', {
            style: 'currency',
            currency: c,
            maximumFractionDigits: 2,
          });
        } catch {
          return fmt(n) + ' ' + c;
        }
      })();
const localDate = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const vehicleLabel = (v) => v.registrationNumber + ' · ' + v.name;
function exportCSV(s) {
  const rows = [
    [
      'Vehicle registration',
      'Vehicle',
      'Service description',
      'Status',
      'Scheduled UTC',
      'Completed UTC',
      'Recorded cost',
      'Currency',
    ],
    ...s.items.map((r) => [
      r.vehicle.registrationNumber,
      r.vehicle.name,
      r.description,
      r.status,
      r.scheduledAt,
      r.completedAt,
      r.cost,
      r.currency,
    ]),
  ];
  const a = document.createElement('a'),
    url = URL.createObjectURL(
      new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
    );
  a.href = url;
  a.download = 'fleetmind-maintenance-page-' + s.page + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function VehiclePicker({ value, selected, onChange, all = false, disabled = false }) {
  const { q, setQuery: Q, loading, result, error } = useVehicleOptions(api.options);
  const items =
    value && !result.items.some((v) => v.id === value)
      ? [selected || { id: value, name: 'Selected vehicle', registrationNumber: '' }, ...result.items]
      : result.items;
  return (
    <div className="fm-fuel-picker">
      <label>
        Find a vehicle
        <input
          value={q}
          onChange={(e) => Q(e.target.value)}
          placeholder="Registration or model"
          maxLength={80}
          disabled={disabled}
        />
      </label>
      <label>
        {all ? 'Vehicle filter' : 'Vehicle'}
        <select
          value={value}
          onChange={(e) => onChange(items.find((v) => v.id === e.target.value) || null)}
          disabled={disabled || loading}
          required={!all}
        >
          <option value="">{all ? 'All vehicles' : 'Choose vehicle'}</option>
          {items.map((v) => (
            <option key={v.id} value={v.id}>
              {vehicleLabel(v)}
            </option>
          ))}
        </select>
      </label>
      {loading && <small>Loading vehicles…</small>}
      {error && <small className="vehicle-live-error">{error}</small>}
      {result.more && <small>Showing 100 matches. Narrow the search to find another vehicle.</small>}
    </div>
  );
}
function Metric({ icon: Icon, title, value, note }) {
  return (
    <GlassCard className="fm-la-metric">
      <div className="fm-ai-agent-icon">
        <Icon size={20} />
      </div>
      <small>{title}</small>
      <strong>{fmt(value)}</strong>
      <small>{note}</small>
    </GlassCard>
  );
}
function ServiceForm({ initial, preferred, onSave, onCancel, busy, error }) {
  const [f, F] = useState(() =>
    initial
      ? { ...initial, cost: initial.cost ?? '', scheduledAt: localDate(initial.scheduledAt) }
      : {
          vehicleId: preferred?.id || '',
          vehicle: preferred,
          description: '',
          scheduledAt: localDate(Date.now() + 86400000),
          cost: '',
        },
  );
  const put = (k, v) => F((old) => ({ ...old, [k]: v }));
  const completed = initial?.status === 'COMPLETED';
  function submit(e) {
    e.preventDefault();
    let scheduledAt;
    try {
      scheduledAt =
        initial && f.scheduledAt === localDate(initial.scheduledAt)
          ? initial.scheduledAt
          : new Date(f.scheduledAt).toISOString();
    } catch {
      return;
    }
    onSave(initial?.id, {
      description: f.description,
      scheduledAt,
      cost: f.cost === '' ? null : f.cost,
      ...(initial ? { version: initial.version } : { vehicleId: f.vehicleId }),
    });
  }
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>{initial ? 'Edit service record' : 'Schedule vehicle maintenance'}</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="Close form"
          onClick={onCancel}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      <form className="fm-fuel-form" onSubmit={submit}>
        {initial ? (
          <p>
            <strong>{vehicleLabel(initial.vehicle)}</strong>
          </p>
        ) : (
          <VehiclePicker
            value={f.vehicleId}
            selected={f.vehicle}
            disabled={busy}
            onChange={(v) => F((old) => ({ ...old, vehicleId: v?.id || '', vehicle: v }))}
          />
        )}
        <label>
          Service description
          <textarea
            required
            minLength={3}
            maxLength={500}
            value={f.description}
            placeholder="Engine oil change, brake inspection…"
            onChange={(e) => put('description', e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Scheduled date and time (local)
          <input
            type="datetime-local"
            required={!completed}
            value={f.scheduledAt}
            onChange={(e) => put('scheduledAt', e.target.value)}
            disabled={busy || completed}
          />
        </label>
        <label>
          Recorded service cost (₹, optional)
          <input
            type="number"
            min="0"
            max="999999999999.99"
            step="0.01"
            value={f.cost}
            onChange={(e) => put('cost', e.target.value)}
            disabled={busy}
            placeholder="3500"
          />
        </label>
        <p className="vehicle-live-note">
          Enter a confirmed cost when known. Leave blank if unknown. Only completed service costs appear
          in totals.
        </p>
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="vehicle-primary" disabled={busy || !f.vehicleId}>
          {busy ? 'Saving…' : initial ? 'Save changes' : 'Schedule service'}
        </button>
      </form>
    </GlassCard>
  );
}
function MaintenanceScreen({ role }) {
  const canWrite = writeRoles.includes(role),
    [vehicle, V] = useState(null),
    [status, T] = useState('ALL'),
    [page, P] = useState(1),
    [revision, Q] = useState(0),
    [state, S] = useState({ key: '', result: null, error: '', loading: true }),
    [form, F] = useState(null),
    [busy, B] = useState(false),
    [notice, N] = useState(''),
    [error, E] = useState('');
  const lock = useRef(false),
    key = [vehicle?.id || '', status, page, revision].join(':');
  useEffect(() => {
    let alive = true;
    api
      .records(page, status, vehicle?.id)
      .then((result) => {
        if (alive) S({ key, result, error: '', loading: false });
      })
      .catch((e) => {
        if (alive) S({ key, result: null, error: e.message, loading: false });
      });
    return () => {
      alive = false;
    };
  }, [key, page, status, vehicle?.id]);
  const s = state.key === key ? state.result : null,
    loading = state.key !== key || state.loading,
    refresh = () => Q((x) => x + 1);
  function open(row) {
    F({ row });
    E('');
    N('');
  }
  async function mutate(fn, msg) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    E('');
    N('');
    try {
      await fn();
      F(null);
      N(msg);
      P(1);
      refresh();
    } catch (e) {
      E(e.message || 'Unable to save.');
    } finally {
      lock.current = false;
      B(false);
    }
  }
  function change(r, next) {
    const message =
      next === 'IN_PROGRESS'
        ? 'Mark service in progress? Verify vehicle availability separately; this does not change dispatch eligibility.'
        : next === 'COMPLETED'
          ? 'Record service completion now? This does not change vehicle status or certify roadworthiness.'
          : 'Cancel this service record? Its history will be retained.';
    if (window.confirm(message))
      mutate(() => api.transition(r.id, next, r.version), 'Maintenance status updated.');
  }
  return (
    <section className="vehicle-page fm-la-page fm-fuel-page fm-maintenance">
      <div className="welcome">
        <div>
          <h1>Vehicle Maintenance</h1>
          <p>Schedule service, record costs and review maintenance history.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button type="button" className="vehicle-primary" onClick={refresh} disabled={loading || busy}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button
            type="button"
            className="vehicle-primary"
            onClick={() => exportCSV(s)}
            disabled={!s?.items.length || busy}
          >
            <Download size={16} /> Export page CSV
          </button>
          {canWrite && (
            <button
              type="button"
              className="vehicle-primary"
              onClick={() => open(null)}
              disabled={busy || !!form}
            >
              <Plus size={18} /> Schedule service
            </button>
          )}
        </div>
      </div>
      <GlassCard>
        <div className="fm-fuel-filters">
          <label>
            Record status
            <select
              value={status}
              onChange={(e) => {
                T(e.target.value);
                P(1);
              }}
              disabled={busy}
            >
              {Object.entries(labels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <VehiclePicker
            value={vehicle?.id || ''}
            selected={vehicle}
            all
            disabled={busy}
            onChange={(v) => {
              V(v);
              P(1);
            }}
          />
        </div>
        <small>
          {s ? 'As of ' + date(s.capturedAt) : loading ? 'Loading organization records…' : ''} · Overview
          includes all statuses for selected vehicle.
        </small>
      </GlassCard>
      {notice && (
        <p role="status" className="fm-fuel-success">
          {notice}
        </p>
      )}
      {!form && error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {state.key === key && state.error && (
        <p role="alert" className="vehicle-live-error">
          {state.error}
        </p>
      )}
      {form && (
        <ServiceForm
          key={form.row?.id || 'new'}
          initial={form.row}
          preferred={vehicle}
          busy={busy}
          error={error}
          onCancel={() => {
            F(null);
            E('');
          }}
          onSave={(id, body) => mutate(() => api.save(id, body), 'Maintenance record saved.')}
        />
      )}
      {s && (
        <>
          <div className="fm-la-kpis">
            <Metric
              icon={Clock}
              title="Scheduled"
              value={s.counts.SCHEDULED}
              note="Open service records"
            />
            <Metric
              icon={Wrench}
              title="In progress"
              value={s.counts.IN_PROGRESS}
              note="Recorded work status"
            />
            <Metric
              icon={AlertTriangle}
              title="Overdue"
              value={s.overdue}
              note="Open records past schedule"
            />
            <Metric
              icon={CheckCircle2}
              title="Completed"
              value={s.counts.COMPLETED}
              note="Recorded service history"
            />
          </div>
          <div className="fm-la-two">
            <GlassCard>
              <h3>Service review</h3>
              <div className="fm-la-numbers">
                <div>
                  <small>Due within 7 days</small>
                  <strong>{s.upcoming}</strong>
                </div>
                <div>
                  <small>Overdue</small>
                  <strong>{s.overdue}</strong>
                </div>
                <div>
                  <small>Cancelled</small>
                  <strong>{s.counts.CANCELLED}</strong>
                </div>
              </div>
              <p className="vehicle-live-note">
                These are schedule-based indicators, not a mechanical failure prediction or safety
                clearance.
              </p>
              <Link className="fm-la-link" to="/ai/predictions">
                Run maintenance analysis →
              </Link>
            </GlassCard>
            <GlassCard>
              <h3>Completed service costs</h3>
              {s.costs.length ? (
                s.costs.map((c) => (
                  <div key={c.currency} className="fm-la-expense">
                    <span>
                      {c.currency} · {c.records} records with cost
                    </span>
                    <strong>{money(c.totalCost, c.currency)}</strong>
                  </div>
                ))
              ) : (
                <p className="vehicle-live-note">No completed service records with known costs.</p>
              )}
              <p className="vehicle-live-note">
                All-time recorded costs for selected vehicle; currencies remain separate. No automatic
                expense created.
              </p>
            </GlassCard>
          </div>
          <GlassCard>
            <div className="fm-la-panel-head">
              <div>
                <h3>Maintenance history ({s.total})</h3>
                <small>20 records per page</small>
              </div>
            </div>
            {s.items.length ? (
              <div className="fm-la-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Service</th>
                      <th>Scheduled</th>
                      <th>Status</th>
                      <th>Completed</th>
                      <th>Cost</th>
                      {canWrite && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {s.items.map((r) => {
                      const late =
                        ['SCHEDULED', 'IN_PROGRESS'].includes(r.status) &&
                        r.scheduledAt &&
                        Date.parse(r.scheduledAt) < Date.parse(s.capturedAt);
                      return (
                        <tr key={r.id}>
                          <td>
                            <strong>{r.vehicle.registrationNumber}</strong>
                            <small>
                              {r.vehicle.name} · {r.vehicle.status.toLowerCase().replaceAll('_', ' ')}
                            </small>
                          </td>
                          <td className="fm-maintenance-description">{r.description}</td>
                          <td>{date(r.scheduledAt)}</td>
                          <td>
                            <span className="fm-la-chip">{labels[r.status] || r.status}</span>
                            {late && <small className="fm-maintenance-overdue">Overdue</small>}
                          </td>
                          <td>{date(r.completedAt)}</td>
                          <td>{money(r.cost, r.currency)}</td>
                          {canWrite && (
                            <td>
                              {r.currency !== 'INR' ? (
                                <small>Read-only currency</small>
                              ) : r.status === 'CANCELLED' ? (
                                <small>History retained</small>
                              ) : (
                                <div className="fm-fuel-row-actions">
                                  <button
                                    type="button"
                                    className="icon-button"
                                    title="Edit record"
                                    aria-label="Edit record"
                                    disabled={busy || !!form}
                                    onClick={() => open(r)}
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  {r.status === 'SCHEDULED' && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={busy || !!form}
                                      onClick={() => change(r, 'IN_PROGRESS')}
                                    >
                                      Start
                                    </button>
                                  )}
                                  {r.status === 'IN_PROGRESS' && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={busy || !!form}
                                      onClick={() => change(r, 'COMPLETED')}
                                    >
                                      Complete
                                    </button>
                                  )}
                                  {['SCHEDULED', 'IN_PROGRESS'].includes(r.status) && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={busy || !!form}
                                      onClick={() => change(r, 'CANCELLED')}
                                    >
                                      Cancel
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="fm-la-empty">
                <Wrench size={30} />
                No matching service records.
              </div>
            )}
            <Pager page={page} setPage={P} hasNext={s.hasNext} disabled={busy} />
            <p className="vehicle-live-note">
              Service records do not automatically change vehicle status or block dispatch. Manage
              vehicle status separately. Completion is recorded at confirmation; cancelled records are
              preserved.
            </p>
          </GlassCard>
        </>
      )}
      <div className="fm-la-links">
        <Link to="/vehicles">Manage vehicles →</Link>
        <Link to="/analytics/fleet">Fleet performance →</Link>
        <Link to="/ai/predictions">Predictions →</Link>
      </div>
    </section>
  );
}
export default function LiveMaintenance() {
  return <SessionGate component={MaintenanceScreen} />;
}
