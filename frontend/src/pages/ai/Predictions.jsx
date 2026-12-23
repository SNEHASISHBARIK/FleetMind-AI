import { useEffect, useState } from 'react';
import { Clock, Fuel, Wrench, Activity, Play, Database } from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import { SessionGate, Refresh, Pager } from './WorkflowReviewShared.jsx';
import { writeRoles, date } from '../../utils/workflow.js';
import { useRecords } from '../../hooks/useRecords.js';
import * as api from '../../services/predictionLiveApi.js';
import '../../styles/predictions-live.css';

const TYPES = [
  {
    id: 'DELIVERY_DELAY',
    title: 'Delivery delay',
    label: 'Select open shipment',
    list: 'shipments',
    icon: Clock,
    description: 'Deadline screening, plus a local model when delivery history supports it.',
  },
  {
    id: 'FUEL_CONSUMPTION',
    title: 'Fuel consumption',
    label: 'Select saved route',
    list: 'routes',
    icon: Fuel,
    description: 'Estimate litres from route distance and fuel economy.',
  },
  {
    id: 'MAINTENANCE_RISK',
    title: 'Maintenance review',
    label: 'Select vehicle',
    list: 'vehicles',
    icon: Wrench,
    description: 'Check recorded maintenance status and upcoming work.',
  },
];
const method = {
  RULE_BASED: 'Recorded-data screening',
  FORMULA: 'Route estimate',
  ML_LOGISTIC: 'Experimental ML',
};
const reasons = {
  INVALID_LEAD_TIME: 'The booking lead time is invalid or outside the supported range.',
  TOO_FEW_DELIVERIES: 'At least 40 usable completed deliveries are needed.',
  TOO_FEW_TIME_SEPARATED_DELIVERIES:
    'Not enough completed deliveries before a separate chronological test period.',
  TOO_FEW_BOTH_OUTCOMES: 'The history needs sufficient on-time and late deliveries.',
  NO_LEAD_TIME_VARIATION: 'Booking lead times do not vary enough to train this model.',
  BASELINE_NOT_IMPROVED:
    'The model did not beat the historical late-rate baseline on held-out deliveries.',
  OUTSIDE_TRAINING_RANGE: 'This shipment’s lead time falls outside the training range.',
  ALREADY_DELAYED_OR_NO_FUTURE_DEADLINE:
    'No future prediction is applicable to an overdue or already delayed shipment, or a missing deadline.',
  MODEL_SERVICE_UNAVAILABLE:
    'The local Python model is unavailable. Restart the AI service; recorded-data checks still work.',
};
const typeLabel = (k) => TYPES.find((t) => t.id === k)?.title || k;
const number = (v) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : '—';
function Result({ row }) {
  const p = row?.payload;
  if (!p) return null;
  const m = p.model;
  return (
    <div className="fm-pred-result">
      <div className="fm-pred-result-heading">
        <div>
          <small>{p.entityLabel}</small>
          <h3>{p.headline}</h3>
        </div>
        <span className="fm-pred-method">{method[p.method] || p.method}</span>
      </div>
      {p.method === 'ML_LOGISTIC' && (
        <div className="fm-pred-score">
          <strong>{number(m.lateScore * 100)}%</strong>
          <span>Experimental model-estimated late probability</span>
          <small>Not a calibrated confidence score or live ETA.</small>
        </div>
      )}
      {row.kind === 'DELIVERY_DELAY' && (
        <div className="fm-pred-metrics">
          <div>
            <small>Recorded deadline</small>
            <strong>{date(p.deadline)}</strong>
          </div>
          <div>
            <small>{p.remainingHours < 0 ? 'Hours overdue' : 'Hours remaining'}</small>
            <strong>{p.remainingHours == null ? '—' : number(Math.abs(p.remainingHours))}</strong>
          </div>
          <div>
            <small>Shipment status</small>
            <strong>{p.shipmentStatus?.replaceAll('_', ' ')}</strong>
          </div>
        </div>
      )}
      {row.kind === 'FUEL_CONSUMPTION' && (
        <>
          <div className="fm-pred-score">
            <strong>{number(p.estimateLitres)} L</strong>
            <span>Estimated fuel required</span>
          </div>
          <div className="fm-pred-metrics">
            <div>
              <small>Saved distance</small>
              <strong>{number(p.distanceKm)} km</strong>
            </div>
            <div>
              <small>Fuel economy</small>
              <strong>{number(p.economy)} km/L</strong>
            </div>
            <div>
              <small>Route source</small>
              <strong>{p.routeSource?.replaceAll('_', ' ')}</strong>
            </div>
          </div>
        </>
      )}
      {p.counts && (
        <div className="fm-pred-metrics">
          {[
            ['total', 'Records'],
            ['overdue', 'Overdue'],
            ['upcoming', 'Next 7 days'],
            ['inProgress', 'In progress'],
            ['completed', 'Completed'],
          ].map(([k, label]) => (
            <div key={k}>
              <small>{label}</small>
              <strong>{p.counts[k]}</strong>
            </div>
          ))}
        </div>
      )}
      <ul>
        {(p.reasons || []).map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
      {m && (
        <div className="fm-pred-model">
          <strong>{p.method === 'ML_LOGISTIC' ? 'Model evaluation' : 'Why no ML score?'}</strong>
          {m.reason && <p>{reasons[m.reason] || 'Historical data does not support the model.'}</p>}
          {m.samples !== undefined && (
            <small>
              Usable deliveries: {m.samples} · Training: {m.trainSamples ?? '—'} · Holdout:{' '}
              {m.testSamples ?? '—'}
            </small>
          )}
          {m.brier !== undefined && (
            <small>
              Holdout Brier score: {m.brier.toFixed(4)} · Baseline: {m.baselineBrier?.toFixed(4) ?? '—'}{' '}
              (lower is better)
            </small>
          )}
          <small>
            Recorded deadlines may have been revised; this experimental model uses lead time only.
          </small>
        </div>
      )}
      <small>Captured {date(p.capturedAt)} · Saved to PostgreSQL</small>
    </div>
  );
}
function PredictionPage({ role }) {
  const [kind, K] = useState(TYPES[0].id),
    [target, T] = useState(''),
    [economy, E] = useState(''),
    [data, D] = useState(null),
    [rev, Q] = useState(0),
    [loading, L] = useState(true),
    [error, X] = useState(''),
    [busy, B] = useState(false),
    [result, R] = useState(null);
  const history = useRecords(api.history),
    type = TYPES.find((t) => t.id === kind),
    selected = data?.[type.list]?.find((v) => v.id === target),
    canWrite = writeRoles.includes(role),
    validEconomy =
      economy.trim() !== '' &&
      Number.isFinite(Number(economy)) &&
      Number(economy) >= 0.5 &&
      Number(economy) <= 100;
  useEffect(() => {
    let active = true;
    api
      .options()
      .then((d) => {
        if (active) {
          D(d);
          X('');
        }
      })
      .catch((e) => {
        if (active) X(e.message || 'Unable to load data.');
      })
      .finally(() => {
        if (active) L(false);
      });
    return () => {
      active = false;
    };
  }, [rev]);
  function choose(id) {
    T(id);
    E(kind === 'FUEL_CONSUMPTION' ? String(data?.routes.find((r) => r.id === id)?.economy ?? '') : '');
    R(null);
  }
  function change(k) {
    K(k);
    T('');
    E('');
    R(null);
  }
  async function submit(e) {
    e.preventDefault();
    if (!canWrite || busy || !selected || (kind === 'FUEL_CONSUMPTION' && !validEconomy)) return;
    B(true);
    X('');
    try {
      const row = await api.run({
        kind,
        entityId: target,
        ...(kind === 'FUEL_CONSUMPTION' ? { economy: Number(economy) } : {}),
      });
      R(row);
      history.setPage(1);
      history.refresh();
    } catch (e) {
      X(e.message || 'Analysis failed.');
    } finally {
      B(false);
    }
  }
  function refresh() {
    L(true);
    Q((x) => x + 1);
    history.refresh();
  }
  return (
    <section className="vehicle-page fm-ai-page fm-pred-page">
      <header className="welcome">
        <div>
          <h1>Predictions &amp; Insights</h1>
          <p>Analyze recorded fleet data with transparent methods and limitations.</p>
        </div>
        <div className="fm-pred-header-actions">
          <span className="fm-pred-method">
            <Activity size={14} />{' '}
            {data?.modelConnected ? 'Python model connected' : 'Local screening available'}
          </span>
          <Refresh onClick={refresh} disabled={loading || busy} />
        </div>
      </header>
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      <div className="fm-pred-stat-grid">
        {[
          [Clock, 'Completed deliveries with dates', data?.delivered],
          [Fuel, 'Fuel records', data?.fuelRecords],
          [Wrench, 'Maintenance records', data?.maintenanceRecords],
        ].map(([Icon, title, count]) => (
          <GlassCard key={title}>
            <div className="fm-ai-agent-icon">
              <Icon size={20} />
            </div>
            <small>{title}</small>
            <h2>{count ?? '—'}</h2>
            <small>Organization records</small>
          </GlassCard>
        ))}
      </div>
      <div className="fm-pred-config">
        <GlassCard>
          <h3>Choose an analysis</h3>
          <div className="fm-pred-types">
            {TYPES.map((t) => (
              <button
                type="button"
                key={t.id}
                disabled={busy}
                aria-pressed={kind === t.id}
                onClick={() => change(t.id)}
                className={kind === t.id ? 'selected' : ''}
              >
                <span className="fm-ai-agent-icon">
                  <t.icon size={19} />
                </span>
                <span>
                  <strong>{t.title}</strong>
                  <small>{t.description}</small>
                </span>
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="fm-pred-form">
            <label>
              {type.label}
              <select
                value={target}
                onChange={(e) => choose(e.target.value)}
                disabled={loading || busy || !canWrite}
                required
              >
                <option value="">Choose a record</option>
                {data?.[type.list]?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                    {r.status ? ' · ' + r.status.replaceAll('_', ' ') : ''}
                    {r.distanceKm != null ? ' · ' + number(r.distanceKm) + ' km' : ''}
                  </option>
                ))}
              </select>
            </label>
            {!loading && data?.[type.list]?.length === 0 && (
              <p className="vehicle-live-note">
                {kind === 'FUEL_CONSUMPTION'
                  ? 'Save a route in Route Planning first.'
                  : kind === 'DELIVERY_DELAY'
                    ? 'Create an open shipment first.'
                    : 'Add a vehicle first.'}
              </p>
            )}
            {kind === 'FUEL_CONSUMPTION' && (
              <label>
                Fuel economy (km/L)
                <input
                  type="number"
                  min="0.5"
                  max="100"
                  step="any"
                  value={economy}
                  onChange={(e) => E(e.target.value)}
                  disabled={busy || !canWrite}
                  placeholder="Enter measured or assumed economy"
                  required
                />
              </label>
            )}
            <button
              className="vehicle-primary fm-pred-run"
              disabled={
                !canWrite ||
                loading ||
                busy ||
                !selected ||
                (kind === 'FUEL_CONSUMPTION' && !validEconomy)
              }
            >
              <Play size={16} />
              {busy ? 'Analyzing…' : 'Run analysis'}
            </button>
            <small>
              {canWrite
                ? 'No shipment, vehicle or route status is changed. No data is sent to Gemini.'
                : 'Your role can view saved analyses but cannot create them.'}
            </small>
          </form>
        </GlassCard>
        <GlassCard>
          <h3>Analysis result</h3>
          {result ? (
            <Result row={result} />
          ) : (
            <div className="fm-pred-empty">
              <Activity size={34} />
              <p>Choose a record and run an analysis to see the result here.</p>
              <small>
                Without enough evidence, the system reports a limitation instead of inventing a
                probability.
              </small>
            </div>
          )}
        </GlassCard>
      </div>
      <GlassCard>
        <div className="fm-pred-result-heading">
          <h3>Saved analysis history</h3>
          <small>
            <Database size={13} /> PostgreSQL
          </small>
        </div>
        {history.error && (
          <p role="alert" className="vehicle-live-error">
            {history.error}
          </p>
        )}
        {history.loading ? (
          <p>Loading history…</p>
        ) : history.result.items.length === 0 ? (
          <p className="vehicle-live-note">No analyses recorded yet.</p>
        ) : (
          <div className="fm-pred-history">
            {history.result.items.map((row) => (
              <details key={row.id}>
                <summary>
                  <span>
                    <strong>{typeLabel(row.kind)}</strong>
                    <small>
                      {row.payload?.entityLabel || 'Record'} · {date(row.createdAt)}
                    </small>
                  </span>
                  <span className="fm-pred-method">{method[row.payload?.method] || 'Analysis'}</span>
                </summary>
                <Result row={row} />
              </details>
            ))}
          </div>
        )}
        <Pager
          page={history.page}
          setPage={history.setPage}
          hasNext={history.result.hasNext}
          disabled={history.loading}
        />
      </GlassCard>
      <p className="vehicle-live-note">
        Latest 100 eligible records per category. Historical date counts can exceed usable training
        samples. Fuel and maintenance are not trained ML models.
      </p>
    </section>
  );
}
export default function Predictions() {
  return <SessionGate component={PredictionPage} />;
}
