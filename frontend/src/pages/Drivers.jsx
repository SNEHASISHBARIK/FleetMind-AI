import { vehicleCapacity } from '../utils/vehicleCapacity.js';
import { usePagedList } from '../hooks/usePagedList.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  Truck,
  Activity,
  PauseCircle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Link2,
  Unlink,
} from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';

import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import {
  DRIVER_STATUSES,
  MANUAL_STATUSES,
  DRIVER_LABELS,
  READ_ROLES,
  WRITE_ROLES,
  ASSIGN_ROLES,
  DELETE_ROLES,
  listDrivers,
  createDriver,
  updateDriver,
  deleteDriver,
  availableVehicles,
  assignVehicle,
  releaseVehicle,
} from '../services/driverApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/drivers.css';
import '../styles/drivers-live.css';

const blank = () => ({
  name: '',
  phone: '',
  licenseNumber: '',
  licenseExpiresAt: '',
  status: 'AVAILABLE',
  assigned: false,
});
function formFor(d) {
  return {
    id: d.id,
    name: d.name,
    phone: d.phone || '',
    licenseNumber: d.licenseNumber,
    licenseExpiresAt: d.licenseExpiresAt?.slice(0, 10) || '',
    status: d.currentAssignment ? 'ON_DUTY' : d.status === 'ON_DUTY' ? 'AVAILABLE' : d.status,
    assigned: !!d.currentAssignment,
  };
}

