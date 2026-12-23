import { useEffect, useState } from 'react';
export function useRecords(loader, poll = false) {
  const [page, setPage] = useState(1),
    [revision, Q] = useState(0),
    [result, R] = useState({ items: [], hasNext: false }),
    [loading, L] = useState(true),
    [error, E] = useState('');
  useEffect(() => {
    let alive = true,
      timer;
    async function load(first = false) {
      if (first) L(true);
      try {
        const data = await loader(page);
        if (alive) {
          R(data);
          E('');
        }
      } catch (e) {
        if (alive) E(e.message || 'Unable to load records.');
      } finally {
        if (alive) {
          L(false);
          if (poll) timer = setTimeout(() => load(), 3000);
        }
      }
    }
    load(true);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [loader, page, revision, poll]);
  return { page, setPage, refresh: () => Q((x) => x + 1), result, loading, error };
}
