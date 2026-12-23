import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Truck, Clock, Activity, MapPin, Play, Pause, RefreshCw, Radio, Route } from 'lucide-react';
import { io } from 'socket.io-client';
import TrackingMap from '../components/tracking/TrackingMap.jsx';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import ShipmentBadge from '../components/ui/ShipmentBadge.jsx';
import {
  trackingOverview,
  getTracking,
  trackingOptions,
  trackingHistory,
  startTracking,
  pauseTracking,
  trackingTicket,
  socketOrigin,
  socketPath,
  TRACK_ROLES,
  SIMULATE_ROLES,
} from '../services/trackingApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/tracking.css';
import '../styles/tracking-live.css';
import '../styles/tracking-upgrade.css';

const type = (r) =>
  r?.source === 'MAPBOX_DRIVING'
    ? 'Saved road route'
    : r?.source === 'WAYPOINT_ESTIMATE'
      ? 'City-stop estimate'
      : 'Direct geographic estimate';
const formatKm = (n) =>
  n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' km';
const minutes = (n) => (n == null ? '—' : Math.floor(n / 60) + 'h ' + (n % 60) + 'm');
function Workspace({ role }) {
  const canWrite = SIMULATE_ROLES.includes(role);
  const [overview, O] = useState(null),
    [id, I] = useState(''),
    [detail, D] = useState(null),
    [history, H] = useState([]),
    [options, Q] = useState({ items: [], locked: true }),
    [choice, U] = useState(''),
    [loading, L] = useState(true),
    [error, E] = useState(''),
    [detailError, DE] = useState(''),
    [busy, B] = useState(false),
    [connected, C] = useState(false),
    [rev, V] = useState(0);
  const alive = useRef(true),
    inflight = useRef(false),
    queued = useRef(false),
    lock = useRef(false);
  const refresh = useCallback(() => V((v) => v + 1), []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!TRACK_ROLES.includes(role)) return;
    if (inflight.current) {
      queued.current = true;
      return;
    }
    inflight.current = true;
    trackingOverview()
      .then((data) => {
        if (alive.current) {
          O(data);
          E('');
          I((old) => (data.items.some((x) => x.id === old) ? old : data.items[0]?.id || ''));
        }
      })
      .catch((e) => {
        if (alive.current) E(e.message || 'Unable to load tracking.');
      })
      .finally(() => {
        inflight.current = false;
        if (alive.current) {
          L(false);
          if (queued.current) {
            queued.current = false;
            refresh();
          }
        }
      });
  }, [rev, role, refresh]);
  useEffect(() => {
    if (!TRACK_ROLES.includes(role)) return;
    let stopped = false,
      retry;
    const socket = io(socketOrigin, {
      path: socketPath,
      autoConnect: false,
      reconnection: false,
      auth: (callback) => {
        trackingTicket()
          .then((x) => {
            if (!stopped) callback({ ticket: x.ticket });
          })
          .catch(() => {
            if (!stopped) callback({});
          });
      },
    });
    const attempt = () => {
      clearTimeout(retry);
      if (!stopped) socket.connect();
    };
    const disconnected = () => {
      if (!stopped) {
        C(false);
        clearTimeout(retry);
        retry = setTimeout(attempt, 8000);
      }
    };
    socket.on('connect', () => {
      C(true);
      refresh();
    });
    socket.on('disconnect', disconnected);
    socket.on('connect_error', disconnected);
    socket.on('tracking:changed', refresh);
    attempt();
    const poll = setInterval(refresh, 10000);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(poll);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [role, refresh]);
  useEffect(() => {
    let current = true;
    if (!id) return;
    Promise.all([getTracking(id), trackingHistory(id)])
      .then(async ([s, h]) => {
        if (!current) return;
        D(s);
        H(h);
        DE('');
        if (!s.latest && !s.routePlanId && s.status === 'IN_TRANSIT') {
          const opts = await trackingOptions(id);
          if (current) {
            Q(opts);
            U((old) => (opts.items.some((x) => x.id === old) ? old : ''));
          }
        } else {
          Q({ items: [], locked: true });
          U('');
        }
      })
      .catch((e) => {
        if (current) DE(e.message || 'Unable to load selected tracking details.');
      });
    return () => {
      current = false;
    };
  }, [id, rev]);
  function select(value) {
    I(value);
    D(null);
    H([]);
    Q({ items: [], locked: true });
    U('');
    DE('');
  }
  const rows = overview?.items || [],
    s = detail?.id === id ? detail : null,
    chosen = options.items.find((o) => o.id === choice),
    route = s?.latest || s?.routePlanId ? s?.route : chosen?.route || s?.route;
  const counts = overview?.counts;
  const stats = [
    ['Active shipments', Truck, counts?.active],
    ['In transit', Activity, counts?.inTransit],
    ['Delayed', Clock, counts?.delayed],
    ['Simulations running', MapPin, counts?.running],
  ];
  async function toggle() {
    if (!s || lock.current) return;
    lock.current = true;
    B(true);
    DE('');
    try {
      const result = await (s.running ? pauseTracking(s.id) : startTracking(s.id, choice || undefined));
      if (alive.current) {
        D(result);
        Q({ items: [], locked: true });
        U('');
        refresh();
      }
    } catch (e) {
      if (alive.current) DE(e.message || 'Simulation action failed.');
    } finally {
      lock.current = false;
      if (alive.current) B(false);
    }
  }
  if (!TRACK_ROLES.includes(role))
    return (
      <GlassCard>
        <h2>Tracking access unavailable</h2>
        <p>Your role cannot view tracking.</p>
      </GlassCard>
    );
  return (
    <section className="vehicle-page tracking-page fm-track-upgrade">
      <div className="welcome">
        <div>
          <h1>Live Fleet Tracking</h1>
          <p>Monitor simulated cargo deliveries and passenger trips along saved routes.</p>
        </div>
        <div className="fm-track-actions">
          <Link className="vehicle-primary" to="/routes">
            <Route size={17} /> Plan routes
          </Link>
          <Link className="vehicle-primary" to="/shipments">
            Manage shipments
          </Link>
        </div>
      </div>
      <div className="vehicle-stats">
        {stats.map(([label, Icon, value]) => (
          <GlassCard className="kpi" key={label}>
            <div className="metric-icon">
              <Icon size={20} />
            </div>
            <small>{label}</small>
            <strong>{loading ? '—' : (value ?? '—')}</strong>
            <small>Organization fleet</small>
          </GlassCard>
        ))}
      </div>
      <div className="fm-tracking-connection">
        <Radio size={17} /> {connected ? 'Live updates connected' : 'Polling fallback · reconnecting'}
        <button type="button" className="icon-button" aria-label="Refresh tracking" onClick={refresh}>
          <RefreshCw size={17} />
        </button>
        <span className="fm-track-source">{counts?.history ?? '—'} previously tracked shipments</span>
      </div>
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {detailError && (
        <p role="alert" className="vehicle-live-error">
          {detailError}
        </p>
      )}
      <div className="tracking-grid">
        <GlassCard>
          <div className="panel-heading">
            <h2>Fleet location</h2>
            <small>Simulated GPS</small>
          </div>
          {s ? (
            <TrackingMap
              key={s.id}
              route={route}
              latest={s.latest}
              names={
                route?.stops?.length ? [route.stops[0], route.stops.at(-1)] : [s.origin, s.destination]
              }
            />
          ) : (
            <div className="tracking-empty">
              {loading || id
                ? 'Loading shipment…'
                : 'No ongoing or previously tracked shipments. Start transit from Shipments.'}
            </div>
          )}
        </GlassCard>
        <GlassCard>
          <h2>Tracking controls</h2>
          <label className="tracking-select">
            Select shipment
            <select value={id} disabled={busy} onChange={(e) => select(e.target.value)}>
              <option value="">Choose shipment</option>
              <optgroup label="Active shipments">
                {rows
                  .filter((x) => ['IN_TRANSIT', 'DELAYED'].includes(x.status))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.reference} · {x.passengerCount != null ? 'Passenger trip' : 'Cargo'} ·{' '}
                      {x.origin} → {x.destination}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Previously tracked">
                {rows
                  .filter((x) => !['IN_TRANSIT', 'DELAYED'].includes(x.status))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.reference} · {x.status}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          {s && (
            <>
              <h3>
                {route?.stops?.length
                  ? route.stops[0] + ' → ' + route.stops.at(-1)
                  : s.origin + ' → ' + s.destination}
              </h3>
              <p>
                {s.vehicle?.registrationNumber || 'Unassigned'} · {s.driver?.name || 'Unassigned'}
              </p>
              <ShipmentBadge status={s.status} passenger={s.passengerCount != null} />
              <p>
                <Link to={'/shipments/' + s.id}>Shipment details →</Link>
              </p>
              {!options.locked && !s.latest && s.status === 'IN_TRANSIT' && (
                <label className="tracking-select">
                  Simulation route
                  <select disabled={busy} value={choice} onChange={(e) => U(e.target.value)}>
                    <option value="">Direct geographic estimate</option>
                    {options.items.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} · {type(o.route)} · {formatKm(o.route.distanceKm)}
                      </option>
                    ))}
                  </select>
                  <small>
                    {options.items.length
                      ? 'Choose a saved plan before the first recorded point.'
                      : 'No eligible saved plans. Create one in Route Planning.'}
                  </small>
                </label>
              )}
              {s.routeError && (
                <p role="alert" className="vehicle-live-error">
                  {s.routeError}
                </p>
              )}
              <div className="fm-track-info">
                <div>
                  <small>Route distance</small>
                  <strong>{formatKm(route?.distanceKm)}</strong>
                </div>
                <div>
                  <small>Saved duration estimate</small>
                  <strong>{minutes(route?.durationMinutes)}</strong>
                </div>
                <div>
                  <small>Estimated remaining</small>
                  <strong>
                    {route?.durationMinutes != null && s.progress != null
                      ? minutes(
                          Math.max(0, Math.round((route.durationMinutes * (100 - s.progress)) / 100)),
                        )
                      : '—'}
                  </strong>
                </div>
                <div>
                  <small>Shipment deadline</small>
                  <strong>
                    {s.scheduledDeliveryAt ? new Date(s.scheduledDeliveryAt).toLocaleDateString() : '—'}
                  </strong>
                </div>
              </div>
              {!!route?.stops?.length && (
                <p className="vehicle-live-note">Route: {route.stops.join(' → ')}</p>
              )}
              <div className="tracking-progress">
                <strong>{s.progress == null ? '—' : s.progress + '%'}</strong>
                <progress value={s.progress ?? 0} max="100" />
                <small>
                  {s.progress === 100
                    ? 'Simulation complete'
                    : s.running
                      ? 'Simulating movement'
                      : s.latest
                        ? 'Paused / historical position'
                        : 'Not started'}
                </small>
              </div>
              {canWrite && (
                <button
                  type="button"
                  className="vehicle-primary"
                  disabled={
                    busy ||
                    (!s.running &&
                      (s.status !== 'IN_TRANSIT' ||
                        !route ||
                        !!s.routeError ||
                        s.progress === 100 ||
                        (!s.latest && options.locked)))
                  }
                  onClick={toggle}
                >
                  {s.running ? <Pause size={17} /> : <Play size={17} />}{' '}
                  {busy
                    ? 'Please wait…'
                    : s.running
                      ? 'Pause simulation'
                      : s.progress === 100
                        ? 'Simulation completed'
                        : s.latest
                          ? 'Resume simulation'
                          : 'Start simulation'}
                </button>
              )}
              {s.status === 'DELIVERED' && (
                <p className="vehicle-live-note">
                  Completed journey. This location is historical. Create a new shipment or trip to run
                  another simulation.
                </p>
              )}
              {s.latest && (
                <dl className="fm-tracking-details">
                  <div>
                    <dt>Latitude</dt>
                    <dd>{s.latest.latitude.toFixed(6)}</dd>
                  </div>
                  <div>
                    <dt>Longitude</dt>
                    <dd>{s.latest.longitude.toFixed(6)}</dd>
                  </div>
                  <div>
                    <dt>Simulated speed</dt>
                    <dd>{s.latest.speedKph ?? '—'} km/h</dd>
                  </div>
                  <div>
                    <dt>Last recorded</dt>
                    <dd>{new Date(s.latest.recordedAt).toLocaleString()}</dd>
                  </div>
                </dl>
              )}
              <p className="vehicle-live-note">
                Accelerated simulation, not real GPS or actual ETA. Pauses when the authorizing session
                expires, transit ends or the bound plan is cancelled. Delivery is updated separately.
              </p>
            </>
          )}
        </GlassCard>
      </div>
      <GlassCard>
        <div className="panel-heading">
          <h2>Trackable shipments</h2>
          <small>{overview?.limited ? 'Latest 100 · active first' : rows.length + ' shown'}</small>
        </div>
        {rows.length ? (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {['Shipment', 'Route', 'Vehicle', 'Status', 'Simulation', 'Action'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id}>
                    <td>{x.reference}</td>
                    <td>
                      {x.origin} → {x.destination}
                    </td>
                    <td>{x.vehicle?.registrationNumber || 'Unassigned'}</td>
                    <td>
                      <ShipmentBadge status={x.status} passenger={x.passengerCount != null} />
                    </td>
                    <td>
                      {x.running
                        ? 'Running'
                        : x.progress === 100
                          ? 'Complete'
                          : x.latest
                            ? 'Paused / historical'
                            : 'Not started'}{' '}
                      · {x.progress == null ? '—' : x.progress + '%'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={busy || x.id === id}
                        onClick={() => select(x.id)}
                      >
                        {x.id === id ? 'Selected' : 'Track'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No trackable shipments yet.</p>
        )}
      </GlassCard>
      <GlassCard>
        <h2>Location history</h2>
        {s && history.length ? (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {['Recorded time', 'Latitude', 'Longitude', 'Speed', 'Source'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.recordedAt).toLocaleString()}</td>
                    <td>{p.latitude.toFixed(6)}</td>
                    <td>{p.longitude.toFixed(6)}</td>
                    <td>{p.speedKph ?? '—'} km/h</td>
                    <td>Simulated</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No simulated positions recorded for this shipment.</p>
        )}
        <p className="vehicle-live-note">Latest 50 simulated records saved in PostgreSQL.</p>
      </GlassCard>
    </section>
  );
}
export default function LiveTracking() {
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Workspace
      key={session.organization.id + ':' + session.memberId + ':' + session.role}
      role={session.role}
    />
  ) : (
    <GlassCard>
      <p>Checking session…</p>
    </GlassCard>
  );
}
