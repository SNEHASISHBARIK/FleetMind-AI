import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  BrainCircuit,
  Route,
  Activity,
  Wallet,
  Wrench,
  FileText,
  Send,
  Play,
  CheckCircle,
  RefreshCw,
  Trash2,
  Clock,
  AlertTriangle,
  Radio,
} from 'lucide-react';
import GlassCard from '../../components/ui/GlassCard';
import { useFleetMindAuth } from '../../hooks/useFleetMindAuth.js';
import { aiOverview, aiRuns, askAI, runAI } from '../../services/aiApi.js';
import '../../styles/vehicles.css';
import '../../styles/vehicles-live.css';
import '../../styles/ai-command-live.css';
const AGENTS = [
  ['orchestrator', 'Orchestrator', BrainCircuit, 'Fleet overview and coordination'],
  ['route', 'Route Optimizer', Route, 'Review saved route plans'],
  ['monitor', 'Fleet Monitoring', Activity, 'Review delayed and overdue shipments'],
  ['cost', 'Cost Intelligence', Wallet, 'Review recorded fuel expenses'],
  ['maintenance', 'Maintenance Review', Wrench, 'Identify recorded maintenance concerns'],
  ['report', 'Reporting', FileText, 'Summarize organization operations'],
];
const allowed = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
const agentLabel = (id) => AGENTS.find((a) => 'command:' + a[0] === id)?.[1] || 'Fleet analysis';
const welcome = {
  role: 'assistant',
  source: 'LOCAL',
  text: 'Welcome to FleetMind Copilot. Ask about your current fleet, shipments, routes, recorded fuel expenses or maintenance. Local mode uses live organization totals. No operational changes are made.',
};
const suggestions = [
  'Show my fleet overview',
  'Which shipments are delayed?',
  'Review fuel expenses',
  'Review maintenance',
  'Summarize route plans',
];
function Workspace({ role }) {
  const canWrite = allowed.includes(role);
  const [overview, V] = useState(null),
    [runs, R] = useState([]),
    [page, setPage] = useState(1),
    [next, N] = useState(false),
    [revision, setRevision] = useState(0),
    [loading, L] = useState(true),
    [error, E] = useState(''),
    [notice, S] = useState('');
  const [messages, M] = useState([welcome]),
    [question, F] = useState(''),
    [mode, D] = useState('LOCAL'),
    [consent, C] = useState(false),
    [busy, B] = useState('');
  function refreshRuns(change) {
    L(true);
    setRevision(change);
  }
  function goToPage(change) {
    L(true);
    setPage(change);
  }
  const pending = useRef(false),
    mounted = useRef(true),
    chatEnd = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    Promise.all([aiOverview(), aiRuns(page)])
      .then(([v, r]) => {
        if (live) {
          V(v);
          R(r.items);
          N(r.hasNext);
        }
      })
      .catch((e) => live && E(e.message || 'Unable to load fleet intelligence.'))
      .finally(() => live && L(false));
    return () => {
      live = false;
    };
  }, [revision, page]);
  useEffect(() => {
    const el = chatEnd.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);
  const f = overview?.facts,
    connected = overview?.service.connected === true,
    gemini = overview?.service.gemini === true;
  const available = canWrite && connected && !busy;
  async function perform(id, fn) {
    if (pending.current) return;
    pending.current = true;
    B(id);
    E('');
    S('');
    try {
      await fn();
    } catch (e) {
      if (mounted.current) E(e.message || 'AI processing failed.');
    } finally {
      pending.current = false;
      if (mounted.current) B('');
    }
  }
  const refresh = () => {
    E('');
    S('');
    refreshRuns((x) => x + 1);
  };
  function send(e) {
    e.preventDefault();
    const text = question.trim();
    if (!available || text.length < 2 || (mode === 'GEMINI' && (!consent || !gemini))) return;
    const selectedMode = mode,
      allowExternal = selectedMode === 'GEMINI' && consent;
    M((prev) => [...prev, { role: 'user', text }].slice(-39));
    F('');
    C(false);
    perform('chat', async () => {
      try {
        const r = await askAI({ question: text, mode: selectedMode, allowExternal });
        if (mounted.current)
          M((prev) => [...prev, { role: 'assistant', source: r.source, text: r.answer }].slice(-40));
      } catch (e) {
        if (mounted.current) F(text);
        throw e;
      }
    });
  }
  function run(id, label) {
    if (!available) return;
    perform(id, async () => {
      const row = await runAI(id);
      if (!mounted.current) return;
      if (row.status === 'SUCCEEDED') {
        S(label + ' completed. Run saved to PostgreSQL.');
        M((prev) =>
          [
            ...prev,
            { role: 'assistant', source: 'LOCAL', text: label + '\n\n' + row.output.answer },
          ].slice(-40),
        );
      } else E(label + ' failed. The failed run was saved. Check the Python AI service and refresh.');
      goToPage(1);
      refreshRuns((x) => x + 1);
    });
  }
  const stats = [
    [Bot, 'Available analysis agents', AGENTS.length],
    [CheckCircle, 'Completed runs', f?.completedRuns],
    [AlertTriangle, 'Failed runs', f?.failedRuns],
    [Activity, 'Open shipment concerns', f ? f.overdueOpenShipments : undefined],
  ];
  return (
    <div className="vehicle-page fm-ai-page">
      <div className="welcome">
        <div>
          <h1>AI Command Center</h1>
          <p>Analyze your fleet operations with live organization data and assisted recommendations.</p>
        </div>
        <div className="fm-ai-actions">
          <span className={'fm-ai-connection ' + (connected ? 'online' : 'offline')}>
            <Radio size={16} />{' '}
            {loading && !overview
              ? 'Checking service…'
              : connected
                ? 'AI service connected'
                : 'AI service offline'}
          </span>
          <button
            type="button"
            className="icon-button"
            title="Refresh"
            aria-label="Refresh command center"
            onClick={refresh}
            disabled={!!busy || loading}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="fm-ai-success">
          {notice}
        </p>
      )}
      {!connected && !loading && (
        <div className="fm-ai-warning">
          Start the Python AI service on port 8002, then refresh this page. Fleet counts remain available
          from PostgreSQL.
        </div>
      )}
      <div className="vehicle-stats">
        {stats.map(([Icon, label, value]) => (
          <GlassCard key={label}>
            <div className="fm-ai-stat">
              <span className="brand-icon">
                <Icon size={21} />
              </span>
              <small>{label}</small>
              <strong>{value ?? '—'}</strong>
              <small>
                {label === 'Open shipment concerns'
                  ? 'Past recorded delivery time'
                  : 'Organization scope'}
              </small>
            </div>
          </GlassCard>
        ))}
      </div>
      <div className="fm-ai-summary">
        <GlassCard>
          <div className="fm-ai-live-strip">
            {[
              ['Vehicles', f?.vehicles],
              ['Drivers', f?.drivers],
              ['Shipments', f?.shipments],
              ['Delayed', f?.delayedShipments],
              ['Planned routes', f?.plannedRoutes],
              ['Fuel records', f?.fuelRecords],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value ?? '—'}</strong>
              </div>
            ))}
          </div>
          <small className="vehicle-live-note">
            {f
              ? 'PostgreSQL · ' + new Date(f.capturedAt).toLocaleString()
              : 'Loading organization totals…'}
          </small>
        </GlassCard>
      </div>
      <div className="fm-ai-grid">
        <GlassCard>
          <div className="panel-heading">
            <h2>Analysis agents</h2>
            <small>Manual runs · read-only</small>
          </div>
          {AGENTS.map(([id, label, Icon, description]) => (
            <div className="fm-ai-agent" key={id}>
              <span className="fm-ai-agent-icon">
                <Icon size={20} />
              </span>
              <div>
                <strong>{label}</strong>
                <small>{description}</small>
              </div>
              {canWrite && (
                <button
                  type="button"
                  className="vehicle-primary fm-ai-run"
                  disabled={!available}
                  onClick={() => run(id, label)}
                >
                  <Play size={14} />
                  {busy === id ? 'Running…' : 'Run'}
                </button>
              )}
            </div>
          ))}
          <p className="vehicle-live-note">
            These agents analyze recorded facts. They do not dispatch shipments, alter routes, create
            expenses or schedule repairs.
          </p>
        </GlassCard>
        <GlassCard>
          <div className="panel-heading">
            <h2>
              <Bot size={20} /> FleetMind Copilot
            </h2>
            <button
              type="button"
              disabled={!!busy || messages.length === 1}
              className="icon-button"
              title="Clear this chat"
              aria-label="Clear this chat"
              onClick={() => {
                M([welcome]);
                F('');
                C(false);
              }}
            >
              <Trash2 size={17} />
            </button>
          </div>
          <div
            className="fm-ai-chat"
            ref={chatEnd}
            role="log"
            aria-label="FleetMind assistant messages"
            aria-live="polite"
          >
            {messages.map((m, i) => (
              <div key={i} className={'fm-ai-message ' + m.role}>
                <small>
                  {m.role === 'user'
                    ? 'You'
                    : m.source === 'GEMINI'
                      ? 'Gemini · AI response'
                      : 'FleetMind · Local analysis'}
                </small>
                <p>{m.text}</p>
              </div>
            ))}
            {busy === 'chat' && (
              <p className="fm-ai-busy" role="status">
                <Clock size={15} /> Analyzing fleet data…
              </p>
            )}
          </div>
          {canWrite ? (
            <form onSubmit={send} className="fm-ai-chat-form">
              <div className="fm-ai-suggestions">
                {suggestions.map((q) => (
                  <button type="button" key={q} disabled={!!busy} onClick={() => F(q)}>
                    {q}
                  </button>
                ))}
              </div>
              <label className="fm-ai-mode">
                Assistant mode
                <select
                  value={mode}
                  disabled={!!busy}
                  onChange={(e) => {
                    D(e.target.value);
                    C(false);
                  }}
                >
                  <option value="LOCAL">Local · rule-based (no API key)</option>
                  <option value="GEMINI" disabled={!gemini}>
                    Gemini · {gemini ? 'configured' : 'not configured'}
                  </option>
                </select>
              </label>
              {mode === 'GEMINI' && (
                <label className="fm-ai-consent">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={!!busy}
                    onChange={(e) => C(e.target.checked)}
                  />{' '}
                  Send this question and aggregate organization counts to Gemini. Do not enter customer,
                  driver, location or other private details.
                </label>
              )}
              <div className="fm-ai-input">
                <textarea
                  aria-label="Ask FleetMind Copilot"
                  maxLength={800}
                  rows={2}
                  value={question}
                  disabled={!!busy}
                  placeholder="Ask about your fleet…"
                  onChange={(e) => F(e.target.value)}
                />
                <button
                  className="vehicle-primary"
                  type="submit"
                  disabled={
                    !available ||
                    question.trim().length < 2 ||
                    (mode === 'GEMINI' && (!gemini || !consent))
                  }
                >
                  <Send size={18} /> Send
                </button>
              </div>
            </form>
          ) : (
            <p className="vehicle-live-note">
              Your role can view analysis history. A fleet operator can run agents or chat.
            </p>
          )}
          <small className="vehicle-live-note">
            Chat messages are not saved to PostgreSQL. Gemini answers may be incorrect; verify them
            before acting.
          </small>
        </GlassCard>
      </div>
      <GlassCard>
        <div className="panel-heading">
          <h2>Agent run history</h2>
          <small>Saved to PostgreSQL</small>
        </div>
        {runs.length ? (
          <div className="vehicle-table-wrap">
            <table className="vehicle-table">
              <thead>
                <tr>
                  {['Agent', 'Started', 'Status', 'Result'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{agentLabel(r.agentName)}</strong>
                    </td>
                    <td>{new Date(r.startedAt || r.createdAt).toLocaleString()}</td>
                    <td>
                      <span className={'fm-ai-run-status ' + (r.status === 'SUCCEEDED' ? 'ok' : 'bad')}>
                        {r.status === 'SUCCEEDED'
                          ? 'Completed'
                          : r.status === 'FAILED'
                            ? 'Failed'
                            : r.status}
                      </span>
                    </td>
                    <td>
                      {r.output?.answer ? (
                        <details>
                          <summary>View analysis</summary>
                          <p className="fm-ai-run-result">{r.output.answer}</p>
                        </details>
                      ) : (
                        r.error || '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{loading ? 'Loading history…' : 'Run an analysis agent to create your first record.'}</p>
        )}
        <div className="fm-ai-pagination">
          <button
            type="button"
            className="icon-button"
            disabled={page === 1 || loading || !!busy}
            onClick={() => goToPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>Page {page}</span>
          <button
            type="button"
            className="icon-button"
            disabled={!next || loading || !!busy}
            onClick={() => goToPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </GlassCard>
      <div className="vehicle-live-note">
        Read-only recommendations. Manage operations through <Link to="/shipments">Shipments</Link>,{' '}
        <Link to="/vehicles">Vehicles</Link> or <Link to="/routes">Route Planning</Link>. Workflow
        approvals and predictions remain separate modules.
      </div>
    </div>
  );
}
export default function AICommandCenter() {
  const { status, session } = useFleetMindAuth();
  return status === 'authenticated' && session ? (
    <Workspace key={session.memberId + ':' + session.role} role={session.role} />
  ) : (
    <GlassCard>
      <p>Checking session…</p>
    </GlassCard>
  );
}
