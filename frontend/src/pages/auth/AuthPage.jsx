import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Truck, Eye, EyeOff, ShieldCheck, Route, LogOut } from 'lucide-react';
import { authSession } from '../../services/authSession.js';
import { useFleetMindAuth } from '../../hooks/useFleetMindAuth.js';
import { useCaptcha } from '../../hooks/useCaptcha.js';
import CaptchaField from './CaptchaField.jsx';
import '../../styles/auth.css';
import '../../styles/auth-live.css';

function destination(from) {
  if (
    typeof from !== 'string' ||
    !from.startsWith('/') ||
    from.startsWith('//') ||
    from.includes('\\') ||
    /^\/(login|register|forgot-password)([/?#]|$)/i.test(from)
  )
    return '/';
  return from;
}

export function AuthGuard() {
  const state = useFleetMindAuth();
  const location = useLocation();
  const expiry = state.session?.expiresAt;

  useEffect(() => {
    if (state.status !== 'authenticated' || !expiry) return;
    const check = () => {
      void authSession.keepAlive();
    };
    const delay = Math.max(1000, expiry - Date.now() - 30_000);
    const timer = window.setTimeout(check, delay);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [state.status, expiry]);

  if (state.status !== 'authenticated' || !state.session) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search + location.hash }}
      />
    );
  }
  return <Outlet />;
}

export function Logout() {
  const state = useFleetMindAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await authSession.logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err?.message || 'Unable to sign out. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (state.status !== 'authenticated') return null;
  const { user, organization, role } = state.session;
  return (
    <div className="fm-auth-header-session">
      <button
        type="button"
        className="icon-button"
        title={`Sign out: ${user.name} · ${organization.name} · ${role}`}
        aria-label={busy ? 'Signing out' : 'Sign out'}
        disabled={busy}
        onClick={signOut}
      >
        <LogOut size={18} />
      </button>
      {error && (
        <span className="fm-auth-logout-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export default function AuthPage({ mode = 'login', children }) {
  const state = useFleetMindAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsOrganization, setNeedsOrganization] = useState(false);
  const register = mode === 'register';
  const forgot = mode === 'forgot';
  const next = destination(location.state?.from);
  const captcha = useCaptcha(forgot || state.status === 'authenticated' ? null : mode);

  async function submit(event) {
    event.preventDefault();
    if (busy || forgot || !captcha.id) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') || '');
    if (register && password !== password.trim()) {
      setMessage('Choose a password without leading or trailing spaces.');
      return;
    }
    if (register && password !== data.get('confirm')) {
      setMessage('Passwords do not match.');
      return;
    }

    const credentials = {
      email: String(data.get('email') || '').trim(),
      password,
      captchaId: captcha.id,
      answer: data.get('answer').trim(),
    };
    setBusy(true);
    setMessage('');
    try {
      if (register) {
        await authSession.register({
          ...credentials,
          name: String(data.get('name') || '').trim(),
          organizationName: String(data.get('company') || '').trim(),
        });
      } else {
        const slug = String(data.get('organizationSlug') || '').trim();
        await authSession.login({
          ...credentials,
          ...(slug ? { organizationSlug: slug } : {}),
        });
      }
      navigate(next, { replace: true });
    } catch (err) {
      captcha.refresh();
      if (err?.code === 'ORGANIZATION_REQUIRED') setNeedsOrganization(true);
      if (err?.code === 'INVALID_CREDENTIALS') {
        setMessage(
          password !== password.trim()
            ? 'The password includes spaces at the beginning or end. Check the exact password you registered with.'
            : 'Invalid email or password. Check Caps Lock and saved passwords, or use Forgot password.',
        );
      } else setMessage(err?.message || 'Unable to sign in. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (state.status === 'authenticated') return <Navigate to={next} replace />;

  return (
    <main className={forgot ? 'fm-auth fm-recovery' : 'fm-auth'}>
      <section className="fm-auth-hero">
        <div className="brand">
          <span className="brand-icon">
            <Truck />
          </span>
          <div>
            <strong>FleetMind AI</strong>
            <small>Intelligent Logistics Platform</small>
          </div>
        </div>
        <div>
          <h1>
            Smarter fleets.
            <br />
            Better journeys.
          </h1>
          <p>Manage your vehicles, shipments and intelligent workflows in one connected workspace.</p>
          <div className="fm-auth-feature">
            <Route /> Intelligent route planning
          </div>
          <div className="fm-auth-feature">
            <ShieldCheck /> Human-controlled AI workflows
          </div>
        </div>
        <small>FleetMind AI</small>
      </section>

      <section className="glass fm-auth-card">
        {forgot ? (
          children
        ) : (
          <>
            <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
            <p>{register ? 'Start your FleetMind journey.' : 'Sign in to your fleet workspace.'}</p>
            <form key={mode} onSubmit={submit}>
              {register && (
                <>
                  <label>
                    Full name
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={150}
                      autoComplete="name"
                      disabled={busy}
                    />
                  </label>
                  <label>
                    Company
                    <input
                      name="company"
                      required
                      minLength={2}
                      maxLength={150}
                      autoComplete="organization"
                      disabled={busy}
                    />
                  </label>
                </>
              )}
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@example.com"
                  disabled={busy}
                />
              </label>
              {needsOrganization && !register && (
                <label>
                  Organization slug
                  <input
                    name="organizationSlug"
                    required
                    maxLength={100}
                    autoComplete="off"
                    disabled={busy}
                  />
                </label>
              )}
              <label>
                Password
                <div className="fm-auth-password">
                  <input
                    name="password"
                    type={show ? 'text' : 'password'}
                    required
                    minLength={register ? 12 : 1}
                    maxLength={128}
                    autoComplete={register ? 'new-password' : 'current-password'}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    aria-label={show ? 'Hide password' : 'Show password'}
                    onClick={() => setShow((v) => !v)}
                  >
                    {show ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
              </label>
              {register && (
                <label>
                  Confirm password
                  <input
                    name="confirm"
                    type={show ? 'text' : 'password'}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    disabled={busy}
                  />
                  <small>Use at least 12 characters.</small>
                </label>
              )}
              {!register && (
                <Link to="/forgot-password" state={location.state}>
                  Forgot password?
                </Link>
              )}
              <CaptchaField captcha={captcha} busy={busy} onRefresh={() => setMessage('')} />
              {(message || state.message) && (
                <p className="fm-auth-error" role="alert">
                  {message || state.message}
                </p>
              )}
              <button className="fm-auth-primary" type="submit" disabled={busy || !captcha.id}>
                {busy
                  ? register
                    ? 'Creating account…'
                    : 'Signing in…'
                  : register
                    ? 'Create account'
                    : 'Sign in'}
              </button>
            </form>
          </>
        )}
        <p>
          {register || forgot ? (
            <Link to="/login" state={location.state}>
              Back to login
            </Link>
          ) : (
            <>
              New to FleetMind?{' '}
              <Link to="/register" state={location.state}>
                Create account
              </Link>
            </>
          )}
        </p>
      </section>
    </main>
  );
}
