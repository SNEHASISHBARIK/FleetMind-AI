import { useEffect, useState, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import PageErrorBoundary from './PageErrorBoundary.jsx';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
export default function MainLayout() {
  const location = useLocation();
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('fleetmind-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function sync(event) {
      if (event.key === 'fleetmind-theme') setDark(event.newValue === 'dark');
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('fleetmind-theme', dark ? 'dark' : 'light');
    } catch {
      /* The theme still applies when storage is disabled. */
    }
  }, [dark]);
  return (
    <div className="app-shell">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      {open && <button className="scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <main className="workspace">
        <Navbar dark={dark} toggleTheme={() => setDark((v) => !v)} onMenu={() => setOpen(true)} />
        <Suspense fallback={<p role="status">Loading page…</p>}>
          <PageErrorBoundary key={location.pathname}>
            <Outlet />
          </PageErrorBoundary>
        </Suspense>
      </main>
    </div>
  );
}
