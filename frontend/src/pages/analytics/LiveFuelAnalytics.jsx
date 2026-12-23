import { useVehicleOptions } from '../../hooks/useVehicleOptions.js';
import { cell } from '../../utils/csv.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Fuel,
  Wallet,
  Receipt,
  TrendingUp,
  Plus,
  RefreshCw,
  Download,
  Database,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import { Pager, SessionGate } from '../ai/WorkflowReviewShared.jsx';
import { date, writeRoles } from '../../utils/workflow.js';
import * as api from '../../services/fuelAnalyticsApi.js';
import '../../styles/fleet-analytics-live.css';
import '../../styles/fuel-analytics-live.css';

const fmt = (value, d = 3) =>
  value == null ? '—' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: d });
const money = (value, currency = 'INR') =>
  value == null
    ? '—'
    : (() => {
        try {
          return Number(value).toLocaleString('en-IN', {
            style: 'currency',
            currency,
            maximumFractionDigits: 2,
          });
        } catch {
          return fmt(value, 2) + ' ' + currency;
        }
      })();
const price = (cost, litres) => (Number(litres) > 0 ? Number(cost) / Number(litres) : null);
const localDate = (value) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const vehicleLabel = (v) => (v ? v.registrationNumber + ' · ' + v.name : '');
const blank = () => ({
  vehicleId: '',
  vehicle: null,
  litres: '',
  totalCost: '',
  odometerKm: '',
  recordedAt: localDate(Date.now()),
});
function csv(s) {
  const rows = [
    [
      'Recorded at UTC',
      'Registration',
      'Vehicle',
      'Litres purchased',
      'Total cost',
      'Currency',
      'Cost per litre',
      'Recorded odometer km',
    ],
    ...s.items.map((r) => [
      r.recordedAt,
      r.vehicle.registrationNumber,
      r.vehicle.name,
      r.litres,
      r.totalCost,
      r.currency,
      price(r.totalCost, r.litres)?.toFixed(2),
      r.odometerKm,
    ]),
  ];
  const u = URL.createObjectURL(
    new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  const a = document.createElement('a');
  a.href = u;
  a.download = 'fleetmind-fuel-page-' + s.page + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function VehiclePicker({ value, selected, onChange, all = false, disabled = false }) {
  const { q, setQuery: Q, loading, result, error } = useVehicleOptions(api.options);
  const items =
    value && !result.items.some((v) => v.id === value)
      ? [
          { ...(selected || { id: value, name: 'Selected vehicle', registrationNumber: '' }) },
          ...result.items,
        ]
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
      <strong>{value}</strong>
      <small>{note}</small>
    </GlassCard>
  );
}
function FuelForm({ initial, onSave, onCancel, busy, error }) {
  const [latestAllowed] = useState(() => localDate(Date.now()));
  const [f, F] = useState(() =>
    initial
      ? { ...initial, odometerKm: initial.odometerKm ?? '', recordedAt: localDate(initial.recordedAt) }
      : blank(),
  );
  const set = (k, v) => F((old) => ({ ...old, [k]: v }));
  function submit(e) {
    e.preventDefault();
    let recordedAt;
    try {
      recordedAt =
        initial && f.recordedAt === localDate(initial.recordedAt)
          ? initial.recordedAt
          : new Date(f.recordedAt).toISOString();
    } catch {
      return;
    }
    onSave(initial?.id, {
      vehicleId: f.vehicleId,
      litres: f.litres,
      totalCost: f.totalCost,
      odometerKm: f.odometerKm === '' ? null : f.odometerKm,
      recordedAt,
      ...(initial ? { version: initial.version } : {}),
    });
  }
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>{initial ? 'Edit fuel purchase' : 'Record fuel purchase'}</h3>
        <button
          type="button"
          className="icon-button"
          title="Close form"
          onClick={onCancel}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      <form className="fm-fuel-form" onSubmit={submit}>
        <VehiclePicker
          value={f.vehicleId}
          selected={f.vehicle}
          disabled={busy}
          onChange={(v) => F((old) => ({ ...old, vehicleId: v?.id || '', vehicle: v }))}
        />
        <label>
          Purchase date and time (local)
          <input
            type="datetime-local"
            required
            value={f.recordedAt}
            max={latestAllowed}
            onChange={(e) => set('recordedAt', e.target.value)}
            disabled={busy}
          />
        </label>
        <div className="fm-fuel-fields">
          <label>
            Litres purchased
            <input
              type="number"
              required
              min="0.001"
              max="999999999.999"
              step="0.001"
              value={f.litres}
              onChange={(e) => set('litres', e.target.value)}
              disabled={busy}
              placeholder="50"
            />
          </label>
          <label>
            Total cost (₹)
            <input
              type="number"
              required
              min="0"
              max="999999999999.99"
              step="0.01"
              value={f.totalCost}
              onChange={(e) => set('totalCost', e.target.value)}
              disabled={busy}
              placeholder="4750"
            />
          </label>
        </div>
        <label>
          Odometer at purchase (km, optional)
          <input
            type="number"
            min="0"
            max="9999999999.99"
            step=".01"
            value={f.odometerKm}
            onChange={(e) => set('odometerKm', e.target.value)}
            disabled={busy}
            placeholder="15000"
          />
        </label>
        <div className="fm-la-quality">
          <small>Calculated purchase price per litre</small>
          <strong>
            {f.totalCost !== '' && Number(f.litres) > 0 ? money(price(f.totalCost, f.litres)) : '—'}
          </strong>
        </div>
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="vehicle-primary" disabled={busy || !f.vehicleId}>
          {busy ? 'Saving…' : initial ? 'Save changes' : 'Save fuel purchase'}
        </button>
        <p className="vehicle-live-note">
          INR only. This records a purchase, not fuel consumed. It does not update the vehicle odometer
          or create an expense automatically.
        </p>
      </form>
    </GlassCard>
  );
}
function FuelScreen({ role }) {
  const canWrite = writeRoles.includes(role),
    [days, D] = useState(30),
    [page, P] = useState(1),
    [vehicle, V] = useState(null),
    [revision, Q] = useState(0),
    [state, S] = useState({ key: '', result: null, error: '', loading: true }),
    [form, F] = useState(null),
    [busy, B] = useState(false),
    [notice, N] = useState(''),
    [error, E] = useState('');
  const lock = useRef(false),
    id = vehicle?.id || '',
    key = [days, page, id, revision].join(':');
  useEffect(() => {
    let alive = true;
    api
      .records(days, page, id)
      .then((result) => {
        if (alive) S({ key, result, error: '', loading: false });
      })
      .catch((e) => {
        if (alive) S({ key, result: null, error: e.message, loading: false });
      });
    return () => {
      alive = false;
    };
  }, [key, days, page, id]);
  const s = state.key === key ? state.result : null,
    loading = state.key !== key || state.loading,
    refresh = () => Q((x) => x + 1),
    inr = s?.currencies.find((c) => c.currency === 'INR');
  function open(row) {
    F({ row });
    E('');
    N('');
  }
  async function mutation(fn, message) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    E('');
    N('');
    try {
      await fn();
      F(null);
      N(message);
      P(1);
      refresh();
    } catch (e) {
      E(e.message || 'Unable to save.');
    } finally {
      lock.current = false;
      B(false);
    }
  }
  function remove(r) {
    if (
      window.confirm(
        'Delete this fuel purchase for ' +
          r.vehicle.registrationNumber +
          '? The change will be audited.',
      )
    )
      mutation(() => api.remove(r.id, r.version), 'Fuel purchase deleted.');
  }
  const max = Math.max(1, ...(s?.daily.map((x) => x.litres) || [])),
    step = Math.ceil(days / 8);
  return (
    <section className="vehicle-page fm-la-page fm-fuel-page">
      <div className="welcome">
        <div>
          <h1>Fuel Analytics</h1>
          <p>Record fuel purchases and monitor fleet fuel spending.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button className="vehicle-primary" onClick={refresh} disabled={loading || busy}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="vehicle-primary" onClick={() => csv(s)} disabled={!s?.items.length || busy}>
            <Download size={16} /> Export page CSV
          </button>
          {canWrite && (
            <button className="vehicle-primary" onClick={() => open(null)} disabled={busy || !!form}>
              <Plus size={18} /> Add fuel record
            </button>
          )}
        </div>
      </div>
      <GlassCard>
        <div className="fm-fuel-filters">
          <label>
            Purchase period
            <select
              value={days}
              onChange={(e) => {
                D(+e.target.value);
                P(1);
              }}
              disabled={busy}
            >
              {[7, 30, 90].map((d) => (
                <option key={d} value={d}>
                  Last {d} UTC calendar days
                </option>
              ))}
            </select>
          </label>
          <VehiclePicker
            value={id}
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
          {s ? 'As of ' + date(s.capturedAt) : loading ? 'Loading organization purchases…' : ''}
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
      {state.error && (
        <p role="alert" className="vehicle-live-error">
          {state.error}
        </p>
      )}
      {form && (
        <FuelForm
          key={form.row?.id || 'new'}
          initial={form.row}
          busy={busy}
          error={error}
          onCancel={() => {
            F(null);
            E('');
          }}
          onSave={(recordId, body) =>
            mutation(
              () => api.save(recordId, body),
              'Fuel purchase saved. Refresh Analytics or Predictions to see updated records.',
            )
          }
        />
      )}
      {s && (
        <>
          <div className="fm-la-kpis">
            <Metric
              icon={Fuel}
              title="Fuel purchased"
              value={s.litres == null ? '—' : fmt(s.litres) + ' L'}
              note="Selected period"
            />
            <Metric
              icon={Wallet}
              title="INR fuel spend"
              value={money(inr?.totalCost)}
              note="Recorded purchases in INR"
            />
            <Metric
              icon={TrendingUp}
              title="Weighted INR price / L"
              value={inr ? money(price(inr.totalCost, inr.litres)) : '—'}
              note="Total INR cost ÷ INR litres"
            />
            <Metric
              icon={Receipt}
              title="Purchase records"
              value={fmt(s.records, 0)}
              note="Selected period and vehicle"
            />
          </div>
          <div className="fm-la-main-grid">
            <GlassCard>
              <div className="fm-la-panel-head">
                <div>
                  <h3>Fuel purchase activity</h3>
                  <small>Litres purchased · UTC calendar days</small>
                </div>
              </div>
              {s.records ? (
                <>
                  <div className="fm-la-chart-wrap">
                    <div
                      className="fm-la-chart"
                      style={{ minWidth: Math.max(260, s.daily.length * 17) }}
                    >
                      {s.daily.map((r, i) => (
                        <div
                          key={r.day}
                          className="fm-la-chart-day"
                          title={r.day + ' · ' + fmt(r.litres) + ' L'}
                        >
                          <div className="fm-la-chart-bars">
                            <i
                              style={{
                                height: (Math.max(0, r.litres) / max) * 100 + '%',
                                background: '#527de4',
                              }}
                            />
                          </div>
                          <small>
                            {i % step === 0 || i === s.daily.length - 1 ? r.day.slice(5) : ' '}
                          </small>
                        </div>
                      ))}
                    </div>
                  </div>
                  <details className="fm-la-details">
                    <summary>View daily volumes</summary>
                    <div className="fm-la-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>UTC date</th>
                            <th>Purchased litres</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.daily.map((r) => (
                            <tr key={r.day}>
                              <td>{r.day}</td>
                              <td>{fmt(r.litres)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </>
              ) : (
                <div className="fm-la-empty">
                  <Fuel size={30} />
                  No purchases in this period.
                </div>
              )}
            </GlassCard>
            <GlassCard>
              <h3>Recorded spending by currency</h3>
              {s.currencies.length ? (
                s.currencies.map((c) => (
                  <div key={c.currency} className="fm-fuel-currency">
                    <div>
                      <strong>{c.currency}</strong>
                      <small>
                        {c.records} purchase(s) · {fmt(c.litres)} L
                      </small>
                    </div>
                    <div>
                      <strong>{money(c.totalCost, c.currency)}</strong>
                      <small>{money(price(c.totalCost, c.litres), c.currency)} / L</small>
                    </div>
                  </div>
                ))
              ) : (
                <p className="vehicle-live-note">No fuel spending recorded.</p>
              )}
              <p className="vehicle-live-note">
                Currencies are kept separate. Fuel purchases do not measure mileage or actual
                consumption.
              </p>
            </GlassCard>
          </div>
          <GlassCard>
            <div className="fm-la-panel-head">
              <h3>Fuel purchase history ({s.records})</h3>
              <small>20 records per page</small>
            </div>
            {s.items.length ? (
              <div className="fm-la-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date / time</th>
                      <th>Vehicle</th>
                      <th>Litres</th>
                      <th>Total cost</th>
                      <th>Price / L</th>
                      <th>Odometer km</th>
                      {canWrite && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {s.items.map((r) => (
                      <tr key={r.id}>
                        <td>{date(r.recordedAt)}</td>
                        <td>
                          <strong>{r.vehicle.registrationNumber}</strong>
                          <small>{r.vehicle.name}</small>
                        </td>
                        <td>{fmt(r.litres)}</td>
                        <td>{money(r.totalCost, r.currency)}</td>
                        <td>{money(price(r.totalCost, r.litres), r.currency)}</td>
                        <td>{fmt(r.odometerKm, 2)}</td>
                        {canWrite && (
                          <td>
                            {r.currency === 'INR' ? (
                              <div className="fm-fuel-row-actions">
                                <button
                                  className="icon-button"
                                  title="Edit purchase"
                                  aria-label="Edit purchase"
                                  disabled={busy || !!form}
                                  onClick={() => open(r)}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  className="icon-button"
                                  title="Delete purchase"
                                  aria-label="Delete purchase"
                                  disabled={busy || !!form}
                                  onClick={() => remove(r)}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ) : (
                              <small>Read-only currency</small>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="fm-la-empty">
                <Receipt size={28} />
                No matching purchases.
              </div>
            )}
            <Pager page={page} setPage={P} hasNext={s.hasNext} disabled={busy} />
            <p className="vehicle-live-note">
              CSV exports the current table page only. Non-INR records are displayed but cannot be
              modified here.
            </p>
          </GlassCard>
        </>
      )}
      <div className="fm-la-links">
        <Link to="/analytics">Organization analytics →</Link>
        <Link to="/analytics/fleet">Fleet performance →</Link>
        <Link to="/ai/predictions">Predictions →</Link>
      </div>
    </section>
  );
}
export default function LiveFuelAnalytics() {
  return <SessionGate component={FuelScreen} />;
}
