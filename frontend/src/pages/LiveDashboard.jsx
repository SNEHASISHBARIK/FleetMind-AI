import { useState, useEffect, useEffectEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  Users,
  Package,
  CheckCircle2,
  Wallet,
  Fuel,
  RefreshCw,
  Activity,
  Route,
  Bot,
  AlertTriangle,
  ArrowUpRight,
  Database,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import TrackingMap from '../components/tracking/TrackingMap.jsx';
import { dashboardApi as api } from '../services/dashboardApi.js';
import {
  READ_ROLES,
  PERIODS,
  label,
  number,
  date,
  money,
  defaultTracking,
  safeRoute,
  validLocation,
  agentName,
  recentAnalysis,
  dashboardMetrics,
} from '../services/dashboardModel.mjs';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/live-dashboard.css';

// Each query refreshes separately. A failed refresh removes its prior snapshot
// instead of displaying stale values as current. Never return a prior tenant's data.
function useResource(loader, key, interval) {
  const [state, setState] = useState({ key: null, data: null, error: '', busy: true });
  const [version, refresh] = useState(0);
  const loadLatest = useEffectEvent(loader);
  useEffect(() => {
    let active = true,
      busy = false,
      timer;
    const load = async () => {
      if (!active || busy) return;
      busy = true;
      setState((old) =>
        old.key === key ? { ...old, busy: true } : { key, data: null, error: '', busy: true },
      );
      try {
        const data = await loadLatest();
        if (active) setState({ key, data, error: '', busy: false });
      } catch (e) {
        if (active)
          setState({ key, data: null, error: e?.message || 'Unable to load records.', busy: false });
      } finally {
        busy = false;
        if (active && interval) timer = setTimeout(load, interval);
      }
    };
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, version, interval]);
  return {
    ...(state.key === key ? state : { data: null, error: '', busy: true }),
    refresh: () => refresh((v) => v + 1),
  };
}
const empty = (r, otherwise = 'No records yet.') =>
  r.error ? (
    <p className="fm-dash-error" role="alert">
      {r.error}
    </p>
  ) : r.busy && !r.data ? (
    <p className="fm-dash-empty">Loading records…</p>
  ) : (
    <p className="fm-dash-empty">{otherwise}</p>
  );
function PanelHead({ title, link, to, sub }) {
  return (
    <div className="fm-dash-panel-head">
      <div>
        <h2>{title}</h2>
        {sub && <small>{sub}</small>}
      </div>
      {to && (
        <Link to={to}>
          {link || 'View'} <ArrowUpRight size={14} />
        </Link>
      )}
    </div>
  );
}
function Metric({ icon: Icon, title, value, note, to, tone }) {
  return (
    <GlassCard className="fm-dash-metric">
      <div className={'fm-dash-icon ' + (tone || '')}>
        <Icon size={22} />
      </div>
      <small>{title}</small>
      <strong>{value}</strong>
      <div className="fm-dash-metric-foot">
        <small>{note}</small>
        <Link to={to} aria-label={'View ' + title}>
          <ArrowUpRight size={16} />
        </Link>
      </div>
    </GlassCard>
  );
}
function Status({ value, passenger = false }) {
  return (
    <span className="fm-dash-status" data-status={value}>
      {passenger && value === 'DELIVERED' ? 'Completed' : label(value)}
    </span>
  );
}
function DeliveryChart({ data, days }) {
  const rows = data?.days || [],
    max = Math.max(1, ...rows.flatMap((r) => [r.created, r.delivered])),
    step = Math.max(1, Math.ceil(rows.length / 7));
  return (
    <>
      <div className="fm-dash-legend">
        <span>
          <i style={{ background: '#6688e9' }} />
          Created
        </span>
        <span>
          <i style={{ background: '#26aa92' }} />
          Delivered
        </span>
      </div>
      {!data.created && !data.delivered ? (
        <p className="fm-dash-empty">No shipment activity in this period.</p>
      ) : (
        <div className="fm-dash-chart-scroll">
          <div className="fm-dash-chart" style={{ minWidth: Math.max(240, rows.length * 11) }}>
            {rows.map((r, i) => (
              <div
                key={r.day}
                className="fm-dash-day"
                title={r.day + ' · ' + r.created + ' created · ' + r.delivered + ' delivered'}
              >
                <div>
                  <i style={{ height: (r.created / max) * 100 + '%', background: '#6688e9' }} />
                  <i style={{ height: (r.delivered / max) * 100 + '%', background: '#26aa92' }} />
                </div>
                <small>{i % step === 0 || i === rows.length - 1 ? r.day.slice(5) : '\u00a0'}</small>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="fm-dash-mini-grid">
        <div>
          <small>Created</small>
          <strong>{number(data.created)}</strong>
        </div>
        <div>
          <small>Delivered</small>
          <strong>{number(data.delivered)}</strong>
        </div>
        <div>
          <small>On-time rate</small>
          <strong>{data.onTimeRate == null ? '—' : number(data.onTimeRate) + '%'}</strong>
        </div>
      </div>
      <small className="fm-dash-note">
        Last {days} UTC calendar days. On-time rate uses deliveries with valid recorded deadlines only.
      </small>
    </>
  );
}
function FleetDistribution({ counts }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0),
    colors = ['#6688e9', '#26aa92', '#dca23f', '#9ba7b9'];
  return (
    <>
      <div className="fm-dash-stack" aria-label="Vehicle status distribution">
        {Object.entries(counts).map(([k, v], i) => (
          <i
            key={k}
            style={{ width: total ? (v / total) * 100 + '%' : '0%', background: colors[i % 4] }}
          />
        ))}
      </div>
      <div className="fm-dash-distribution">
        {Object.entries(counts).map(([k, v], i) => (
          <div key={k}>
            <span>
              <i style={{ background: colors[i % 4] }} />
              {label(k)}
            </span>
            <strong>
              {number(v)} <small>{total ? Math.round((v / total) * 100) + '%' : '—'}</small>
            </strong>
          </div>
        ))}
      </div>
      {!total && <p className="fm-dash-empty">No vehicles registered.</p>}
    </>
  );
}
function MapCard({ overview, revision }) {
  const [selected, setSelected] = useState(''),
    items = overview.data?.items || [],
    id = defaultTracking(items, selected);
  const detail = useResource(
    () => (id ? api.trackingDetail(id) : Promise.resolve(null)),
    id + ':' + revision,
    10000,
  );
  const s = detail.data?.id === id ? detail.data : null,
    r = safeRoute(s),
    latest = validLocation(s?.latest);
  return (
    <GlassCard className="fm-dash-map-card">
      <PanelHead
        title="Fleet tracking"
        sub="Simulated GPS · refreshes every 10 seconds"
        to="/tracking"
        link="Open tracking"
      />
      {overview.error || !overview.data ? (
        empty(overview)
      ) : !id ? (
        <p className="fm-dash-empty">
          No active or previously tracked shipments. Start transit in Shipments and run a simulation in
          Live Tracking.
        </p>
      ) : (
        <>
          <div className="fm-dash-track-select">
            <label>
              Shipment{' '}
              <select value={id} onChange={(e) => setSelected(e.target.value)}>
                {items.map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.reference} · {label(x.status)}
                  </option>
                ))}
              </select>
            </label>
            <span>{number(overview.data.counts?.running)} simulations running</span>
          </div>
          {r ? (
            <TrackingMap
              key={id}
              route={r}
              latest={latest}
              names={r.stops?.length ? [r.stops[0], r.stops.at(-1)] : [s.origin, s.destination]}
            />
          ) : (
            empty(detail, 'No usable saved route for this shipment.')
          )}
          {s && (
            <div className="fm-dash-map-info">
              <div>
                <strong>
                  {s.origin} → {s.destination}
                </strong>
                <small>
                  {s.vehicle?.registrationNumber || 'Unassigned'} · {s.driver?.name || 'Unassigned'}
                </small>
              </div>
              <Status value={s.status} passenger={s.passengerCount != null} />
              <div>
                <strong>{s.progress == null ? '—' : number(s.progress) + '%'}</strong>
                <small>
                  {s.running ? 'Simulation running' : s.latest ? 'Recorded position' : 'Not started'}
                </small>
              </div>
            </div>
          )}
          {latest && (
            <small className="fm-dash-note">
              Last recorded {date(latest.recordedAt)} · simulated, not actual GPS
            </small>
          )}
          {overview.data.limited && (
            <small className="fm-dash-note">Latest 100 trackable shipments shown, active first.</small>
          )}
        </>
      )}
    </GlassCard>
  );
}
function Operations({ snapshot }) {
  const c = snapshot?.current;
  return (
    <GlassCard>
      <PanelHead title="Needs attention" to="/notifications" link="Notifications" />
      {c ? (
        <>
          <div className="fm-dash-alerts">
            {[
              ['Overdue shipments', c.overdue, '/shipments'],
              ['Unassigned open shipments', c.unassigned, '/shipments'],
              ['Overdue maintenance', c.overdueMaintenance, '/maintenance'],
            ].map(([name, value, to]) => (
              <Link key={name} to={to}>
                <span>
                  <AlertTriangle size={16} />
                  {name}
                </span>
                <strong data-severity={value > 0 ? 'warning' : 'normal'}>{number(value)}</strong>
              </Link>
            ))}
          </div>
          {snapshot.overdueShipments?.length > 0 && (
            <div className="fm-dash-overdue">
              {snapshot.overdueShipments.slice(0, 3).map((x) => (
                <Link key={x.id} to={'/shipments/' + x.id}>
                  <span>{x.reference}</span>
                  <small>{date(x.scheduledDeliveryAt)}</small>
                </Link>
              ))}
            </div>
          )}
          <small className="fm-dash-note">Checks recorded deadlines and assignments only.</small>
        </>
      ) : (
        <p className="fm-dash-empty">Operational summary unavailable.</p>
      )}
    </GlassCard>
  );
}
function AIActivity({ resource }) {
  const rows = resource.data?.items?.slice(0, 3);
  return (
    <GlassCard>
      <PanelHead
        title="Recent AI analysis"
        sub="Saved agent results · no new AI calls"
        to="/ai"
        link="Command Center"
      />
      {rows?.length
        ? rows.map((r) => (
            <div className="fm-dash-agent" key={r.id}>
              <div className="fm-dash-agent-head">
                <span className="fm-dash-ai-title">
                  <Bot size={19} /> <strong>{agentName(r)}</strong>
                </span>
                <Status value={r.status} />
              </div>
              <small>{date(r.startedAt || r.createdAt)}</small>
              {recentAnalysis(r) && (
                <p>
                  {recentAnalysis(r)}
                  {r.output.answer.trim().length > 450 ? '…' : ''}
                </p>
              )}
              {r.status === 'FAILED' && <p>Run failed. Review it in AI Command Center.</p>}
            </div>
          ))
        : empty(resource, 'No agent runs recorded. Run an analysis in AI Command Center.')}
    </GlassCard>
  );
}
function RecentShipments({ resource }) {
  const rows = resource.data?.items || [];
  return (
    <GlassCard>
      <PanelHead
        title="Recent shipments"
        sub="Latest 6 created shipments"
        to="/shipments"
        link="All shipments"
      />
      {rows.length ? (
        <div className="fm-dash-table-scroll">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th>Route</th>
                <th>Vehicle</th>
                <th>Status</th>
                <th>Deadline</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={'/shipments/' + r.id}>{r.reference}</Link>
                  </td>
                  <td>
                    {r.origin} → {r.destination}
                  </td>
                  <td>{r.vehicle?.registrationNumber || 'Unassigned'}</td>
                  <td>
                    <Status value={r.status} passenger={r.passengerCount != null} />
                  </td>
                  <td>{date(r.scheduledDeliveryAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        empty(resource, 'No shipments created yet.')
      )}
    </GlassCard>
  );
}
function FinancialRecords({ resource, snapshot, days }) {
  const d = resource.data,
    sections = d && [
      ['Expense ledger', d.ledger],
      ['Fuel purchases', d.fuel],
      ['Completed maintenance', d.maintenance],
    ];
  return (
    <GlassCard>
      <PanelHead
        title="Recorded spending"
        sub={'Last ' + days + ' UTC calendar days'}
        to="/analytics/costs"
        link="Cost reports"
      />
      {sections
        ? sections.map(([name, rows]) => (
            <div className="fm-dash-cost" key={name}>
              <strong>{name}</strong>
              {rows?.length ? (
                rows.map((r) => (
                  <div key={r.currency}>
                    <span>
                      {r.currency} · {number(r.records)} record(s)
                    </span>
                    <b>{money(r.amount, r.currency)}</b>
                  </div>
                ))
              ) : (
                <small>No records</small>
              )}
            </div>
          ))
        : empty(resource)}
      {snapshot?.fuel && (
        <p className="fm-dash-note">
          Fuel purchased: {snapshot.fuel.litres == null ? '—' : number(snapshot.fuel.litres) + ' L'} ·{' '}
          {number(snapshot.fuel.records)} records
        </p>
      )}
      <small className="fm-dash-note">
        Separate sources and currencies; not added together to avoid double-counting.
      </small>
    </GlassCard>
  );
}
function Dashboard({ session }) {
  const [days, setDays] = useState(30),
    [trackingRevision, bumpTracking] = useState(0);
  const summary = useResource(() => api.summary(days), String(days), 60000),
    shipments = useResource(api.shipments, 'shipments', 60000),
    tracking = useResource(api.tracking, 'tracking', 10000),
    runs = useResource(api.agentRuns, 'runs', 60000),
    costs = useResource(() => api.costs(days), String(days), 60000);
  const s = summary.data,
    m = dashboardMetrics(s),
    refresh = () => {
      summary.refresh();
      shipments.refresh();
      tracking.refresh();
      runs.refresh();
      costs.refresh();
      bumpTracking((v) => v + 1);
    };
  return (
    <section className="vehicle-page fm-live-dashboard">
      <div className="fm-dash-heading">
        <div>
          <h1>Welcome, {session.user.name?.trim().split(/\s+/)[0] || 'Fleet Manager'}!</h1>
          <p>{session.organization.name} · Fleet operations overview</p>
        </div>
        <div className="fm-dash-controls">
          <span className="fm-dash-live">
            <Database size={15} />{' '}
            {s ? 'PostgreSQL' : summary.busy ? 'Connecting…' : 'Summary unavailable'}
          </span>
          <label>
            Period{' '}
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {PERIODS.map((d) => (
                <option key={d} value={d}>
                  Last {d} days
                </option>
              ))}
            </select>
          </label>
          <button
            className="vehicle-primary"
            type="button"
            onClick={refresh}
            disabled={summary.busy || shipments.busy || tracking.busy || runs.busy || costs.busy}
          >
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>
      <p className="fm-dash-note">
        {s
          ? 'Updated ' + date(s.capturedAt)
          : summary.busy
            ? 'Loading PostgreSQL records…'
            : 'Summary unavailable'}{' '}
        · Current fleet counts are not period-filtered.
      </p>
      {summary.error && (
        <p className="fm-dash-error" role="alert">
          {summary.error}
        </p>
      )}
      <div className="fm-dash-kpis">
        <Metric
          icon={Truck}
          title="Total vehicles"
          value={number(m.vehicles)}
          note={number(m.available) + ' available'}
          to="/vehicles"
        />
        <Metric
          icon={Users}
          title="Total drivers"
          value={number(m.drivers)}
          note={number(m.onDuty) + ' on duty'}
          to="/drivers"
          tone="violet"
        />
        <Metric
          icon={Package}
          title="Open shipments"
          value={number(m.active)}
          note={number(m.inTransit) + ' in transit'}
          to="/shipments"
          tone="orange"
        />
        <Metric
          icon={CheckCircle2}
          title="Delivered / Completed"
          value={number(m.delivered)}
          note={'Last ' + days + ' days'}
          to="/analytics"
          tone="green"
        />
        <Metric
          icon={Fuel}
          title="Fuel purchased"
          value={m.fuel == null ? '—' : number(m.fuel) + ' L'}
          note={'Last ' + days + ' days'}
          to="/analytics/fuel"
          tone="green"
        />
        <Metric
          icon={Wallet}
          title="Expense ledger (INR)"
          value={money(m.expense, 'INR')}
          note={'Last ' + days + ' days'}
          to="/analytics/costs"
          tone="violet"
        />
      </div>
      <div className="fm-dash-grid wide">
        <MapCard overview={tracking} revision={trackingRevision} />
        <Operations snapshot={s} />
      </div>
      <div className="fm-dash-grid wide">
        <GlassCard>
          <PanelHead title="Shipment activity" to="/analytics" link="Analytics" />
          {s ? <DeliveryChart data={s.delivery} days={days} /> : empty(summary)}
        </GlassCard>
        <GlassCard>
          <PanelHead
            title="Fleet availability"
            sub="Current vehicle status"
            to="/analytics/fleet"
            link="Fleet performance"
          />
          {s ? <FleetDistribution counts={s.current.vehicles} /> : empty(summary)}
          {s && (
            <p className="fm-dash-note">
              {number(s.current.activeAssignments)} active vehicle-driver assignments
            </p>
          )}
        </GlassCard>
      </div>
      <RecentShipments resource={shipments} />
      <div className="fm-dash-grid">
        <AIActivity resource={runs} />
        <FinancialRecords resource={costs} snapshot={s} days={days} />
      </div>
      <GlassCard>
        <PanelHead
          title="Latest saved route"
          sub="Planning estimates · not trip measurements"
          to="/routes"
          link="Route planning"
        />
        {s?.latestRoute ? (
          <div className="fm-dash-route">
            <Route size={25} />
            <div>
              <strong>{s.latestRoute.name}</strong>
              <small>
                {label(s.latestRoute.source)} · {label(s.latestRoute.status)} ·{' '}
                {date(s.latestRoute.createdAt)}
              </small>
            </div>
            <div>
              <small>Distance</small>
              <strong>
                {s.latestRoute.distanceKm == null ? '—' : number(s.latestRoute.distanceKm) + ' km'}
              </strong>
            </div>
            <div>
              <small>Duration</small>
              <strong>
                {s.latestRoute.durationMinutes == null
                  ? '—'
                  : number(s.latestRoute.durationMinutes) + ' min'}
              </strong>
            </div>
            <div>
              <small>Estimated fuel cost</small>
              <strong>{money(s.latestRoute.fuelCostInr, 'INR')}</strong>
            </div>
          </div>
        ) : (
          empty(summary, 'No route plans saved yet.')
        )}
      </GlassCard>
      <div className="fm-dash-footer">
        <Activity size={15} /> Live organization records · dashboard refreshes every minute, tracking
        every 10 seconds
      </div>
    </section>
  );
}
export default function LiveDashboard() {
  const { status, session } = useFleetMindAuth();
  if (status !== 'authenticated' || !session)
    return (
      <GlassCard>
        <p>Checking session…</p>
      </GlassCard>
    );
  if (!READ_ROLES.includes(session.role))
    return (
      <GlassCard>
        <h2>Dashboard access unavailable</h2>
        <p>Your organization role does not have access to fleet-wide analytics.</p>
      </GlassCard>
    );
  return (
    <Dashboard
      key={session.organization.id + ':' + session.memberId + ':' + session.role}
      session={session}
    />
  );
}