function AssignmentDialog({ driver, close, onAssigned }) {
  const [purpose, setPurpose] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const { data, loading, error, setError } = usePagedList({
    filters: [q, refresh, purpose],
    page,
    setPage,
    delay: 200,
    load: () => availableVehicles({ q, purpose, page, limit: 10 }),
    onLoaded: () => setSelected(''),
  });
  useEffect(() => {
    const handle = (e) => {
      if (e.key === 'Escape' && !busy) close();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [busy, close]);

  async function submit(event) {
    event.preventDefault();
    if (!selected || busy || loading || !data?.items.some((v) => v.id === selected)) return;
    setBusy(true);
    setError('');
    try {
      await assignVehicle(driver.id, selected);
      onAssigned();
    } catch (e) {
      setError(e?.message || 'Unable to assign vehicle. Refresh to check availability.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vehicle-overlay" onClick={() => !busy && close()}>
      <form
        className="glass vehicle-form"
        role="dialog"
        aria-modal="true"
        aria-label="Assign vehicle"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="panel-heading">
          <h2>Assign Vehicle</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X size={18} />
          </button>
        </div>
        <p>
          Driver: <strong>{driver.name}</strong>
        </p>
        <label>
          Search available vehicles
          <input
            value={q}
            maxLength={100}
            disabled={busy}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Registration or name"
          />
        </label>
        <label>
          Vehicle service
          <select
            value={purpose}
            disabled={busy}
            onChange={(e) => {
              setPurpose(e.target.value);
              setPage(1);
              setSelected('');
            }}
          >
            <option value="">All vehicles</option>
            <option value="CARGO">Cargo capacity</option>
            <option value="PASSENGER">Passenger seats</option>
            <option value="BOTH">Cargo and passengers</option>
          </select>
        </label>
        <p className="vehicle-live-note">
          Cargo dispatch checks kilograms. Passenger dispatch checks seats excluding the driver.
          Assignment places this driver on duty. A pair can handle one active delivery or trip at a time.
        </p>
        {loading ? (
          <p role="status">Loading available vehicles…</p>
        ) : data?.items.length ? (
          <label>
            Vehicle
            <select
              value={selected}
              required
              disabled={busy}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Choose a vehicle</option>
              {data.items.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNumber} · {v.name} · {vehicleCapacity(v)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          !error && (
            <p>
              No available unassigned vehicles match this service.
              <Link to="/vehicles"> Set capacity and availability in Vehicles.</Link>
            </p>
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
              aria-label="Previous vehicles"
              disabled={page <= 1 || loading || busy}
              onClick={() => setPage((x) => x - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Next vehicles"
              disabled={page >= data.totalPages || loading || busy}
              onClick={() => setPage((x) => x + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label="Refresh available vehicles"
          disabled={busy || loading}
          onClick={() => setRefresh((x) => x + 1)}
        >
          <RefreshCw size={18} />
        </button>
        <button type="submit" className="vehicle-primary" disabled={!selected || busy || loading}>
          {busy ? 'Assigning…' : 'Confirm assignment'}
        </button>
      </form>
    </div>
  );
}

function Workspace({ role }) {
  const canWrite = WRITE_ROLES.includes(role),
    canAssign = ASSIGN_ROLES.includes(role),
    canDelete = DELETE_ROLES.includes(role);
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState(''),
    [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10),
    [revision, setRevision] = useState(0);
  const [form, setForm] = useState(null),
    [formError, setFormError] = useState(''),
    [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState(null),
    [rowBusy, setRowBusy] = useState('');

  const { data, loading, error, setError } = usePagedList({
    filters: [query, filter, limit, revision, role],
    page,
    setPage,
    enabled: READ_ROLES.includes(role),
    load: () => listDrivers({ q: query, status: filter, page, limit }),
  });
  useEffect(() => {
    if (!form) return;
    const handler = (e) => {
      if (e.key === 'Escape' && !busy) setForm(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [form, busy]);

  const reload = () => setRevision((x) => x + 1);
  function edit(driver) {
    setFormError('');
    setForm(driver ? formFor(driver) : blank());
  }
  const change = (field, value) => setForm((old) => ({ ...old, [field]: value }));
  async function save(event) {
    event.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setFormError('');
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      licenseNumber: form.licenseNumber.trim().toUpperCase(),
      licenseExpiresAt: form.licenseExpiresAt || null,
      ...(!form.assigned ? { status: form.status } : {}),
    };
    try {
      if (form.id) await updateDriver(form.id, payload);
      else {
        await createDriver(payload);
        setPage(1);
      }
      setForm(null);
      reload();
    } catch (e) {
      setFormError(e?.message || 'Unable to save driver.');
    } finally {
      setBusy(false);
    }
  }
  async function remove(driver) {
    if (
      rowBusy ||
      !window.confirm('Delete ' + driver.name + '? Drivers with assignment history cannot be removed.')
    )
      return;
    setRowBusy(driver.id);
    setError('');
    try {
      await deleteDriver(driver.id);
      if (data?.items.length === 1 && page > 1) setPage((x) => x - 1);
      reload();
    } catch (e) {
      setError(e?.message || 'Unable to delete driver.');
    } finally {
      setRowBusy('');
    }
  }
  async function release(driver) {
    if (
      rowBusy ||
      !window.confirm(
        'End the vehicle assignment for ' + driver.name + '? Assignment history will be preserved.',
      )
    )
      return;
    setRowBusy(driver.id);
    setError('');
    try {
      await releaseVehicle(driver.id);
      reload();
    } catch (e) {
      setError(e?.message || 'Unable to end assignment.');
    } finally {
      setRowBusy('');
    }
  }

  if (!READ_ROLES.includes(role))
    return (
      <div className="vehicle-page">
        <GlassCard>
          <h2>Driver management</h2>
          <p>Your role does not have fleet-management access.</p>
        </GlassCard>
      </div>
    );
  const summary = data?.summary;
  const stats = [
    ['Total Drivers', Users, summary?.total],
    ['Available', Activity, summary?.AVAILABLE],
    ['On Duty', Truck, summary?.ON_DUTY],
    ['On Leave', PauseCircle, summary?.ON_LEAVE],
    ['Inactive', PauseCircle, summary?.INACTIVE],
  ];
  const rows = data?.items || [];

  return (
    <div className="vehicle-page driver-page">
      <div className="welcome">
        <div>
          <h1>Driver Management</h1>
          <p>Manage drivers, availability and vehicle assignments.</p>
        </div>
        {canWrite && (
          <button className="vehicle-primary" onClick={() => edit(null)}>
            <Plus size={18} /> Add Driver
          </button>
        )}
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
          <h2>Fleet Drivers ({data?.total ?? '—'})</h2>
          <label className="vehicle-search">
            <Search size={17} />
            <input
              aria-label="Search drivers"
              placeholder="Search drivers..."
              maxLength={100}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <select
            aria-label="Filter status"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {DRIVER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {DRIVER_LABELS[s]}
              </option>
            ))}
          </select>
          <button
            className="icon-button"
            aria-label="Refresh drivers"
            disabled={loading}
            onClick={reload}
          >
            <RefreshCw size={18} />
          </button>
        </div>
        {error && (
          <p role="alert" className="vehicle-live-error">
            {error}
          </p>
        )}
        {loading ? (
          <p className="vehicle-empty" role="status">
            Loading drivers…
          </p>
        ) : !data && error ? (
          <div className="vehicle-empty">
            <button className="vehicle-primary" onClick={reload}>
              Try again
            </button>
          </div>
        ) : !rows.length ? (
          <div className="vehicle-empty">
            <Users size={42} />
            <h3>{query || filter ? 'No matching drivers' : 'No registered drivers yet'}</h3>
            {canWrite && !query && !filter && (
              <button className="vehicle-primary" onClick={() => edit(null)}>
                <Plus size={16} /> Add Driver
              </button>
            )}
          </div>
        ) : (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {['Driver', 'Phone', 'License', 'Vehicle', 'Status', 'Actions'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="driver-identity">
                        <span className="driver-avatar">
                          {d.name
                            .split(' ')
                            .map((n) => n[0])
                            .slice(0, 2)
                            .join('')}
                        </span>
                        <strong>{d.name}</strong>
                      </div>
                    </td>
                    <td>{d.phone || 'Not recorded'}</td>
                    <td>
                      {d.licenseNumber}
                      <small>
                        {d.licenseExpiresAt
                          ? 'Expires ' + d.licenseExpiresAt.slice(0, 10)
                          : 'Expiry not set'}
                      </small>
                    </td>
                    <td>
                      {d.currentAssignment ? (
                        <Link to={`/vehicles/${d.currentAssignment.vehicle.id}`}>
                          {d.currentAssignment.vehicle.registrationNumber}
                          <small>{vehicleCapacity(d.currentAssignment.vehicle)}</small>
                        </Link>
                      ) : (
                        'Unassigned'
                      )}
                    </td>
                    <td>
                      <span className="vehicle-status" data-status={d.status}>
                        {DRIVER_LABELS[d.status]}
                      </span>
                    </td>
                    <td>
                      <div className="vehicle-actions driver-live-actions">
                        <Link to={`/drivers/${d.id}`}>Details</Link>
                        {canAssign && !d.currentAssignment && d.status === 'AVAILABLE' && (
                          <button
                            type="button"
                            onClick={() => setAssigning(d)}
                            aria-label={'Assign vehicle to ' + d.name}
                          >
                            <Link2 size={16} /> Assign
                          </button>
                        )}
                        {canAssign && d.currentAssignment && (
                          <button
                            type="button"
                            disabled={!!rowBusy}
                            onClick={() => release(d)}
                            aria-label={'Release vehicle from ' + d.name}
                          >
                            <Unlink size={16} /> Release
                          </button>
                        )}
                        {canWrite && (
                          <button type="button" aria-label={'Edit ' + d.name} onClick={() => edit(d)}>
                            <Pencil size={16} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={!!rowBusy}
                            aria-label={'Delete ' + d.name}
                            onClick={() => remove(d)}
                          >
                            <Trash2 size={16} />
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
            <label>
              Per page{' '}
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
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
      <p className="vehicle-live-note">
        PostgreSQL · Live organization drivers and vehicle assignments.
      </p>
      {form && (
        <div className="vehicle-overlay" onClick={() => !busy && setForm(null)}>
          <form
            className="glass vehicle-form"
            role="dialog"
            aria-modal="true"
            aria-label={form.id ? 'Edit driver' : 'Add driver'}
            onClick={(e) => e.stopPropagation()}
            onSubmit={save}
          >
            <div className="panel-heading">
              <h2>{form.id ? 'Edit Driver' : 'Add Driver'}</h2>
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
              Full name
              <input
                required
                minLength={2}
                maxLength={150}
                disabled={busy}
                value={form.name}
                onChange={(e) => change('name', e.target.value)}
              />
            </label>
            <label>
              Phone number (optional)
              <input
                type="tel"
                maxLength={25}
                disabled={busy}
                value={form.phone}
                onChange={(e) => change('phone', e.target.value)}
              />
            </label>
            <label>
              Driving license number
              <input
                required
                minLength={2}
                maxLength={80}
                disabled={busy}
                value={form.licenseNumber}
                onChange={(e) => change('licenseNumber', e.target.value)}
              />
            </label>
            <label>
              License expiry (optional)
              <input
                type="date"
                disabled={busy}
                value={form.licenseExpiresAt}
                onChange={(e) => change('licenseExpiresAt', e.target.value)}
              />
            </label>
            <label>
              Status
              <select
                disabled={form.assigned || busy}
                value={form.status}
                onChange={(e) => change('status', e.target.value)}
              >
                {(form.assigned ? ['ON_DUTY'] : MANUAL_STATUSES).map((s) => (
                  <option value={s} key={s}>
                    {DRIVER_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            {form.assigned && (
              <p className="vehicle-live-note">
                End the current assignment before changing driver status.
              </p>
            )}
            {formError && (
              <p role="alert" className="vehicle-live-error">
                {formError}
              </p>
            )}
            <button type="submit" className="vehicle-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Driver'}
            </button>
          </form>
        </div>
      )}
      {assigning && (
        <AssignmentDialog
          driver={assigning}
          close={() => setAssigning(null)}
          onAssigned={() => {
            setAssigning(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

export default function Drivers() {
  const state = useFleetMindAuth();
  if (state.status !== 'authenticated') return null;
  return <Workspace key={state.session.memberId} role={state.session.role} />;
}
