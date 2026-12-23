import { vehicleCapacity } from '../utils/vehicleCapacity.js';
import { usePagedList } from '../hooks/usePagedList.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  Plus,
  Search,
  LayoutGrid,
  List,
  Activity,
  Wrench,
  PauseCircle,
  Pencil,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';

import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import {
  VEHICLE_TYPES,
  VEHICLE_STATUSES,
  VEHICLE_LABELS,
  VEHICLE_READ_ROLES,
  VEHICLE_WRITE_ROLES,
  VEHICLE_DELETE_ROLES,
  formatQuantity,
  listVehicles,
  createVehicle,
  updateVehicle,
  deleteVehicle,
} from '../services/vehicleApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';

const blank = () => ({
  registrationNumber: '',
  name: '',
  vehicleType: 'TRUCK',
  status: 'AVAILABLE',
  capacityKg: '',
  passengerSeats: '',
  odometerKm: '0',
});
const formFor = (v) => ({
  id: v.id,
  registrationNumber: v.registrationNumber,
  name: v.name,
  vehicleType: v.vehicleType,
  status: v.status,
  capacityKg: v.capacityKg ?? '',
  passengerSeats: v.passengerSeats ?? '',
  odometerKm: v.odometerKm,
});

function VehicleWorkspace({ role }) {
  const canWrite = VEHICLE_WRITE_ROLES.includes(role);
  const canDelete = VEHICLE_DELETE_ROLES.includes(role);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [grid, setGrid] = useState(false);
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState('');

  const { data, loading, error, setError } = usePagedList({
    filters: [query, filter, limit, revision, role],
    page,
    setPage,
    enabled: VEHICLE_READ_ROLES.includes(role),
    load: () => listVehicles({ q: query, status: filter, page, limit }),
  });
  useEffect(() => {
    if (!form) return;
    function close(event) {
      if (event.key === 'Escape' && !busy) setForm(null);
    }
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [form, busy]);

  function reload() {
    setRevision((x) => x + 1);
  }
  function edit(v) {
    setFormError('');
    setForm(v ? formFor(v) : blank());
  }
  function change(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setFormError('');
    const payload = {
      registrationNumber: form.registrationNumber.trim().toUpperCase(),
      name: form.name.trim(),
      vehicleType: form.vehicleType,
      status: form.status,
      capacityKg: form.capacityKg === '' ? null : String(form.capacityKg),
      passengerSeats: form.passengerSeats === '' ? null : Number(form.passengerSeats),
      odometerKm: String(form.odometerKm),
    };
    try {
      if (form.id) await updateVehicle(form.id, payload);
      else {
        await createVehicle(payload);
        setPage(1);
      }
      setForm(null);
      reload();
    } catch (err) {
      setFormError(err?.message || 'Unable to save vehicle.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(v) {
    if (
      deleting ||
      !window.confirm(
        'Delete ' + v.registrationNumber + '? Vehicles with related records cannot be deleted.',
      )
    )
      return;
    setDeleting(v.id);
    setError('');
    try {
      await deleteVehicle(v.id);
      if (data?.items.length === 1 && page > 1) setPage((old) => old - 1);
      reload();
    } catch (err) {
      setError(err?.message || 'Unable to delete vehicle.');
    } finally {
      setDeleting('');
    }
  }

  if (!VEHICLE_READ_ROLES.includes(role))
    return (
      <div className="vehicle-page">
        <GlassCard>
          <h2>Vehicle management</h2>
          <p>Your current role does not have fleet-management access.</p>
        </GlassCard>
      </div>
    );

  const rows = data?.items || [];
  const summary = data?.summary;
  const stats = [
    ['Total Vehicles', Truck, summary?.total],
    ['Available', PauseCircle, summary?.AVAILABLE],
    ['In Transit', Activity, summary?.IN_TRANSIT],
    ['Maintenance', Wrench, summary?.MAINTENANCE],
    ['Inactive', PauseCircle, summary?.INACTIVE],
  ];
  const actions = (v) => (
    <div className="vehicle-actions">
      <Link to={`/vehicles/${v.id}`}>Details</Link>
      {canWrite && (
        <button type="button" aria-label={'Edit ' + v.registrationNumber} onClick={() => edit(v)}>
          <Pencil size={16} />
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          disabled={!!deleting}
          aria-label={'Delete ' + v.registrationNumber}
          onClick={() => remove(v)}
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );

  return (
    <div className="vehicle-page">
      <div className="welcome">
        <div>
          <h1>Vehicle Management</h1>
          <p>Manage your organization’s vehicles and operational status.</p>
        </div>
        <div className="fm-maintenance-entry" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link className="vehicle-primary" to="/maintenance">
            <Wrench size={18} /> Maintenance
          </Link>
          {canWrite && (
            <button className="vehicle-primary" onClick={() => edit(null)}>
              <Plus size={18} /> Add Vehicle
            </button>
          )}
        </div>
      </div>
      <div className="vehicle-stats vehicle-live-stats">
        {stats.map(([label, Icon, count]) => (
          <GlassCard className="kpi" key={label}>
            <div className="metric-icon">
              <Icon size={20} />
            </div>
            <small>{label}</small>
            <strong>{count ?? '—'}</strong>
            <small>Organization fleet</small>
          </GlassCard>
        ))}
      </div>
      <GlassCard>
        <div className="vehicle-toolbar">
          <h2>Fleet Vehicles ({data?.total ?? '—'})</h2>
          <label className="vehicle-search">
            <Search size={17} />
            <input
              aria-label="Search vehicles"
              placeholder="Search vehicles..."
              value={query}
              maxLength={100}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <select
            aria-label="Filter status"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {VEHICLE_STATUSES.map((s) => (
              <option value={s} key={s}>
                {VEHICLE_LABELS[s]}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Refresh vehicles"
            disabled={loading}
            onClick={reload}
          >
            <RefreshCw size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="Table view"
            aria-pressed={!grid}
            onClick={() => setGrid(false)}
          >
            <List size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="Grid view"
            aria-pressed={grid}
            onClick={() => setGrid(true)}
          >
            <LayoutGrid size={18} />
          </button>
        </div>
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        {loading ? (
          <p className="vehicle-empty" role="status">
            Loading vehicles…
          </p>
        ) : !data && error ? (
          <div className="vehicle-empty">
            <button className="vehicle-primary" onClick={reload}>
              <RefreshCw size={16} /> Try again
            </button>
          </div>
        ) : !rows.length ? (
          <div className="vehicle-empty">
            <Truck size={42} strokeWidth={1.4} />
            <h3>{query || filter ? 'No matching vehicles' : 'No registered vehicles yet'}</h3>
            <p>
              {query || filter
                ? 'Try a different search or status.'
                : 'Add your first vehicle to this organization.'}
            </p>
            {canWrite && !query && !filter && (
              <button className="vehicle-primary" onClick={() => edit(null)}>
                <Plus size={16} /> Add Vehicle
              </button>
            )}
          </div>
        ) : grid ? (
          <div className="vehicle-grid">
            {rows.map((v) => (
              <GlassCard key={v.id}>
                <div className="vehicle-illustration">
                  <Truck size={68} strokeWidth={1.3} />
                </div>
                <h2>{v.registrationNumber}</h2>
                <p>
                  {v.name} · {VEHICLE_LABELS[v.vehicleType] || v.vehicleType}
                </p>
                <span className="vehicle-status" data-status={v.status}>
                  {VEHICLE_LABELS[v.status]}
                </span>
                <p>Driver: {v.assignedDriver?.name || 'Unassigned'}</p>
                <p>{vehicleCapacity(v)}</p>
                <p>Odometer: {formatQuantity(v.odometerKm, 'km')}</p>
                {actions(v)}
              </GlassCard>
            ))}
          </div>
        ) : (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {['Vehicle', 'Driver', 'Status', 'Capacity', 'Odometer', 'Actions'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong>{v.registrationNumber}</strong>
                      <small>
                        {v.name} · {VEHICLE_LABELS[v.vehicleType] || v.vehicleType}
                      </small>
                    </td>
                    <td>{v.assignedDriver?.name || 'Unassigned'}</td>
                    <td>
                      <span className="vehicle-status" data-status={v.status}>
                        {VEHICLE_LABELS[v.status]}
                      </span>
                    </td>
                    <td>{vehicleCapacity(v)}</td>
                    <td>{formatQuantity(v.odometerKm, 'km')}</td>
                    <td>{actions(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="vehicle-live-pagination">
            <label>
              Per page{' '}
              <select
                value={limit}
                onChange={(event) => {
                  setLimit(Number(event.target.value));
                  setPage(1);
                }}
              >
                {[10, 20, 50].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <span>
              Page {data.page} of {data.totalPages}
            </span>
            <button
              className="icon-button"
              aria-label="Previous page"
              disabled={page <= 1 || loading}
              onClick={() => setPage((x) => x - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-button"
              aria-label="Next page"
              disabled={page >= data.totalPages || loading}
              onClick={() => setPage((x) => x + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </GlassCard>
      <p className="vehicle-live-note">PostgreSQL · Live organization vehicles.</p>
      {form && (
        <div className="vehicle-overlay" onClick={() => !busy && setForm(null)}>
          <form
            className="glass vehicle-form"
            role="dialog"
            aria-modal="true"
            aria-label={form.id ? 'Edit vehicle' : 'Add vehicle'}
            onClick={(event) => event.stopPropagation()}
            onSubmit={save}
          >
            <div className="panel-heading">
              <h2>{form.id ? 'Edit Vehicle' : 'Add Vehicle'}</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                disabled={busy}
                onClick={() => setForm(null)}
              >
                <X size={18} />
              </button>
            </div>
            <label>
              Registration number
              <input
                required
                minLength={2}
                maxLength={40}
                value={form.registrationNumber}
                disabled={busy}
                onChange={(e) => change('registrationNumber', e.target.value)}
              />
            </label>
            <label>
              Vehicle model / name
              <input
                required
                minLength={2}
                maxLength={150}
                value={form.name}
                disabled={busy}
                onChange={(e) => change('name', e.target.value)}
              />
            </label>
            <label>
              Vehicle type
              <select
                value={form.vehicleType}
                disabled={busy}
                onChange={(e) => change('vehicleType', e.target.value)}
              >
                {VEHICLE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {VEHICLE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                value={form.status}
                disabled={busy}
                onChange={(e) => change('status', e.target.value)}
              >
                {VEHICLE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {VEHICLE_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Capacity (kg, optional)
              <input
                type="number"
                min="0"
                max="9999999999.99"
                step="0.01"
                value={form.capacityKg}
                disabled={busy}
                onChange={(e) => change('capacityKg', e.target.value)}
              />
            </label>
            <label>
              Passenger seats (optional, exclude the driver)
              <input
                type="number"
                min="1"
                max="32767"
                step="1"
                value={form.passengerSeats}
                disabled={busy}
                onChange={(e) => change('passengerSeats', e.target.value)}
              />
            </label>
            <label>
              Odometer (km)
              <input
                required
                type="number"
                min="0"
                max="9999999999.99"
                step="0.01"
                value={form.odometerKm}
                disabled={busy}
                onChange={(e) => change('odometerKm', e.target.value)}
              />
            </label>
            <p className="vehicle-live-note">
              For cargo, record capacity in kilograms. For passenger trips, record seats excluding the
              driver. Set both for a vehicle used for either service. Assign its driver in Drivers before
              dispatch.
            </p>
            {formError && (
              <p className="vehicle-live-error" role="alert">
                {formError}
              </p>
            )}
            <button className="vehicle-primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save Vehicle'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function Vehicles() {
  const state = useFleetMindAuth();
  if (state.status !== 'authenticated') return null;
  return <VehicleWorkspace key={state.session.memberId} role={state.session.role} />;
}
