import { usePagedList } from '../hooks/usePagedList.js';
import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Truck, Package, Clock, RefreshCw, X, ChevronLeft, ChevronRight } from 'lucide-react';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/shipments.css';
import '../styles/shipments-live.css';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import ShipmentBadge from '../components/ui/ShipmentBadge.jsx';
import {
  LABELS,
  TRANSITIONS,
  READ_ROLES,
  OPERATE_ROLES,
  isShipmentId,
  getShipment,
  dispatchOptions,
  dispatchShipment,
  transitionShipment,
} from '../services/shipmentApi.js';

function DispatchDialog({ shipment, close, done }) {
  const passenger = shipment.passengerCount != null;
  const [q, Q] = useState(''),
    [page, P] = useState(1),
    [selected, S] = useState(''),
    [busy, B] = useState(false),
    [rev, R] = useState(0);
  const {
    data,
    loading,
    error,
    setError: E,
  } = usePagedList({
    filters: [shipment.id, q, rev],
    page,
    setPage: P,
    delay: 200,
    load: () => dispatchOptions(shipment.id, { q, page }),
    onLoaded: () => S(''),
  });
  async function save(e) {
    e.preventDefault();
    if (loading || busy || !selected) return;
    B(true);
    E('');
    try {
      await dispatchShipment(shipment.id, selected);
      done();
    } catch (e) {
      E(e.message || 'Dispatch failed.');
    } finally {
      B(false);
    }
  }
  return (
    <div className="vehicle-overlay" onClick={() => !busy && close()}>
      <form
        className="glass vehicle-form shipment-live-form"
        role="dialog"
        aria-modal="true"
        aria-label="Dispatch shipment"
        onClick={(e) => e.stopPropagation()}
        onSubmit={save}
      >
        <div className="panel-heading">
          <h2>{passenger ? 'Dispatch Passenger Trip' : 'Dispatch Shipment'}</h2>
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            aria-label="Close"
            onClick={close}
          >
            <X size={18} />
          </button>
        </div>
        <p>
          Required capacity:{' '}
          <strong>
            {passenger ? shipment.passengerCount + ' passenger seats' : shipment.weightKg + ' kg'}
          </strong>
        </p>
        <label>
          Find an assigned driver and vehicle
          <input
            maxLength={100}
            value={q}
            disabled={busy}
            onChange={(e) => {
              Q(e.target.value);
              P(1);
            }}
            placeholder="Vehicle registration or driver name"
          />
        </label>
        {loading ? (
          <p role="status">Checking fleet availability…</p>
        ) : data?.items.length ? (
          <label>
            Available pair
            <select value={selected} required disabled={busy} onChange={(e) => S(e.target.value)}>
              <option value="">Choose a driver and vehicle</option>
              {data.items.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.driver.name} · {a.vehicle.registrationNumber} ·{' '}
                  {passenger ? a.vehicle.passengerSeats + ' seats' : a.vehicle.capacityKg + ' kg'}
                </option>
              ))}
            </select>
          </label>
        ) : (
          !error && (
            <div className="vehicle-live-note">
              <p>
                {q
                  ? 'No eligible pair matches your search.'
                  : 'No eligible driver and vehicle pair is ready.'}
              </p>
              <ol>
                <li>
                  <Link to="/vehicles">Open Vehicles</Link> and set an available vehicle's{' '}
                  {passenger
                    ? 'passenger seats to at least ' +
                      shipment.passengerCount +
                      ' (excluding the driver)'
                    : 'cargo capacity to at least ' + shipment.weightKg + ' kg'}
                  .
                </li>
                <li>
                  <Link to="/drivers">Open Drivers</Link> and assign that vehicle to an available driver
                  with a valid recorded license.
                </li>
                <li>
                  Complete or cancel any active cargo delivery or passenger trip for this pair, then
                  refresh here.
                </li>
              </ol>
            </div>
          )
        )}
        {data && (
          <div className="vehicle-live-pagination">
            <span>
              Page {data.page} of {data.totalPages}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Previous pairs"
              disabled={loading || busy || page <= 1}
              onClick={() => P((v) => v - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Next pairs"
              disabled={loading || busy || page >= data.totalPages}
              onClick={() => P((v) => v + 1)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Refresh pairs"
              disabled={loading || busy}
              onClick={() => R((v) => v + 1)}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="vehicle-live-error">
            {error}
          </p>
        )}
        <button type="submit" className="vehicle-primary" disabled={busy || loading || !selected}>
          {busy ? 'Dispatching…' : 'Confirm Dispatch'}
        </button>
      </form>
    </div>
  );
}
function actionLabel(state, to, passenger) {
  if (to === 'IN_TRANSIT') return state === 'DELAYED' ? 'Resume transit' : 'Start transit';
  if (to === 'DELAYED') return 'Report delay';
  if (to === 'DELIVERED') return passenger ? 'Complete trip' : 'Mark delivered';
  return passenger ? 'Cancel trip' : 'Cancel shipment';
}
function Details({ id, role }) {
  const [s, S] = useState(null),
    [loading, L] = useState(true),
    [error, E] = useState(''),
    [rev, R] = useState(0),
    [dispatch, D] = useState(false),
    [action, A] = useState(''),
    [note, N] = useState(''),
    [busy, B] = useState(false),
    [actionError, AE] = useState('');
  const refresh = () => {
    L(true);
    E('');
    R((v) => v + 1);
  };
  useEffect(() => {
    if (!READ_ROLES.includes(role) || !isShipmentId(id)) return;
    let active = true;
    getShipment(id)
      .then((v) => {
        if (active) S(v);
      })
      .catch((e) => {
        if (active) {
          S(null);
          E(e.message || 'Unable to load shipment.');
        }
      })
      .finally(() => {
        if (active) L(false);
      });
    return () => {
      active = false;
    };
  }, [role, id, rev]);
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    B(true);
    AE('');
    try {
      await transitionShipment(id, action, note.trim());
      A('');
      N('');
      refresh();
    } catch (e) {
      AE(e.message || 'Status change failed.');
    } finally {
      B(false);
    }
  }
  const back = (
    <Link className="shipment-back" to="/shipments">
      <ArrowLeft size={17} /> Back to shipments
    </Link>
  );
  if (!READ_ROLES.includes(role) || !isShipmentId(id))
    return (
      <GlassCard>
        {back}
        <h2>Shipment not available</h2>
        <p>Check the shipment ID and your account permissions.</p>
      </GlassCard>
    );
  if (loading)
    return (
      <GlassCard>
        {back}
        <p role="status">Loading shipment…</p>
      </GlassCard>
    );
  if (!s)
    return (
      <GlassCard>
        {back}
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
        <button className="vehicle-primary" onClick={refresh}>
          Retry
        </button>
      </GlassCard>
    );
  const canWrite = OPERATE_ROLES.includes(role);
  const passenger = s.passengerCount != null;
  const fields = [
    [passenger ? 'Lead passenger' : 'Customer', s.customerName],
    passenger ? ['Passengers', s.passengerCount] : ['Cargo', s.cargoDescription || 'Not recorded'],
    ['Pickup', s.origin],
    [passenger ? 'Drop-off' : 'Destination', s.destination],
    ...(passenger ? [] : [['Weight', s.weightKg ? s.weightKg + ' kg' : 'Not recorded']]),
    [passenger ? 'Trip date' : 'Expected delivery', s.scheduledDeliveryAt?.slice(0, 10) || 'Not set'],
    [
      'Vehicle',
      s.vehicle ? (
        <Link to={'/vehicles/' + s.vehicle.id}>
          {s.vehicle.registrationNumber} · {s.vehicle.name}
        </Link>
      ) : (
        'Unassigned'
      ),
    ],
    ['Driver', s.driver ? <Link to={'/drivers/' + s.driver.id}>{s.driver.name}</Link> : 'Unassigned'],
    [
      passenger ? 'Completed at' : 'Delivered at',
      s.deliveredAt ? new Date(s.deliveredAt).toLocaleString() : '—',
    ],
  ];
  return (
    <div className="vehicle-page shipment-page shipment-live">
      {back}
      <div className="welcome">
        <div>
          <h1>{s.reference}</h1>
          <p>{passenger ? 'Passenger trip' : 'Shipment'} details and status history</p>
        </div>
        <ShipmentBadge status={s.status} passenger={passenger} />
        <button className="icon-button" aria-label="Refresh shipment" onClick={refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="shipment-live-grid">
        <GlassCard>
          <h2>
            <Package size={19} /> {passenger ? 'Passenger Trip' : 'Shipment Information'}
          </h2>
          <dl className="shipment-live-fields">
            {fields.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {canWrite && (
            <div className="shipment-live-actions">
              {s.status === 'PENDING' && (
                <button
                  className="vehicle-primary"
                  onClick={() => D(true)}
                  disabled={!passenger && !s.weightKg}
                >
                  <Truck size={17} /> Dispatch
                </button>
              )}
              {(TRANSITIONS[s.status] || []).map((to) => (
                <button
                  key={to}
                  className={to === 'CANCELLED' ? 'shipment-cancel' : 'vehicle-primary'}
                  onClick={() => {
                    A(to);
                    N('');
                    AE('');
                  }}
                >
                  {actionLabel(s.status, to, passenger)}
                </button>
              ))}
            </div>
          )}
          {s.status === 'PENDING' && !passenger && !s.weightKg && (
            <p className="vehicle-live-note">
              Edit this pending shipment and record its weight before dispatch.
            </p>
          )}
          <p className="vehicle-live-note">
            The driver–vehicle assignment remains active after shipment completion. Release it separately
            in Drivers if needed.
          </p>
        </GlassCard>
        <GlassCard>
          <h2>
            <Clock size={19} /> Status Timeline
          </h2>
          {s.events?.length ? (
            <ol className="shipment-live-timeline">
              {s.events.map((e) => (
                <li key={e.id}>
                  <ShipmentBadge status={e.status} passenger={passenger} />
                  <p>{e.description || LABELS[e.status]}</p>
                  <small>{new Date(e.occurredAt).toLocaleString()}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p>No history events recorded for this shipment.</p>
          )}
          <small>Latest 50 status events</small>
        </GlassCard>
      </div>
      {dispatch && (
        <DispatchDialog
          shipment={s}
          close={() => D(false)}
          done={() => {
            D(false);
            refresh();
          }}
        />
      )}
      {action && (
        <div className="vehicle-overlay" onClick={() => !busy && A('')}>
          <form
            className="glass vehicle-form"
            role="dialog"
            aria-modal="true"
            aria-label={actionLabel(s.status, action, passenger)}
            onClick={(e) => e.stopPropagation()}
            onSubmit={save}
          >
            <div className="panel-heading">
              <h2>{actionLabel(s.status, action, passenger)}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => A('')}
              >
                <X size={18} />
              </button>
            </div>
            <p>
              Confirm updating {s.reference} to{' '}
              {passenger && action === 'DELIVERED' ? 'Completed' : LABELS[action]}.
            </p>
            <label>
              {['DELAYED', 'CANCELLED'].includes(action) ? 'Reason (required)' : 'Note (optional)'}
              <textarea
                rows={3}
                maxLength={500}
                required={['DELAYED', 'CANCELLED'].includes(action)}
                value={note}
                disabled={busy}
                onChange={(e) => N(e.target.value)}
              />
            </label>
            {actionError && (
              <p className="vehicle-live-error" role="alert">
                {actionError}
              </p>
            )}
            <button
              className="vehicle-primary"
              type="submit"
              disabled={busy || (['DELAYED', 'CANCELLED'].includes(action) && !note.trim())}
            >
              {busy ? 'Saving…' : 'Confirm status'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
export default function ShipmentDetails() {
  const { id } = useParams();
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Details key={session.memberId + ':' + id} id={id} role={session.role} />
  ) : (
    <GlassCard>
      <p>Checking your session…</p>
    </GlassCard>
  );
}
