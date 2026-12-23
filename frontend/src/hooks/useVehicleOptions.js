import { useEffect, useState } from 'react';

const empty = { items: [], more: false };

export function useVehicleOptions(load) {
  const [q, setQuery] = useState('');
  const [response, setResponse] = useState(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      async () => {
        try {
          const result = await load(q.trim());
          if (active) setResponse({ q, result, error: '' });
        } catch (error) {
          if (active) setResponse({ q, result: empty, error: error.message || 'Cannot load vehicles.' });
        }
      },
      q ? 300 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, load]);
  const loading = response?.q !== q;
  return {
    q,
    setQuery,
    loading,
    result: loading ? empty : response.result,
    error: loading ? '' : response.error,
  };
}
