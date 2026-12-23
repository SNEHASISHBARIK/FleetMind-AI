import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { apiRequest } from '../../services/authApi.js';
import { useCaptcha } from '../../hooks/useCaptcha.js';
import CaptchaField from './CaptchaField.jsx';
import AuthPage from './AuthPage';

function ResetForm() {
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const captcha = useCaptcha('reset');

  async function submit(event) {
    event.preventDefault();
    if (busy || !captcha.id) return;
    const data = new FormData(event.currentTarget);
    const password = data.get('password');
    const confirm = data.get('confirm');
    if (password !== password.trim()) {
      setError('Choose a password without leading or trailing spaces.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        timeoutMs: 105000,
        body: {
          email: data.get('email').trim(),
          captchaId: captcha.id,
          answer: data.get('answer').trim(),
          password,
          confirm,
        },
      });
      setDone(true);
    } catch (err) {
      setError(err.message || 'Unable to reset your password. Try again.');
      captcha.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="fm-recovery-success" role="status">
        <CheckCircle2 size={40} aria-hidden="true" />
        <h1>Password updated</h1>
        <p>We signed you out of all sessions. Sign in with your new password.</p>
      </div>
    );

  return (
    <>
      <h1>Forgot password?</h1>
      <p>
        Solve the CAPTCHA, then approve the reset on this Mac with Touch ID or your Mac login password.
      </p>
      <form onSubmit={submit}>
        <label>
          Email address
          <input
            type="email"
            name="email"
            autoComplete="username"
            required
            maxLength={254}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            disabled={busy}
          />
        </label>
        <div className="fm-recovery-password">
          <label htmlFor="new-password">New password</label>
          <div className="fm-auth-password">
            <input
              id="new-password"
              name="password"
              type={show ? 'text' : 'password'}
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
              required
              disabled={busy}
              aria-describedby="reset-password-hint"
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Hide passwords' : 'Show passwords'}
            >
              {show ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          <small id="reset-password-hint">Use 12–128 characters without spaces at either end.</small>
        </div>
        <label>
          Confirm new password
          <input
            name="confirm"
            type={show ? 'text' : 'password'}
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
            required
            disabled={busy}
          />
        </label>
        <CaptchaField captcha={captcha} busy={busy} onRefresh={() => setError('')} />
        {error && (
          <p className="fm-auth-error" role="alert">
            {error}
          </p>
        )}
        <button className="fm-auth-primary" type="submit" disabled={busy || !captcha.id}>
          {busy ? 'Waiting for Mac approval…' : 'Reset password'}
        </button>
        <p role="status">
          {busy
            ? 'Check the macOS prompt and approve only your own request.'
            : 'Resetting your password signs you out on all devices.'}
        </p>
      </form>
    </>
  );
}

export default function ForgotPassword() {
  return (
    <AuthPage mode="forgot">
      {import.meta.env.DEV ? (
        <ResetForm />
      ) : (
        <>
          <h1>Forgot password?</h1>
          <p>Contact your FleetMind administrator to reset your password.</p>
        </>
      )}
    </AuthPage>
  );
}
