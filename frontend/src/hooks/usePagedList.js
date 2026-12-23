import { useEffect, useEffectEvent, useState } from 'react';

// All filters and the refresh counter are part of the request identity.
// Never allow an older response to overwrite a newer search.
export function usePagedList({ filters, page, setPage, load, enabled = true, delay = 220, onLoaded }) {
  const key = JSON.stringify([page, ...filters]);
  const [response, setResponse] = useState(null);
  const [actionError, setActionError] = useState(null);
  const request = useEffectEvent(load);
  const settled = useEffectEvent((data) => {
    onLoaded?.();
    if (data && page > data.totalPages) setPage(data.totalPages);
  });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = setTimeout(async () => {
      let data = null,
        error = '';
      try {
        data = await request();
      } catch (e) {
        error = e?.message || 'Unable to load records.';
      }
      if (active) {
        setResponse({ key, data, error });
        setActionError(null);
        settled(data);
      }
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, enabled, delay]);
  const current = enabled && response?.key === key;
  return {
    data: current ? response.data : null,
    loading: enabled && !current,
    error: current ? (actionError ?? response.error) : '',
    setError: setActionError,
  };
}
