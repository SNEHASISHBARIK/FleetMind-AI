import { useEffect, useRef, useState } from 'react';
import { authSession } from '../services/authSession.js';
import { Link } from 'react-router-dom';
import { User, Building2, Users, ShieldCheck, Save, RefreshCw, Database, Clock, X } from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { SessionGate, Pager } from './ai/WorkflowReviewShared.jsx';
import { date } from '../utils/workflow.js';
import * as api from '../services/organizationSettingsApi.js';
import '../styles/fleet-analytics-live.css';
import '../styles/organization-settings-live.css';

const roles = ['ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER', 'VIEWER'];
const zones = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
];
const currencies = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'CAD'];
const human = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/^./, (s) => s.toUpperCase());
const preferences = (r) => ({
  name: r.organization.name,
  timezone: r.settings.timezone,
  currency: r.settings.currency,
});
function preview(zone, currency) {
  try {
    return {
      time: new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: zone,
      }).format(new Date()),
      money: new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(1000),
    };
  } catch {
    return { time: 'Unavailable', money: 'Unavailable' };
  }
}
function Team({ currentId, canManage }) {
  const [page, P] = useState(1),
    [revision, R] = useState(0),
    [state, S] = useState({ page: 0, rows: null, error: '', loading: true }),
    [edit, E] = useState(null),
    [busy, B] = useState(false),
    [notice, N] = useState(''),
    [error, H] = useState('');
  const lock = useRef(false),
    data = state.page === page && state.revision === revision ? state.rows : null,
    loading = state.page !== page || state.revision !== revision || state.loading;
  useEffect(() => {
    let alive = true;
    api
      .members(page)
      .then((rows) => {
        if (alive) S({ page, revision, rows, error: '', loading: false });
      })
      .catch((e) => {
        if (alive)
          S({
            page,
            revision,
            rows: null,
            error: e.message || 'Unable to load organization members.',
            loading: false,
          });
      });
    return () => {
      alive = false;
    };
  }, [page, revision]);
  async function save(e) {
    e.preventDefault();
    if (lock.current || !edit) return;
    const row = edit;
    const original = data?.items.find((x) => x.id === row.id);
    if (!original) return;
    if (
      !window.confirm(
        'Change organization access for ' +
          row.name +
          '? This takes effect on subsequent authenticated requests.',
      )
    )
      return;
    lock.current = true;
    B(true);
    N('');
    H('');
    try {
      await api.member(row.id, { role: row.role, isActive: row.isActive });
      E(null);
      N('Membership updated.');
      R((x) => x + 1);
    } catch (e) {
      H(e.message || 'Unable to save membership.');
    } finally {
      lock.current = false;
      B(false);
    }
  }
  return (
    <GlassCard>
      <div className="fm-la-panel-head">
        <div>
          <h3>
            <Users size={19} /> Organization members {data ? '(' + data.total + ')' : ''}
          </h3>
          <small>Existing memberships in this organization.</small>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={() => {
            E(null);
            R((x) => x + 1);
          }}
          disabled={loading || busy}
          aria-label="Refresh member list"
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {notice && (
        <p role="status" className="fm-set-success">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {!loading && state.error && (
        <p role="alert" className="vehicle-live-error">
          {state.error}
        </p>
      )}
      {data?.items.length ? (
        <div className="fm-la-scroll">
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Membership</th>
                <th>Joined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>
                    {r.id === currentId && <small>Your account</small>}
                    {!r.userActive && <small>Global account inactive</small>}
                  </td>
                  <td>
                    <span className="fm-la-chip">{human(r.role)}</span>
                  </td>
                  <td>
                    <span className="fm-set-status" data-active={r.isActive}>
                      {r.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>{date(r.joinedAt)}</td>
                  <td>
                    {canManage && data.canManageMembers && r.role !== 'OWNER' && r.id !== currentId ? (
                      <button
                        className="icon-button"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          H('');
                          N('');
                          E({ ...r });
                        }}
                      >
                        Edit access
                      </button>
                    ) : (
                      <small>{r.role === 'OWNER' ? 'Protected owner' : 'Read only'}</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loading ? (
        <p>Loading members…</p>
      ) : data ? (
        <p>No members found.</p>
      ) : null}
      {data && (
        <Pager
          page={page}
          setPage={(p) => {
            E(null);
            P(p);
          }}
          hasNext={data.hasNext}
          disabled={loading || busy}
        />
      )}
      {edit && (
        <form className="fm-set-member-form" onSubmit={save}>
          <div className="fm-la-panel-head">
            <h3>Edit access · {edit.name}</h3>
            <button
              type="button"
              className="icon-button"
              disabled={busy}
              aria-label="Cancel member edit"
              onClick={() => E(null)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="fm-set-fields">
            <label>
              Role
              <select
                value={edit.role}
                disabled={busy}
                onChange={(e) => E((v) => ({ ...v, role: e.target.value }))}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {human(r)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Membership status
              <select
                value={edit.isActive ? 'ACTIVE' : 'INACTIVE'}
                disabled={busy}
                onChange={(e) => E((v) => ({ ...v, isActive: e.target.value === 'ACTIVE' }))}
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </label>
          </div>
          <button type="submit" className="vehicle-primary" disabled={busy}>
            <Save size={17} /> {busy ? 'Saving…' : 'Save access'}
          </button>
          <p className="vehicle-live-note">
            Disabling this membership blocks organization requests while inactive. Re-enabling it may
            allow a still-valid session to resume. The global user account is not changed.
          </p>
        </form>
      )}
      <p className="vehicle-live-note">
        Owners can edit existing non-owner memberships only. Administrators can view the roster.
        Invitations and owner transfer are not available in this release.
      </p>
    </GlassCard>
  );
}
function SettingsScreen() {
  const [state, S] = useState(null),
    [profile, F] = useState(''),
    [org, O] = useState({ name: '', timezone: 'Asia/Kolkata', currency: 'INR' }),
    [revision, R] = useState(0),
    [loading, L] = useState(true),
    [busy, B] = useState(''),
    [notice, N] = useState(''),
    [error, E] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    let alive = true;
    api
      .get()
      .then((r) => {
        if (alive) {
          authSession.updateNames(r.memberId, r);
          S(r);
          F(r.user.name);
          O(preferences(r));
        }
      })
      .catch((e) => {
        if (alive) {
          S(null);
          E(e.message || 'Unable to load settings.');
        }
      })
      .finally(() => {
        if (alive) L(false);
      });
    return () => {
      alive = false;
    };
  }, [revision]);
  async function save(e, type) {
    e.preventDefault();
    if (lock.current || !state) return;
    lock.current = true;
    B(type);
    N('');
    E('');
    try {
      if (type === 'profile') {
        const user = await api.profile({ name: profile });
        authSession.updateNames(state.memberId, { user });
        S((r) => ({ ...r, user }));
        F(user.name);
        N('Profile saved.');
      } else {
        const r = await api.organization(org);
        authSession.updateNames(state.memberId, r);
        S((s) => ({ ...s, ...r }));
        O(preferences(r));
        N('Organization settings saved.');
      }
    } catch (e) {
      E(e.message || 'Unable to save settings.');
    } finally {
      lock.current = false;
      B('');
    }
  }
  const canOrg = state?.canManageOrganization,
    canMember = state?.canManageMembers,
    profileChanged = state && profile.trim() !== state.user.name,
    orgChanged = state && JSON.stringify(org) !== JSON.stringify(preferences(state)),
    p = preview(org.timezone, org.currency);
  return (
    <section className="vehicle-page fm-la-page fm-setting-page">
      <div className="welcome">
        <div>
          <h1>Settings</h1>
          <p>Manage your account, organization and recorded defaults.</p>
        </div>
        <div className="fm-la-actions">
          <span className="fm-la-chip">
            <Database size={14} /> PostgreSQL
          </span>
          <button
            className="vehicle-primary"
            type="button"
            disabled={loading || !!busy}
            onClick={() => {
              if ((profileChanged || orgChanged) && !window.confirm('Discard unsaved settings changes?'))
                return;
              N('');
              L(true);
              E('');
              R((x) => x + 1);
            }}
          >
            <RefreshCw size={17} /> Refresh
          </button>
        </div>
      </div>
      {notice && (
        <p role="status" className="fm-set-success">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="vehicle-live-error">
          {error}
        </p>
      )}
      {loading && <p>Loading settings…</p>}
      {state && !loading && (
        <>
          <div className="fm-set-grid">
            <GlassCard>
              <div className="fm-la-panel-head">
                <div>
                  <h3>
                    <User size={19} /> My profile
                  </h3>
                  <small>Your signed-in account</small>
                </div>
                <span className="fm-la-chip">{human(state.role)}</span>
              </div>
              <form className="fm-set-form" onSubmit={(e) => save(e, 'profile')}>
                <label>
                  Full name
                  <input
                    value={profile}
                    onChange={(e) => F(e.target.value)}
                    required
                    minLength={2}
                    maxLength={150}
                    disabled={!!busy}
                  />
                </label>
                <label>
                  Email address
                  <input value={state.user.email} readOnly type="email" />
                </label>
                <div className="fm-set-actions">
                  <button type="submit" className="vehicle-primary" disabled={!!busy || !profileChanged}>
                    <Save size={17} /> {busy === 'profile' ? 'Saving…' : 'Save profile'}
                  </button>
                </div>
              </form>
              <p className="vehicle-live-note">
                Your name belongs to your user account and is shared across your memberships. Email and
                password changes are not available here.
              </p>
            </GlassCard>
            <GlassCard>
              <div className="fm-la-panel-head">
                <div>
                  <h3>
                    <ShieldCheck size={19} /> Access & session
                  </h3>
                  <small>Current authenticated membership</small>
                </div>
              </div>
              <dl className="fm-set-dl">
                <div>
                  <dt>Organization</dt>
                  <dd>{state.organization.name}</dd>
                </div>
                <div>
                  <dt>Organization slug</dt>
                  <dd className="fm-set-slug">{state.organization.slug}</dd>
                </div>
                <div>
                  <dt>Your role</dt>
                  <dd>{human(state.role)}</dd>
                </div>
                <div>
                  <dt>Organization administration</dt>
                  <dd>{canOrg ? 'Allowed' : 'Read only'}</dd>
                </div>
              </dl>
              <p className="vehicle-live-note">
                Use the organization slug if the sign-in form asks which organization to access.
              </p>
              {['OWNER', 'ADMIN', 'MANAGER'].includes(state.role) && (
                <Link className="fm-la-link" to="/audit-logs">
                  View audit logs →
                </Link>
              )}
            </GlassCard>
          </div>
          <GlassCard>
            <div className="fm-la-panel-head">
              <div>
                <h3>
                  <Building2 size={19} /> Organization settings
                </h3>
                <small>
                  {canOrg ? 'Owner and administrator permissions' : 'Read only for your role'}
                </small>
              </div>
              <span className="fm-la-chip">Created {date(state.organization.createdAt)}</span>
            </div>
            <form className="fm-set-form" onSubmit={(e) => save(e, 'organization')}>
              <div className="fm-set-fields fm-set-org">
                <label>
                  Organization name
                  <input
                    required
                    minLength={2}
                    maxLength={150}
                    value={org.name}
                    disabled={!canOrg || !!busy}
                    onChange={(e) => O((v) => ({ ...v, name: e.target.value }))}
                  />
                </label>
                <label>
                  Preferred time zone
                  <select
                    value={org.timezone}
                    disabled={!canOrg || !!busy}
                    onChange={(e) => O((v) => ({ ...v, timezone: e.target.value }))}
                  >
                    {[...new Set([org.timezone, ...zones])].map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Preferred currency
                  <select
                    value={org.currency}
                    disabled={!canOrg || !!busy}
                    onChange={(e) => O((v) => ({ ...v, currency: e.target.value }))}
                  >
                    {[...new Set([org.currency, ...currencies])].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fm-set-preview">
                <div>
                  <small>
                    <Clock size={13} /> Time format preview
                  </small>
                  <strong>{p.time}</strong>
                </div>
                <div>
                  <small>Currency format preview · 1,000</small>
                  <strong>{p.money}</strong>
                </div>
              </div>
              <p className="vehicle-live-note">
                These are recorded organization preferences. Existing fleet screens still use their own
                date displays, UTC reporting periods and recorded currencies. Saving preferences does not
                convert amounts or change existing records.
              </p>
              {canOrg && (
                <div className="fm-set-actions">
                  <button type="submit" className="vehicle-primary" disabled={!!busy || !orgChanged}>
                    <Save size={17} />{' '}
                    {busy === 'organization' ? 'Saving…' : 'Save organization settings'}
                  </button>
                </div>
              )}
            </form>
            <small>Settings last updated: {date(state.settings.updatedAt)}</small>
          </GlassCard>
          {canOrg && <Team currentId={state.memberId} canManage={canMember} />}
        </>
      )}
    </section>
  );
}
export default function LiveSettings() {
  return <SessionGate component={SettingsScreen} />;
}
