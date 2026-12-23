import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Route, Clock, Fuel, Wallet, RefreshCw, Sparkles, MapPinned, Save } from 'lucide-react';

import PlannerMap from '../components/routes/PlannerMap.jsx';
import { routeColors } from '../components/routes/routeMapModel.js';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import {
  listRouteShipments,
  listRoutePlans,
  previewRoute,
  saveRoute,
  cancelRoute,
} from '../services/routeApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/route-planning-live.css';
const writers = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
const money = (n) =>
  n == null
    ? '—'
    : Number(n).toLocaleString('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
      });
const minutes = (n) => (n == null ? '—' : Math.floor(n / 60) + 'h ' + (n % 60) + 'm');
const source = (s) =>
  s === 'MAPBOX_DRIVING'
    ? 'Mapbox driving'
    : s === 'STRAIGHT_LINE_ESTIMATE'
      ? 'Direct geographic estimate'
      : s === 'WAYPOINT_ESTIMATE'
        ? 'City-stop estimate'
        : 'Unknown / earlier plan';
const objectives = {
  FASTEST: 'Fastest estimated time',
  SHORTEST: 'Shortest distance',
  LOWEST_FUEL_COST: 'Lowest estimated fuel cost',
};
const routeTitle = (o) =>
  o.stops?.length > 2
    ? 'Via ' +
      o.stops
        .slice(1, -1)
        .map((s) => s.name)
        .join(' → ')
    : o.source === 'STRAIGHT_LINE_ESTIMATE'
      ? 'Direct geographic baseline'
      : 'Road route';
