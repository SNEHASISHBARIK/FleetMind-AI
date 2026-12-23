import ShipmentBadge from '../components/ui/ShipmentBadge.jsx';
import ShipmentFields from '../components/shipments/ShipmentFields.jsx';
import { shipmentForm, shipmentPayload } from '../components/shipments/shipmentForm.js';
import { usePagedList } from '../hooks/usePagedList.js';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Package,
  Plus,
  Search,
  Pencil,
  X,
  Truck,
  CheckCircle,
  Clock,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import {
  STATUSES,
  LABELS,
  READ_ROLES,
  OPERATE_ROLES,
  listShipments,
  createShipment,
  updateShipment,
} from '../services/shipmentApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/shipments.css';
import '../styles/shipments-live.css';

function Workspace({ role }) {
  const canWrite = OPERATE_ROLES.includes(role);
  const [q, Q] = useState(''),
    [status, S] = useState(''),
    [page, P] = useState(1),
    [revision, R] = useState(0);

  const [form, F] = useState(null),
    [busy, B] = useState(false),
    [formError, FE] = useState('');
  const reload = () => R((v) => v + 1);
  const { data, loading, error } = usePagedList({
    filters: [role, q, status, revision],
    page,
    setPage: P,
    enabled: READ_ROLES.includes(role),
    load: () => listShipments({ q, status, page }),
  });
  useEffect(() => {
    if (!form) return;
    const f = (e) => {
      if (e.key === 'Escape' && !busy) F(null);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [form, busy]);
  function open(s) {
    FE('');
    F(shipmentForm(s ?? {}));
  }
  async function save(e) {
    e.preventDefault();
    if (busy || !form) return;
    B(true);
    FE('');
    const body = shipmentPayload(form);
    try {
      if (form.id) await updateShipment(form.id, body);
      else {
        await createShipment(body);
        Q('');
        S('');
        P(1);
      }
      F(null);
      reload();
    } catch (err) {
      FE(err.message || 'Unable to save shipment.');
    } finally {
      B(false);
    }
  }
  if (!READ_ROLES.includes(role))
    return (
      <GlassCard>
        <h2>Shipment management</h2>
        <p>Your role cannot access shipments.</p>
      </GlassCard>
    );
  const summary = data?.summary;
  const passenger = form?.type === 'passenger';
  const title = form?.id ? (passenger ? 'Edit Passenger Trip' : 'Edit Shipment') : 'New Shipment';
  const stats = [
    ['Total Shipments', Package, summary?.total],
    ['Pending', Clock, summary?.PENDING],
    ['Assigned', Truck, summary?.ASSIGNED],
    ['In Transit', Truck, summary?.IN_TRANSIT],
    ['Delivered / Completed', CheckCircle, summary?.DELIVERED],
    ['Delayed', AlertTriangle, summary?.DELAYED],
  ];
  return (
    <div className="vehicle-page shipment-page shipment-live">
      <div className="welcome">
        <div>
          <h1>Shipment Management</h1>
          <p>Schedule and dispatch cargo deliveries and passenger trips.</p>
        </div>
        {canWrite && (
          <button className="vehicle-primary" onClick={() => open(null)}>
            <Plus size={18} /> New Shipment
          </button>
        )}
      </div>
      <div className="vehicle-stats shipment-live-stats">
        {stats.map(([label, Icon, value]) => (
          <GlassCard key={label} className="kpi">
            <div className="metric-icon">
              <Icon size={20} />
            </div>
            <small>{label}</small>
            <strong>{value ?? '—'}</strong>
            <small>Organization shipments</small>
          </GlassCard>
        ))}
      </div>
      <GlassCard>
        <div className="vehicle-toolbar">
          <h2>Shipments ({data?.total ?? '—'})</h2>
          <label className="vehicle-search">
            <Search size={17} />
            <input
              aria-label="Search shipments"
              value={q}
              maxLength={100}
              placeholder="Search shipments…"
              onChange={(e) => {
                Q(e.target.value);
                P(1);
              }}
            />
          </label>
          <select
            aria-label="Filter shipment status"
            value={status}
            onChange={(e) => {
              S(e.target.value);
              P(1);
            }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === 'DELIVERED' ? 'Delivered / Completed' : LABELS[s]}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Refresh shipments"
            disabled={loading}
            onClick={reload}
          >
            <RefreshCw size={18} />
          </button>
        </div>
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <p role="status">Loading shipments…</p>
        ) : !data ? (
          <button className="vehicle-primary" onClick={reload}>
            Retry
          </button>
        ) : !data.items.length ? (
          <div className="vehicle-empty">
            <Package size={36} />
            <h3>{q || status ? 'No matching shipments' : 'No shipments recorded'}</h3>
          </div>
        ) : (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {[
                    'Shipment',
                    'Customer / Lead passenger',
                    'Route',
                    'Fleet',
                    'Date',
                    'Status',
                    'Actions',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.reference}</strong>
                      <small>
                        {s.passengerCount != null
                          ? `Passenger Trip · ${s.passengerCount} passenger${s.passengerCount === 1 ? '' : 's'}`
                          : s.cargoDescription || 'Cargo not recorded'}
                      </small>
                    </td>
                    <td>{s.customerName}</td>
                    <td>
                      {s.origin}
                      <small>→ {s.destination}</small>
                    </td>
                    <td>
                      {s.vehicle?.registrationNumber || 'Unassigned'}
                      <small>{s.driver?.name || '—'}</small>
                    </td>
                    <td>{s.scheduledDeliveryAt?.slice(0, 10) || 'Not set'}</td>
                    <td>
                      <ShipmentBadge status={s.status} passenger={s.passengerCount != null} />
                    </td>
                    <td>
                      <div className="vehicle-actions">
                        <Link to={'/shipments/' + s.id}>
                          {canWrite && s.status === 'PENDING' ? 'Dispatch / Details' : 'Details'}
                        </Link>
                        {canWrite && s.status === 'PENDING' && (
                          <button aria-label={'Edit ' + s.reference} onClick={() => open(s)}>
                            <Pencil size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="vehicle-live-pagination">
            <span>
              Page {data.page} of {data.totalPages}
            </span>
            <button
              className="icon-button"
              aria-label="Previous page"
              disabled={loading || page <= 1}
              onClick={() => P((v) => v - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-button"
              aria-label="Next page"
              disabled={loading || page >= data.totalPages}
              onClick={() => P((v) => v + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </GlassCard>
      <p className="vehicle-live-note">
        PostgreSQL · Live organization shipments. Update delivery status manually. Tracking uses
        simulated positions.
      </p>
      {form && (
        <div className="vehicle-overlay" onClick={() => !busy && F(null)}>
          <form
            className="glass vehicle-form shipment-live-form"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            onSubmit={save}
          >
            <div className="panel-heading">
              <h2>{title}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => F(null)}
              >
                <X size={18} />
              </button>
            </div>
            <ShipmentFields
              form={form}
              busy={busy}
              change={(field, value) => {
                FE('');
                F((v) => ({ ...v, [field]: value }));
              }}
            />
            <p className="vehicle-live-note">
              {passenger
                ? 'Save as pending. Assign a driver and a vehicle with enough passenger seats from trip details.'
                : 'Save as pending. Assign a driver and vehicle from shipment details.'}
            </p>
            {formError && (
              <p role="alert" className="vehicle-live-error">
                {formError}
              </p>
            )}
            <button className="vehicle-primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : passenger ? 'Save Passenger Trip' : 'Save Shipment'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
export default function Shipments() {
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Workspace key={session.memberId} role={session.role} />
  ) : (
    <GlassCard>
      <p>Checking your session…</p>
    </GlassCard>
  );
}
