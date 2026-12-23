import { useVehicleOptions } from '../../hooks/useVehicleOptions.js';
import { cell } from '../../utils/csv.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  Fuel,
  Wrench,
  Receipt,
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
import * as api from '../../services/costReportsApi.js';
import '../../styles/fleet-analytics-live.css';
import '../../styles/fuel-analytics-live.css';
import '../../styles/cost-reports-live.css';

const categories = {
  FUEL: 'Fuel',
  MAINTENANCE: 'Maintenance',
  TOLL: 'Toll',
  SALARY: 'Salary',
  INSURANCE: 'Insurance',
  OTHER: 'Other',
};
const label = (v) => (v ? v.registrationNumber + ' · ' + v.name : 'Organization-wide');
const money = (v, c = 'INR') => {
  if (v == null) return '—';
  const match = String(v).match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return String(v) + ' ' + c;
  return (
    (match[1] ? '-' : '') +
    (c === 'INR' ? '₹' : c + ' ') +
    BigInt(match[2]).toLocaleString('en-IN') +
    '.' +
    (match[3] || '').padEnd(2, '0')
  );
};
const localDate = (value) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const inr = (rows) => rows.find((r) => r.currency === 'INR')?.amount ?? '0';
const blank = () => ({
  vehicleId: '',
  vehicle: null,
  category: 'TOLL',
  description: '',
  amount: '',
  incurredAt: localDate(Date.now()),
});
function download(s) {
  const rows = [
    [
      'Incurred at UTC',
      'Vehicle registration',
      'Vehicle',
      'Category',
      'Description',
      'Amount',
      'Currency',
    ],
    ...s.items.map((r) => [
      r.incurredAt,
      r.vehicle?.registrationNumber,
      r.vehicle?.name,
      r.category,
      r.description,
      r.amount,
      r.currency,
    ]),
  ];
  const url = URL.createObjectURL(
    new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'fleetmind-expenses-page-' + s.page + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function VehiclePicker({ value, selected, onChange, filter = false, disabled = false }) {
  const { q, setQuery: Q, loading, result, error } = useVehicleOptions(api.options);
  const current =
    value && value !== 'UNASSIGNED' && !result.items.some((v) => v.id === value)
      ? [selected || { id: value, registrationNumber: '', name: 'Selected vehicle' }, ...result.items]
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
        {filter ? 'Vehicle filter' : 'Vehicle (optional)'}
        <select
          value={value}
          onChange={(e) =>
            onChange(e.target.value, current.find((v) => v.id === e.target.value) || null)
          }
          disabled={disabled || loading}
        >
          <option value="">
            {filter ? 'All vehicles and organization' : 'Organization-wide (no vehicle)'}
          </option>
          {filter && <option value="UNASSIGNED">Organization-wide only</option>}
          {current.map((v) => (
            <option key={v.id} value={v.id}>
              {label(v)}
            </option>
          ))}
        </select>
      </label>
      {loading && <small>Loading vehicles…</small>}
      {error && (
        <small role="alert" className="vehicle-live-error">
          {error}
        </small>
      )}
      {result.more && <small>Showing 100 matches. Narrow your search.</small>}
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
function ExpenseForm({ initial, defaults, onSave, onCancel, busy, error }) {
  const [latestAllowed] = useState(() => localDate(Date.now()));
  const [f, F] = useState(() =>
    initial
      ? {
          ...initial,
          vehicleId: initial.vehicleId || '',
          description: initial.description || '',
          incurredAt: localDate(initial.incurredAt),
        }
      : { ...blank(), ...defaults },
  );
  const set = (k, v) => F((old) => ({ ...old, [k]: v }));
  function submit(e) {
    e.preventDefault();
    let incurredAt;
    try {
      incurredAt =
        initial && f.incurredAt === localDate(initial.incurredAt)
          ? initial.incurredAt
          : new Date(f.incurredAt).toISOString();
    } catch {
      return;
    }
    onSave(initial?.id, {
      vehicleId: f.vehicleId || null,
      category: f.category,
      description: f.description.trim() || null,
      amount: f.amount,
      incurredAt,
      ...(initial ? { version: initial.version } : {}),
    });
  }
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <h3>{initial ? 'Edit expense' : 'Record an expense'}</h3>
        <button
          type="button"
          className="icon-button"
          aria-label="Close expense form"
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
          onChange={(id, v) => F((old) => ({ ...old, vehicleId: id, vehicle: v }))}
        />
        <div className="fm-fuel-fields">
          <label>
            Category
            <select value={f.category} onChange={(e) => set('category', e.target.value)} disabled={busy}>
              {Object.entries(categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount (₹)
            <input
              type="number"
              min="0.01"
              max="999999999999.99"
              step="0.01"
              required
              value={f.amount}
              onChange={(e) => set('amount', e.target.value)}
              disabled={busy}
              placeholder="500"
            />
          </label>
        </div>
        <label>
          Expense date and time (local)
          <input
            type="datetime-local"
            required
            value={f.incurredAt}
            max={latestAllowed}
            onChange={(e) => set('incurredAt', e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Description (optional)
          <textarea
            rows={3}
            maxLength={500}
            value={f.description}
            onChange={(e) => set('description', e.target.value)}
            disabled={busy}
            placeholder="e.g. Highway toll receipt"
          />
        </label>
        {error && (
          <p className="vehicle-live-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="vehicle-primary" disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Save changes' : 'Save expense'}
        </button>
        <p className="vehicle-live-note">
          Records an INR expense only. Fuel purchases and maintenance records remain separate. Do not
          re-enter them unless you intentionally maintain a separate expense ledger.
        </p>
      </form>
    </GlassCard>
  );
}
function CurrencyRows({ rows, empty }) {
  return rows.length ? (
    rows.map((r) => (
      <div key={r.currency} className="fm-fuel-currency">
        <div>
          <strong>{r.currency}</strong>
          <small>{r.records} record(s)</small>
        </div>
        <strong>{money(r.amount, r.currency)}</strong>
      </div>
    ))
  ) : (
    <p className="vehicle-live-note">{empty}</p>
  );
}
function CostScreen({ role }) {
  const canWrite = writeRoles.includes(role),
    [days, D] = useState(30),
    [page, P] = useState(1),
    [vehicleId, V] = useState(''),
    [vehicle, VS] = useState(null),
    [category, C] = useState('ALL'),
    [revision, Q] = useState(0),
    [pickerRevision, resetPicker] = useState(0),
    [state, S] = useState({ key: '', result: null, error: '', loading: true }),
    [form, F] = useState(null),
    [busy, B] = useState(false),
    [notice, N] = useState(''),
    [error, E] = useState('');
  const lock = useRef(false),
    key = [days, page, vehicleId, category, revision].join(':');
  useEffect(() => {
    let alive = true;
    api
      .records(days, page, vehicleId, category)
      .then((result) => {
        if (alive) S({ key, result, error: '', loading: false });
      })
      .catch((e) => {
        if (alive)
          S({ key, result: null, error: e.message || 'Unable to load expenses.', loading: false });
      });
    return () => {
      alive = false;
    };
  }, [key, days, page, vehicleId, category]);
  const s = state.key === key ? state.result : null,
    loading = state.key !== key || state.loading,
    refresh = () => Q((x) => x + 1);
  function open(row) {
    F({
      row,
      defaults: {
        vehicleId: vehicleId === 'UNASSIGNED' ? '' : vehicleId,
        vehicle,
        category: category === 'ALL' ? 'TOLL' : category,
      },
    });
    E('');
    N('');
  }
  function clearFilters() {
    D(30);
    V('');
    VS(null);
    C('ALL');
    P(1);
    resetPicker((n) => n + 1);
  }
  async function mutate(fn, message) {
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
      E(e.message || 'Unable to save expense.');
    } finally {
      lock.current = false;
      B(false);
    }
  }
  function remove(r) {
    if (
      window.confirm(
        'Delete this expense of ' +
          money(r.amount, r.currency) +
          '? This change is recorded in the audit log.',
      )
    )
      mutate(() => api.remove(r.id, r.version), 'Expense deleted.');
  }
  return (
    <section className="vehicle-page fm-la-page fm-fuel-page fm-cost-page">
      <div className="welcome">
        <div>
          <h1>Cost Reports</h1>
          <p>Manage recorded expenses and review fleet spending.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button className="vehicle-primary" onClick={refresh} disabled={loading || busy}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button
            className="vehicle-primary"
            onClick={() => download(s)}
            disabled={!s?.items.length || busy}
          >
            <Download size={16} /> Export page CSV
          </button>
          {canWrite && (
            <button className="vehicle-primary" onClick={() => open(null)} disabled={busy || !!form}>
              <Plus size={18} /> Add expense
            </button>
          )}
        </div>
      </div>
      <GlassCard>
        <div className="fm-cost-filters">
          <label>
            Expense period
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
            key={pickerRevision}
            value={vehicleId}
            selected={vehicle}
            filter
            disabled={busy}
            onChange={(id, v) => {
              V(id);
              VS(v);
              P(1);
            }}
          />
          <label>
            Expense category
            <select
              value={category}
              onChange={(e) => {
                C(e.target.value);
                P(1);
              }}
              disabled={busy}
            >
              <option value="ALL">All categories</option>
              {Object.entries(categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="fm-cost-filter-summary">
          <span>
            {vehicle
              ? label(vehicle)
              : vehicleId === 'UNASSIGNED'
                ? 'Organization-wide only'
                : 'All vehicles'}
            {' · '}
            {category === 'ALL' ? 'All expense categories' : categories[category]}
            {' · Last '}
            {days} days
          </span>
          {(vehicleId || category !== 'ALL' || days !== 30) && (
            <button type="button" className="vehicle-primary" onClick={clearFilters} disabled={busy}>
              Clear filters
            </button>
          )}
        </div>
        <small>
          {s ? 'As of ' + date(s.capturedAt) : loading ? 'Loading organization expenses…' : ''}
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
        <ExpenseForm
          key={form.row?.id || 'new'}
          initial={form.row}
          defaults={form.defaults}
          busy={busy}
          error={error}
          onCancel={() => {
            F(null);
            E('');
          }}
          onSave={(id, body) =>
            mutate(
              () => api.save(id, body),
              'Expense saved. Refresh Analytics for updated expense totals.',
            )
          }
        />
      )}
      {s && (
        <>
          <div className="fm-la-kpis">
            <Metric
              icon={Wallet}
              title="Recorded expenses · INR"
              value={money(inr(s.ledger))}
              note="Expense ledger · selected filters"
            />
            <Metric
              icon={Receipt}
              title="Expense records"
              value={s.records}
              note="All currencies · selected filters"
            />
            <Metric
              icon={Fuel}
              title="Fuel purchases · INR"
              value={money(inr(s.fuel))}
              note="Fuel ledger · period and vehicle"
            />
            <Metric
              icon={Wrench}
              title="Completed maintenance · INR"
              value={money(inr(s.maintenance))}
              note="Service records · period and vehicle"
            />
          </div>
          <GlassCard>
            <div className="fm-la-panel-head">
              <h3>Spending by category</h3>
              <small>Expense ledger only</small>
            </div>
            {s.ledger.length ? (
              s.ledger.map((group) => (
                <div className="fm-cost-category" key={group.currency}>
                  <div className="fm-la-expense">
                    <strong>{group.currency} expenses</strong>
                    <strong>{money(group.amount, group.currency)}</strong>
                  </div>
                  <div className="fm-la-distribution">
                    {s.categories
                      .filter((c) => c.currency === group.currency)
                      .map((c) => (
                        <div key={c.category}>
                          <div>
                            <span>
                              {categories[c.category] || c.category} · {c.records}
                            </span>
                            <strong>{money(c.amount, c.currency)}</strong>
                          </div>
                          <div className="fm-la-track">
                            <i
                              style={{
                                width:
                                  Math.max(
                                    0,
                                    Math.min(
                                      100,
                                      Number(group.amount) > 0
                                        ? (Number(c.amount) / Number(group.amount)) * 100
                                        : 0,
                                    ),
                                  ) + '%',
                                background: '#527de4',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              ))
            ) : (
              <div className="fm-la-empty">
                <Wallet size={28} />
                <strong>No expenses match these filters</strong>
                <p>
                  {vehicle ? 'Vehicle ' + label(vehicle) + '. ' : ''}
                  Expenses are recorded using Add expense. Fuel purchases and completed maintenance
                  appear in their own sections below.
                </p>
                <div className="fm-cost-empty-actions">
                  {(vehicleId || category !== 'ALL' || days !== 30) && (
                    <button
                      type="button"
                      className="vehicle-primary"
                      onClick={clearFilters}
                      disabled={busy}
                    >
                      Clear filters
                    </button>
                  )}
                  {canWrite && (
                    <button
                      type="button"
                      className="vehicle-primary"
                      onClick={() => open(null)}
                      disabled={busy || !!form}
                    >
                      Add expense
                    </button>
                  )}
                  <Link to="/analytics/fuel">View fuel purchases →</Link>
                </div>
              </div>
            )}
          </GlassCard>
          <div className="fm-la-two">
            <GlassCard>
              <div className="fm-la-panel-head">
                <h3>Fuel purchases</h3>
                <Link className="fm-la-link" to="/analytics/fuel">
                  Fuel Analytics →
                </Link>
              </div>
              <CurrencyRows rows={s.fuel} empty="No matching fuel purchases." />
            </GlassCard>
            <GlassCard>
              <div className="fm-la-panel-head">
                <h3>Completed maintenance costs</h3>
                <Link className="fm-la-link" to="/maintenance">
                  Maintenance →
                </Link>
              </div>
              <CurrencyRows
                rows={s.maintenance}
                empty="No completed maintenance costs recorded for this period."
              />
            </GlassCard>
          </div>
          <p className="vehicle-live-note">
            Source totals use the period and vehicle filters only. They are not added to the expense
            ledger because records may overlap. Route estimates, unknown maintenance costs and mixed
            currencies are not combined into a total.
          </p>
          <GlassCard>
            <div className="fm-la-panel-head">
              <h3>Expense history ({s.records})</h3>
              <small>20 records per page</small>
            </div>
            {s.items.length ? (
              <div className="fm-la-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date / time</th>
                      <th>Vehicle</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Amount</th>
                      {canWrite && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {s.items.map((r) => (
                      <tr key={r.id}>
                        <td>{date(r.incurredAt)}</td>
                        <td>
                          <strong>{r.vehicle?.registrationNumber || 'Organization-wide'}</strong>
                          <small>{r.vehicle?.name || ''}</small>
                        </td>
                        <td>{categories[r.category] || r.category}</td>
                        <td className="fm-cost-description">{r.description || '—'}</td>
                        <td>{money(r.amount, r.currency)}</td>
                        {canWrite && (
                          <td>
                            {r.currency === 'INR' ? (
                              <div className="fm-fuel-row-actions">
                                <button
                                  className="icon-button"
                                  aria-label="Edit expense"
                                  title="Edit expense"
                                  disabled={busy || !!form}
                                  onClick={() => open(r)}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  className="icon-button"
                                  aria-label="Delete expense"
                                  title="Delete expense"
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
                No matching expenses.
              </div>
            )}
            <Pager page={page} setPage={P} hasNext={s.hasNext} disabled={busy} />
            <p className="vehicle-live-note">
              CSV exports the current table page. Existing non-INR records are read-only in this module.
            </p>
          </GlassCard>
        </>
      )}
      <div className="fm-la-links">
        <Link to="/analytics">Organization analytics →</Link>
        <Link to="/analytics/fleet">Fleet performance →</Link>
        <Link to="/ai">Cost Intelligence agent →</Link>
      </div>
    </section>
  );
}
export default function LiveCostReports() {
  return <SessionGate component={CostScreen} />;
}