function Workspace({ role }) {
  const canWrite = writers.includes(role);
  const mapPanel = useRef(null);
  const [cities, setCities] = useState([]);
  const [shipments, S] = useState([]),
    [plans, P] = useState([]),
    [page, setPage] = useState(1),
    [hasNext, N] = useState(false),
    [revision, setRevision] = useState(0),
    [loading, L] = useState(true),
    [err, E] = useState(''),
    [notice, M] = useState('');
  const [id, I] = useState(''),
    [economy, F] = useState('4'),
    [fuelPrice, C] = useState('95'),
    [speed, U] = useState('45'),
    [objective, O] = useState('FASTEST'),
    [mode, D] = useState('AUTO'),
    [result, R] = useState(null),
    [optionId, T] = useState(''),
    [busy, B] = useState(false);
  function reloadPlans(change) {
    L(true);
    setRevision(change);
  }
  function goToPage(change) {
    L(true);
    setPage(change);
  }
  const pending = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    Promise.all([listRouteShipments(), listRoutePlans(page)])
      .then(([s, p]) => {
        if (!live) return;
        S(s);
        P(p.items);
        setCities(p.cities ?? []);
        N(p.hasNext);
        I((old) => (s.some((x) => x.id === old) ? old : s[0]?.id || ''));
      })
      .catch((e) => live && E(e.message || 'Unable to load route planning.'))
      .finally(() => live && L(false));
    return () => {
      live = false;
    };
  }, [page, revision]);
  const shipment = shipments.find((s) => s.id === id);
  const option =
    result?.assumptions.shipmentId === shipment?.id
      ? result?.options.find((x) => x.id === optionId)
      : null;
  const clear = () => {
    R(null);
    T('');
    E('');
    M('');
  };
  const change = (setter, value) => {
    setter(value);
    clear();
  };
  const refresh = () => {
    clear();
    reloadPlans((x) => x + 1);
  };
  const input = () => ({
    shipmentId: id,
    economy: Number(economy),
    fuelPrice: Number(fuelPrice),
    speed: Number(speed),
    objective,
    mode,
  });
  async function perform(fn) {
    if (pending.current) return;
    pending.current = true;
    B(true);
    E('');
    M('');
    try {
      await fn();
    } catch (e) {
      if (mounted.current) E(e.message || 'Request failed.');
    } finally {
      pending.current = false;
      if (mounted.current) B(false);
    }
  }
  const calculate = (e) => {
    e.preventDefault();
    clear();
    perform(async () => {
      const r = await previewRoute(input());
      if (mounted.current) {
        R(r);
        T(r.recommendedId);
        if (window.matchMedia('(max-width: 1000px)').matches) {
          mapPanel.current?.scrollIntoView({ block: 'start' });
        }
      }
    });
  };
  const save = () =>
    perform(async () => {
      await saveRoute({ ...result.assumptions, optionId });
      if (mounted.current) {
        R(null);
        T('');
        M('Route plan saved in PostgreSQL.');
        goToPage(1);
        reloadPlans((x) => x + 1);
      }
    });
  const cancel = (x) => {
    if (window.confirm('Cancel this saved route plan? Shipment status will not change.'))
      perform(async () => {
        await cancelRoute(x.id);
        if (mounted.current) {
          M('Route plan cancelled.');
          reloadPlans((v) => v + 1);
        }
      });
  };
  return (
    <div className="vehicle-page fm-route-page">
      <div className="welcome">
        <div>
          <h1>Route Planning</h1>
          <p>Compare routes, travel time and fuel estimates for cargo deliveries and passenger trips.</p>
        </div>
        <Link className="vehicle-primary" to="/shipments">
          Manage shipments
        </Link>
      </div>
      {err && (
        <p className="vehicle-live-error" role="alert">
          {err}
        </p>
      )}
      {notice && (
        <p role="status" className="fm-route-success">
          {notice}
        </p>
      )}
      <div className="fm-route-grid">
        <GlassCard className="fm-route-map-panel">
          <div className="panel-heading" ref={mapPanel}>
            <h2>
              <MapPinned size={19} /> Route map
            </h2>
            <small>{shipment?.reference || 'Service area'}</small>
          </div>
          {loading && !cities.length ? (
            <div className="fm-route-empty" role="status">
              Loading map…
            </div>
          ) : (
            <PlannerMap
              cities={cities}
              shipment={shipment}
              options={option ? result.options : undefined}
              selectedId={option?.id}
              onSelect={T}
              busy={busy}
            />
          )}
          {option && (
            <>
              <div className="fm-route-metrics">
                {[
                  [Route, option.distanceKm + ' km', 'Distance'],
                  [Clock, minutes(option.durationMinutes), 'Travel time'],
                  [Fuel, option.fuelLitres + ' L', 'Fuel'],
                  [Wallet, money(option.fuelCost), 'Fuel cost'],
                ].map(([Icon, value, label]) => (
                  <div key={label}>
                    <Icon size={19} />
                    <small>{label}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              <p className="vehicle-live-note">
                {result.notice} Fuel estimates exclude tolls, idling and operating expenses. Not for
                real-world truck navigation.
              </p>
              <h2>Route comparison</h2>
              <div className="fm-route-options">
                {result.options.map((x, i) => (
                  <label key={x.id} className={x.id === optionId ? 'chosen' : ''}>
                    <input
                      type="radio"
                      name="routeOption"
                      checked={x.id === optionId}
                      disabled={busy}
                      onChange={() => T(x.id)}
                    />
                    <span>
                      <strong>
                        <span
                          className="fm-route-dot"
                          style={{ background: routeColors[i % routeColors.length] }}
                        />{' '}
                        Route {String.fromCharCode(65 + i)} · {routeTitle(x)}
                      </strong>
                      <small>{x.stops?.map((s) => s.name).join(' → ')}</small>
                      <small>
                        {source(x.source)} · {x.distanceKm} km · {minutes(x.durationMinutes)} ·{' '}
                        {x.fuelLitres} L · {money(x.fuelCost)}
                      </small>
                    </span>
                    {x.id === result.recommendedId && (
                      <span className="fm-route-recommended">
                        {x.source === 'STRAIGHT_LINE_ESTIMATE' ? 'Lowest estimate' : 'Recommended'}
                      </span>
                    )}
                  </label>
                ))}
              </div>
              {canWrite && (
                <button className="vehicle-primary" disabled={busy || !option} onClick={save}>
                  <Save size={17} /> Save selected route
                </button>
              )}
            </>
          )}
        </GlassCard>
        <GlassCard>
          <div className="panel-heading">
            <h2>
              <Route size={19} /> Plan a delivery or trip
            </h2>
            <button
              type="button"
              className="icon-button"
              title="Refresh"
              aria-label="Refresh shipments and plans"
              disabled={busy || loading}
              onClick={refresh}
            >
              <RefreshCw size={17} />
            </button>
          </div>
          <form
            className="fm-route-form"
            onSubmit={canWrite ? calculate : (event) => event.preventDefault()}
          >
            <label>
              Shipment
              <select
                value={id}
                onChange={(e) => change(I, e.target.value)}
                disabled={loading || busy}
                required
              >
                <option value="">Select shipment or trip</option>
                {shipments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.reference} · {s.passengerCount != null ? 'Passenger trip' : 'Cargo'} · {s.origin}{' '}
                    → {s.destination}
                  </option>
                ))}
              </select>
            </label>
            {shipment && (
              <div className="fm-route-context">
                <strong>
                  {shipment.origin} → {shipment.destination}
                </strong>
                <small>
                  {shipment.vehicle?.registrationNumber || 'Vehicle not yet assigned'} ·{' '}
                  {shipment.status.replaceAll('_', ' ')}
                </small>
                <Link to={'/shipments/' + shipment.id}>Shipment / trip details →</Link>
              </div>
            )}
            {!loading && !shipments.length && (
              <p>
                No open shipments. <Link to="/shipments">Create a shipment</Link> to begin.
              </p>
            )}
            {canWrite ? (
              <>
                <div className="fm-route-fields">
                  <label>
                    Fuel economy (km/L)
                    <input
                      type="number"
                      required
                      min="0.5"
                      max="100"
                      step="0.1"
                      value={economy}
                      disabled={busy}
                      onChange={(e) => change(F, e.target.value)}
                    />
                  </label>
                  <label>
                    Fuel price (₹/L)
                    <input
                      type="number"
                      required
                      min="1"
                      max="1000"
                      step="0.01"
                      value={fuelPrice}
                      disabled={busy}
                      onChange={(e) => change(C, e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Average speed for estimate (km/h)
                  <input
                    type="number"
                    min="5"
                    max="120"
                    step="1"
                    required
                    value={speed}
                    disabled={busy}
                    onChange={(e) => change(U, e.target.value)}
                  />
                </label>
                <label>
                  Optimization goal
                  <select value={objective} disabled={busy} onChange={(e) => change(O, e.target.value)}>
                    {Object.entries(objectives).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Routing method
                  <select value={mode} disabled={busy} onChange={(e) => change(D, e.target.value)}>
                    <option value="AUTO">Automatic · road when available</option>
                    <option value="ESTIMATE">Compare estimated city-stop routes</option>
                  </select>
                </label>
                <small>
                  Fuel prices are estimates.{' '}
                  {cities.length > 0 &&
                    'Supported cities include ' + cities.map((city) => city.name).join(', ') + '.'}
                </small>
                <button className="vehicle-primary" disabled={busy || loading || !shipment}>
                  <Sparkles size={17} /> {busy ? 'Please wait…' : 'Calculate routes'}
                </button>
              </>
            ) : (
              <p>You can view saved plans. A fleet operator can calculate and save routes.</p>
            )}
          </form>
        </GlassCard>
      </div>
      <GlassCard>
        <div className="panel-heading">
          <h2>Saved route plans</h2>
          <small>PostgreSQL · your organization</small>
        </div>
        {plans.length ? (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {[
                    'Route / shipment',
                    'Source',
                    'Distance',
                    'Duration',
                    'Fuel cost',
                    'Status',
                    'Action',
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {plans.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <strong>{x.name}</strong>
                      <br />
                      <small>
                        {x.shipment?.reference || '—'} · {new Date(x.createdAt).toLocaleDateString()}
                      </small>
                    </td>
                    <td>{source(x.estimate?.source)}</td>
                    <td>{x.distanceKm == null ? '—' : x.distanceKm + ' km'}</td>
                    <td>{minutes(x.durationMinutes)}</td>
                    <td>{money(x.estimate?.fuelCost)}</td>
                    <td>{x.status}</td>
                    <td>
                      {canWrite && ['DRAFT', 'PLANNED'].includes(x.status) ? (
                        <button className="icon-button" disabled={busy} onClick={() => cancel(x)}>
                          Cancel
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{loading ? 'Loading route plans…' : 'No saved route plans yet.'}</p>
        )}
        <div className="fm-route-pages">
          <button
            className="icon-button"
            disabled={busy || loading || page === 1}
            onClick={() => goToPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>Page {page}</span>
          <button
            className="icon-button"
            disabled={busy || loading || !hasNext}
            onClick={() => goToPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </GlassCard>
      <p className="vehicle-live-note">
        Saved routes do not dispatch shipments, change delivery status or control the existing simulated
        GPS. Latest 100 open shipments are available for planning.
      </p>
    </div>
  );
}
export default function RoutePlanning() {
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Workspace key={session.memberId + ':' + session.role} role={session.role} />
  ) : (
    <GlassCard>
      <p>Checking session…</p>
    </GlassCard>
  );
}
