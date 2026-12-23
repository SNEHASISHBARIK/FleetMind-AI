import { RefreshCw } from 'lucide-react';

export default function CaptchaField({ captcha, busy, onRefresh }) {
  const { id, question, loadError, refresh } = captcha;
  return (
    <>
      <div className="fm-captcha">
        <label htmlFor="captcha-answer">CAPTCHA</label>
        <div className="fm-captcha-row">
          <span id="captcha-question" aria-live="polite">
            {id ? question + ' = ?' : loadError ? 'Retry' : 'Loading…'}
          </span>
          <input
            key={id || 'loading'}
            id="captcha-answer"
            name="answer"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{1,2}"
            maxLength={2}
            autoComplete="off"
            aria-describedby="captcha-question"
            required
            disabled={busy || !id}
            placeholder="Answer"
          />
          <button
            type="button"
            aria-label="Refresh CAPTCHA"
            title="Refresh CAPTCHA"
            disabled={busy || (!id && !loadError)}
            onClick={() => {
              onRefresh();
              refresh();
            }}
          >
            <RefreshCw size={18} />
          </button>
        </div>
      </div>
      {loadError && (
        <p className="fm-auth-error" role="alert">
          {loadError} Refresh the CAPTCHA to retry.
        </p>
      )}
    </>
  );
}
