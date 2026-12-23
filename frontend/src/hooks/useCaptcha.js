import { useEffect, useState } from 'react';
import { apiRequest } from '../services/authApi.js';

export function useCaptcha(purpose) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!purpose) return;
    let active = true;
    apiRequest('/auth/' + purpose + '-captcha', { method: 'POST', body: {} })
      .then(({ id, question }) => {
        if (active) setResult({ purpose, revision, id, question });
      })
      .catch((err) => {
        if (active) setResult({ purpose, revision, error: err.message || 'Unable to load CAPTCHA.' });
      });
    return () => {
      active = false;
    };
  }, [purpose, revision]);

  // Invalidate the current answer immediately when the user changes forms or refreshes.
  const current = result?.purpose === purpose && result?.revision === revision ? result : null;
  return {
    id: current?.id,
    question: current?.question,
    loadError: current?.error,
    refresh: () => setRevision((value) => value + 1),
  };
}
