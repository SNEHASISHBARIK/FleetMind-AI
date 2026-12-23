import { cell } from '../../utils/csv.js';
import { useEffect, useEffectEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  Users,
  Package,
  CheckCircle2,
  Route,
  Download,
  Database,
  RefreshCw,
  BarChart3,
} from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import { Pager, SessionGate } from '../ai/WorkflowReviewShared.jsx';
import { date } from '../../utils/workflow.js';
import * as api from '../../services/fleetAnalyticsApi.js';
import '../../styles/fleet-analytics-live.css';

const VEHICLES = ['AVAILABLE', 'IN_TRANSIT', 'MAINTENANCE', 'INACTIVE'];
const COLORS = ['#527de4', '#22a58d', '#d9a343', '#b56cc7', '#9da9ba', '#c85c75'];
const label = (s) =>
  s
    ? s
        .toLowerCase()
        .split('_')
        .map((t) => t[0]?.toUpperCase() + t.slice(1))
        .join(' ')
    : '—';
const fmt = (n, d = 1) =>
  typeof n === 'number' && Number.isFinite(n)
    ? n.toLocaleString('en-IN', { maximumFractionDigits: d })
    : '—';
const money = (n, c) =>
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
          return fmt(n, 2) + ' ' + c;
        }
      })();
