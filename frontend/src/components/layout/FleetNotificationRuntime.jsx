import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { NotificationContext as Context } from '../../hooks/useNotificationRuntime.js';
import { Link, useLocation } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { authSession } from '../../services/authSession.js';
import * as api from '../../services/notificationInboxApi.js';
import '../../styles/notification-inbox-live.css';

const roles = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
const keyOf = (state) =>
  state.status === 'authenticated' && roles.includes(state.session?.role)
    ? state.session.organization.id + ':' + state.session.memberId + ':' + state.session.role
    : '';
export default function FleetNotificationRuntime({ children }) {
  const auth = useSyncExternalStore(
    authSession.subscribe,
    authSession.getSnapshot,
    authSession.getSnapshot,
  );
  const scope = keyOf(auth),
    location = useLocation();
  const [state, S] = useState({
    scope: '',
    result: null,
    error: '',
    scanning: false,
    revision: 0,
    toast: 0,
  });
  const pending = useRef(null);
  const scan = useCallback(async () => {
    if (!scope || keyOf(authSession.getSnapshot()) !== scope || pending.current?.scope === scope)
      return null;
    const request = { scope };
    pending.current = request;
    const current = () => pending.current === request && keyOf(authSession.getSnapshot()) === scope;
    S((old) => ({
      ...(old.scope === scope ? old : { result: null, revision: 0, toast: 0 }),
      scope,
      scanning: true,
      error: '',
    }));
    try {
      const result = await api.scan();
      if (current())
        S((old) => ({
          ...old,
          scope,
          result,
          unread: result.unread,
          error: '',
          scanning: false,
          revision: old.revision + 1,
          toast: result.created || old.toast || 0,
        }));
      return current() ? result : null;
    } catch (e) {
      if (current())
        S((old) => ({
          ...old,
          scope,
          scanning: false,
          error: e.message || 'Unable to check fleet alerts.',
        }));
      return null;
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, [scope]);
  useEffect(() => {
    if (!scope) return;
    let last = 0;
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 45000) return;
      last = Date.now();
      void scan();
    };
    check();
    const timer = setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      if (pending.current?.scope === scope) pending.current = null;
    };
  }, [scope, scan]);
  const value =
    state.scope === scope && scope
      ? state
      : { scope, result: null, error: '', scanning: false, revision: 0, toast: 0 };
  const dismiss = useCallback(
    () => S((old) => (old.scope === scope ? { ...old, toast: 0 } : old)),
    [scope],
  );
  useEffect(() => {
    if (location.pathname === '/notifications' && value.toast) dismiss();
  }, [location.pathname, value.toast, dismiss]);
  useEffect(() => {
    if (!value.toast) return;
    const timer = setTimeout(dismiss, 14000);
    return () => clearTimeout(timer);
  }, [value.toast, dismiss]);
  const updateUnread = useCallback(
    (unread, refresh = false) => {
      if (keyOf(authSession.getSnapshot()) !== scope) return;
      S((old) =>
        old.scope === scope && (refresh || old.unread !== unread)
          ? { ...old, unread, revision: old.revision + Number(refresh) }
          : old,
      );
    },
    [scope],
  );
  return (
    <Context.Provider value={{ ...value, scan, updateUnread }}>
      {children}
      {scope && value.toast > 0 && location.pathname !== '/notifications' && (
        <aside className="fm-notice-toast" role="status">
          <Bell size={20} />
          <div>
            <strong>
              {value.toast} new fleet alert{value.toast === 1 ? '' : 's'}
            </strong>
            <Link to="/notifications" onClick={dismiss}>
              Open notifications →
            </Link>
          </div>
          <button type="button" aria-label="Dismiss alert notice" onClick={dismiss}>
            <X size={18} />
          </button>
        </aside>
      )}
    </Context.Provider>
  );
}