const day = (s) => s?.slice(5).replace('-', '/');
const percent = (v, t) => (t === 0 ? '—' : fmt((v / t) * 100) + '%');
function csv(name, rows) {
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function useLoad(loader, identity) {
  const [revision, Q] = useState(0),
    [state, S] = useState({ key: null, value: null, loading: true, error: '' });
  const load = useEffectEvent(loader);
  const key = identity + ':' + revision;
  useEffect(() => {
    let active = true;
    load()
      .then((value) => {
        if (active) S({ key, value, loading: false, error: '' });
      })
      .catch((e) => {
        if (active)
          S({
            key,
            value: null,
            loading: false,
            error: e.message || 'Unable to load organization analytics.',
          });
      });
    return () => {
      active = false;
    };
  }, [key]);
  const current = state.key === key ? state : { value: null, loading: true, error: '' };
  return { ...current, refresh: () => Q((i) => i + 1) };
}
function Metric({ icon: Icon, title, value, note }) {
  return (
    <GlassCard className="fm-la-metric">
      <div className="fm-ai-agent-icon">
        <Icon size={20} />
      </div>
      <small>{title}</small>
      <strong>{value}</strong>
      <small>{note}</small>
    </GlassCard>
  );
}
function Distribution({ title, counts, empty = 'No records yet.' }) {
  const entries = Object.entries(counts || {}),
    sum = entries.reduce((a, [, v]) => a + v, 0);
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>{title}</h3>
        <small>{fmt(sum)} records</small>
      </div>
      {!sum && <p className="vehicle-live-note">{empty}</p>}
      <div className="fm-la-distribution">
        {entries.map(([k, v], i) => (
          <div key={k}>
            <div>
              <span>
                <i style={{ background: COLORS[i % COLORS.length] }} />
                {label(k)}
              </span>
              <strong>
                {fmt(v)} <small>· {sum ? percent(v, sum) : '—'}</small>
              </strong>
            </div>
            <div className="fm-la-track">
              <i
                style={{
                  width: (sum ? (v / sum) * 100 : 0) + '%',
                  background: COLORS[i % COLORS.length],
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}
function DeliveryChart({ data }) {
  const rows = data.days,
    max = Math.max(1, ...rows.flatMap((r) => [r.created, r.delivered])),
    step = Math.ceil(rows.length / 8);
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <div>
          <h3>Shipment activity</h3>
          <small>UTC calendar days · actual recorded events</small>
        </div>
        <div className="fm-la-legend">
          <span>
            <i style={{ background: '#527de4' }} />
            Created
          </span>
          <span>
            <i style={{ background: '#22a58d' }} />
            Delivered
          </span>
        </div>
      </div>
      {data.created === 0 && data.delivered === 0 ? (
        <div className="fm-la-empty">
          <BarChart3 size={30} />
          <p>No recorded shipment activity in this period.</p>
        </div>
      ) : (
        <div className="fm-la-chart-wrap">
          <div className="fm-la-chart" style={{ minWidth: Math.max(260, rows.length * 17) }}>
            {rows.map((r, i) => (
              <div
                className="fm-la-chart-day"
                key={r.day}
                title={r.day + ' · Created: ' + r.created + ' · Delivered: ' + r.delivered}
              >
                <div className="fm-la-chart-bars">
                  <i style={{ height: (r.created / max) * 100 + '%', background: '#527de4' }} />
                  <i style={{ height: (r.delivered / max) * 100 + '%', background: '#22a58d' }} />
                </div>
                <small>{i % step === 0 || i === rows.length - 1 ? day(r.day) : '\u00a0'}</small>
              </div>
            ))}
          </div>
        </div>
      )}
      <details className="fm-la-details">
        <summary>View daily counts</summary>
        <div className="fm-la-scroll">
          <table>
            <thead>
              <tr>
                <th>UTC date</th>
                <th>Created</th>
                <th>Delivered</th>
                <th>On time</th>
                <th>Late</th>
                <th>Invalid / missing dates</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day}>
                  <td>{r.day}</td>
                  <td>{r.created}</td>
                  <td>{r.delivered}</td>
                  <td>{r.onTime}</td>
                  <td>{r.eligible - r.onTime}</td>
                  <td>{r.delivered - r.eligible}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </GlassCard>
  );
}
function DeliveryQuality({ data, current }) {
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>Delivery performance</h3>
        <small>Selected period</small>
      </div>
      <div className="fm-la-quality">
        <strong>{data.onTimeRate == null ? '—' : fmt(data.onTimeRate) + '%'}</strong>
        <span>On-time delivery rate</span>
        <small>
          {data.eligible
            ? 'Among ' + data.eligible + ' deliveries with valid recorded deadlines.'
            : 'No completed deliveries with valid deadlines in this period.'}
        </small>
      </div>
      <div className="fm-la-numbers">
        {[
          ['On time', data.onTime],
          ['Late', data.late],
          ['Invalid / missing dates', data.missingDeadline],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{fmt(v)}</strong>
          </div>
        ))}
      </div>
      {current.deliveredMissingDate > 0 && (
        <p className="vehicle-live-note">
          {current.deliveredMissingDate} delivered shipment(s) lack an actual completion date and cannot
          be assigned to a time period.
        </p>
      )}
      <p className="vehicle-live-note">
        Uses recorded deadlines, which may have been revised. Overdue open shipments are counted
        separately.
      </p>
    </GlassCard>
  );
}
function RoutePanel({ route }) {
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>Latest saved route</h3>
        <small>All time · estimated</small>
      </div>
      {route ? (
        <>
          <strong>{route.name}</strong>
          <p className="vehicle-live-note">
            {label(route.status)} · {date(route.createdAt)}
          </p>
          <div className="fm-la-numbers">
            {[
              ['Distance', route.distanceKm == null ? '—' : fmt(route.distanceKm) + ' km'],
              ['Duration', route.durationMinutes == null ? '—' : fmt(route.durationMinutes) + ' min'],
              ['Fuel cost', money(route.fuelCostInr, 'INR')],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <small>{label(route.source)} · Not actual trip distance or actual expense.</small>
        </>
      ) : (
        <p className="vehicle-live-note">No saved route plan yet.</p>
      )}
      <Link className="fm-la-link" to="/routes">
        Review route plans →
      </Link>
    </GlassCard>
  );
}
function CurrentAlerts({ current, rows }) {
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>Operational review</h3>
        <span className="fm-la-chip">Current status</span>
      </div>
      <div className="fm-la-numbers">
        {[
          ['Overdue shipments', current.overdue],
          ['Unassigned open shipments', current.unassigned],
          ['Overdue maintenance records', current.overdueMaintenance],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{fmt(v)}</strong>
          </div>
        ))}
      </div>
      {rows.length > 0 && (
        <>
          <p className="vehicle-live-note">Up to 10 oldest overdue shipments</p>
          <div className="fm-la-scroll">
            <table>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.reference}</td>
                    <td>{label(r.status)}</td>
                    <td>{date(r.scheduledDeliveryAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!current.overdue && !current.unassigned && !current.overdueMaintenance && (
        <p className="vehicle-live-note">
          No alerts in the checked recorded fields. This is not a vehicle inspection or safety clearance.
        </p>
      )}
      {!current.maintenanceRecords && (
        <p className="vehicle-live-note">No maintenance history recorded yet.</p>
      )}
      <div className="fm-la-links">
        <Link to="/shipments">Shipments →</Link>
        <Link to="/ai/predictions">Predictions →</Link>
      </div>
    </GlassCard>
  );
}
function ReportHeader({ fleet, days, setDays, load, onExport, canExport }) {
  return (
    <>
      <div className="welcome">
        <div>
          <h1>{fleet ? 'Fleet Performance' : 'Analytics Dashboard'}</h1>
          <p>
            {fleet
              ? 'Monitor fleet status, assignments and recorded vehicle activity.'
              : 'Review organization performance, delivery activity and recorded expenses.'}
          </p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button
            type="button"
            className="vehicle-primary"
            onClick={load.refresh}
            disabled={load.loading}
          >
            <RefreshCw size={16} /> {load.loading ? 'Loading…' : 'Refresh'}
          </button>
          <button
            type="button"
            className="vehicle-primary"
            onClick={onExport}
            disabled={!canExport || load.loading}
          >
            <Download size={16} /> {fleet ? 'Export page CSV' : 'Export CSV'}
          </button>
        </div>
      </div>
      <div className="fm-la-period">
        <label>
          Activity period{' '}
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                Last {d} UTC calendar days
              </option>
            ))}
          </select>
        </label>
        <small>
          {load.value
            ? 'As of ' + date(load.value.capturedAt)
            : load.loading
              ? 'Loading organization records…'
              : ''}{' '}
          · Current status cards are not period-filtered.
        </small>
      </div>
      {load.error && (
        <p className="vehicle-live-error" role="alert">
          {load.error}
        </p>
      )}
    </>
  );
}
function snapshotCSV(s) {
  const c = s.current,
    d = s.delivery;
  csv('fleetmind-analytics.csv', [
    ['Metric', 'Value'],
    ['Captured UTC', s.capturedAt],
    ['Period start UTC', s.period.start],
    ['Period end UTC', s.period.end],
    ['Current vehicles', c.totalVehicles],
    ['Current drivers', c.totalDrivers],
    ['Current shipments', c.totalShipments],
    ['Current overdue shipments', c.overdue],
    ['Current unassigned shipments', c.unassigned],
    ['Current overdue maintenance', c.overdueMaintenance],
    ['Current delivered without date', c.deliveredMissingDate],
    ['Period created', d.created],
    ['Period delivered', d.delivered],
    ['Period eligible for on-time rate', d.eligible],
    ['Period on-time rate percent', d.onTimeRate ?? 'N/A'],
    ['Period recorded fuel litres purchased', s.fuel.litres ?? 'N/A'],
    ...s.expenses.map((e) => ['Period expense amount ' + e.currency, e.amount ?? 'N/A']),
    [],
    ['UTC day', 'Created', 'Delivered', 'On time', 'Late', 'Invalid / missing dates'],
    ...d.days.map((r) => [
      r.day,
      r.created,
      r.delivered,
      r.onTime,
      r.eligible - r.onTime,
      r.delivered - r.eligible,
    ]),
  ]);
}
function AnalyticsScreen() {
  const [days, D] = useState(30),
    load = useLoad(() => api.summary(days), String(days)),
    s = load.value;
  return (
    <section className="vehicle-page fm-la-page">
      <ReportHeader
        days={days}
        setDays={D}
        load={load}
        onExport={() => s && snapshotCSV(s)}
        canExport={!!s}
      />
      {s ? (
        <>
          <div className="fm-la-kpis">
            <Metric
              icon={Truck}
              title="Vehicles"
              value={fmt(s.current.totalVehicles)}
              note="Current fleet"
            />
            <Metric
              icon={Users}
              title="Drivers"
              value={fmt(s.current.totalDrivers)}
              note="Current organization"
            />
            <Metric
              icon={Package}
              title="Shipments created"
              value={fmt(s.delivery.created)}
              note="Selected period"
            />
            <Metric
              icon={CheckCircle2}
              title="Delivered"
              value={fmt(s.delivery.delivered)}
              note="Selected period"
            />
          </div>
          <div className="fm-la-main-grid">
            <DeliveryChart data={s.delivery} />
            <DeliveryQuality data={s.delivery} current={s.current} />
          </div>
          <div className="fm-la-three">
            <Distribution title="Vehicle distribution" counts={s.current.vehicles} />
            <Distribution title="Shipment distribution" counts={s.current.shipments} />
            <Distribution title="Driver distribution" counts={s.current.drivers} />
          </div>
          <div className="fm-la-two">
            <CurrentAlerts current={s.current} rows={s.overdueShipments} />
            <RoutePanel route={s.latestRoute} />
          </div>
          <div className="fm-la-two">
            <GlassCard>
              <h3>Recorded fuel purchases</h3>
              <div className="fm-la-quality">
                <strong>{s.fuel.litres == null ? '—' : fmt(s.fuel.litres, 2) + ' L'}</strong>
                <span>{s.fuel.records} record(s) in selected period</span>
              </div>
              <p className="vehicle-live-note">
                Purchased fuel is not measured fuel consumption or tank level.
              </p>
            </GlassCard>
            <GlassCard>
              <h3>Recorded expenses</h3>
              {s.expenses.length ? (
                s.expenses.map((e) => (
                  <div className="fm-la-expense" key={e.currency}>
                    <span>
                      {e.currency} · {e.records} record(s)
                    </span>
                    <strong>{money(e.amount, e.currency)}</strong>
                  </div>
                ))
              ) : (
                <p className="vehicle-live-note">No expense records in this period.</p>
              )}
              <p className="vehicle-live-note">
                Currencies are kept separate. Route estimates, fuel purchases and maintenance costs are
                not added to expense records.
              </p>
            </GlassCard>
          </div>
          <GlassCard>
            <h3>Detailed fleet performance</h3>
            <Link className="fm-la-link" to="/analytics/fleet">
              View per-vehicle metrics →
            </Link>
          </GlassCard>
        </>
      ) : (
        !load.loading && <GlassCard>Analytics unavailable. Refresh to retry.</GlassCard>
      )}
    </section>
  );
}
function FleetScreen() {
  const [days, D] = useState(30),
    [page, P] = useState(1),
    [status, S] = useState('ALL');
  const overview = useLoad(() => api.summary(days), 'overview:' + days),
    table = useLoad(() => api.vehicles(days, page, status), [days, page, status].join(':')),
    s = overview.value,
    records = table.value;
  const changeDays = (d) => {
      D(d);
      P(1);
    },
    changeStatus = (e) => {
      S(e.target.value);
      P(1);
    };
  function exportPage() {
    if (!records) return;
    csv('fleetmind-fleet-page-' + page + '.csv', [
      ['Period days UTC', days],
      ['Vehicle status filter', status],
      ['Page', page],
      [
        'Registration',
        'Vehicle',
        'Status',
        'Assigned driver',
        'Recorded odometer km',
        'Open shipments current',
        'Delivered in period',
        'Fuel purchase records in period',
        'Purchased litres in period',
        'Overdue maintenance current',
      ],
      ...records.items.map((r) => [
        r.registrationNumber,
        r.name,
        r.status,
        r.assignedDriver ?? 'Unassigned',
        r.odometerKm ?? 'N/A',
        r.openShipments,
        r.delivered,
        r.fuelRecords,
        r.fuelLitres ?? 'N/A',
        r.overdueMaintenance,
      ]),
    ]);
  }
  function refresh() {
    overview.refresh();
    table.refresh();
  }
  return (
    <section className="vehicle-page fm-la-page">
      <ReportHeader
        fleet
        days={days}
        setDays={changeDays}
        load={{ ...overview, loading: overview.loading || table.loading, refresh }}
        onExport={exportPage}
        canExport={!!records}
      />
      {s && (
        <>
          <div className="fm-la-kpis">
            <Metric
              icon={Truck}
              title="Total vehicles"
              value={fmt(s.current.totalVehicles)}
              note="Current fleet"
            />
            <Metric
              icon={CheckCircle2}
              title="Available vehicles"
              value={fmt(s.current.vehicles.AVAILABLE)}
              note="Current status"
            />
            <Metric
              icon={Route}
              title="In transit"
              value={fmt(s.current.vehicles.IN_TRANSIT)}
              note="Current status"
            />
            <Metric
              icon={Users}
              title="Active assignments"
              value={fmt(s.current.activeAssignments)}
              note="Current recorded assignments"
            />
          </div>
          <div className="fm-la-two">
            <Distribution title="Fleet status" counts={s.current.vehicles} />
            <GlassCard>
              <div className="fm-la-panel-head">
                <h3>Fleet availability</h3>
                <small>Current snapshot</small>
              </div>
              <div className="fm-la-quality">
                <strong>{percent(s.current.vehicles.AVAILABLE, s.current.totalVehicles)}</strong>
                <span>Vehicles marked available</span>
              </div>
              <div className="fm-la-numbers">
                <div>
                  <small>Maintenance</small>
                  <strong>{fmt(s.current.vehicles.MAINTENANCE)}</strong>
                </div>
                <div>
                  <small>Inactive</small>
                  <strong>{fmt(s.current.vehicles.INACTIVE)}</strong>
                </div>
                <div>
                  <small>Overdue service records</small>
                  <strong>{fmt(s.current.overdueMaintenance)}</strong>
                </div>
              </div>
              <p className="vehicle-live-note">
                Availability is a recorded status, not historical utilization or vehicle safety
                clearance.
              </p>
            </GlassCard>
          </div>
        </>
      )}
      <GlassCard>
        <div className="fm-la-panel-head">
          <div>
            <h3>Vehicle activity</h3>
            <small>
              Delivery and fuel metrics use selected period; assignments and odometer are current.
            </small>
          </div>
          <label className="fm-la-filter">
            Vehicle status{' '}
            <select value={status} onChange={changeStatus}>
              <option value="ALL">All statuses</option>
              {VEHICLES.map((v) => (
                <option key={v} value={v}>
                  {label(v)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {table.error && (
          <p role="alert" className="vehicle-live-error">
            {table.error}
          </p>
        )}
        {table.loading ? (
          <p className="vehicle-live-note">Loading vehicle records…</p>
        ) : records?.items.length ? (
          <div className="fm-la-scroll">
            <table>
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Status</th>
                  <th>Driver</th>
                  <th>Odometer km</th>
                  <th>Open shipments</th>
                  <th>Delivered</th>
                  <th>Fuel purchases L</th>
                  <th>Overdue service records</th>
                </tr>
              </thead>
              <tbody>
                {records.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.registrationNumber}</strong>
                      <small>
                        {r.name} · {r.vehicleType}
                      </small>
                    </td>
                    <td>
                      <span className="fm-la-chip">{label(r.status)}</span>
                    </td>
                    <td>{r.assignedDriver || 'Unassigned'}</td>
                    <td>{fmt(r.odometerKm, 2)}</td>
                    <td>{fmt(r.openShipments)}</td>
                    <td>{fmt(r.delivered)}</td>
                    <td>
                      {fmt(r.fuelLitres, 2)}
                      <small>{r.fuelRecords} record(s)</small>
                    </td>
                    <td>{fmt(r.overdueMaintenance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          records && (
            <div className="fm-la-empty">
              <Truck size={28} />
              <p>No matching vehicles.</p>
            </div>
          )
        )}
        <Pager page={page} setPage={P} hasNext={records?.hasNext} disabled={table.loading} />
        <p className="vehicle-live-note">
          Exports the current table page only. Odometer is the last recorded cumulative value, not
          distance driven during this period.
        </p>
      </GlassCard>
      <div className="fm-la-links">
        <Link to="/vehicles">Manage vehicles →</Link>
        <Link to="/maintenance">Maintenance →</Link>
        <Link to="/analytics">Organization analytics →</Link>
      </div>
    </section>
  );
}
export function LiveAnalytics() {
  return <SessionGate component={AnalyticsScreen} />;
}
export function LiveFleetPerformance() {
  return <SessionGate component={FleetScreen} />;
}
