import { apiRequest, ApiError } from './authApi.js';

const expiredSoon = (expiresAt) => expiresAt <= Date.now() + 30_000;

// Tokens live in this module closure only, never in localStorage,
// sessionStorage, React snapshots or JavaScript-readable cookies.
export function createAuthStore(request = apiRequest) {
  // Each new page load starts signed out. Only login or registration starts a session.
  let snapshot = Object.freeze({ status: 'anonymous', session: null, message: '' });
  let accessToken = null;
  let expiresAt = 0;
  let pending = null;
  let pendingKind = null;
  const listeners = new Set();

  function publish(status, session = null, message = '') {
    snapshot = Object.freeze({ status, session, message });
    for (const listener of listeners) listener();
  }

  function clear(status = 'anonymous', message = '') {
    accessToken = null;
    expiresAt = 0;
    publish(status, null, message);
  }

  function accept(data) {
    if (
      typeof data?.accessToken !== 'string' ||
      !data.accessToken ||
      !data?.user?.id ||
      !data?.organization?.id ||
      !data?.memberId ||
      !data?.role ||
      !Number.isFinite(data?.expiresIn) ||
      data.expiresIn <= 0
    ) {
      throw new ApiError('Invalid authentication response.', 0, 'INVALID_SESSION_RESPONSE');
    }
    const session = Object.freeze({
      user: Object.freeze({ id: data.user.id, name: data.user.name, email: data.user.email }),
      organization: Object.freeze({
        id: data.organization.id,
        name: data.organization.name,
        slug: data.organization.slug,
      }),
      role: data.role,
      memberId: data.memberId,
      expiresAt: Date.now() + data.expiresIn * 1000,
    });
    accessToken = data.accessToken;
    expiresAt = session.expiresAt;
    publish('authenticated', session);
    return session;
  }

  // Only update display names from a response for the current membership.
  function updateNames(memberId, { user, organization }) {
    const current = snapshot.session;
    if (!current || current.memberId !== memberId) return;
    const rename = (record, change) =>
      change?.id === record.id && change.name?.trim() && change.name.trim() !== record.name
        ? Object.freeze({ ...record, name: change.name.trim() })
        : record;
    const nextUser = rename(current.user, user);
    const nextOrg = rename(current.organization, organization);
    if (nextUser !== current.user || nextOrg !== current.organization) {
      publish('authenticated', Object.freeze({ ...current, user: nextUser, organization: nextOrg }));
    }
  }

  function run(kind, action) {
    if (pending) {
      if (kind === 'refresh' && pendingKind === 'refresh') return pending;
      return Promise.reject(
        new ApiError('Another authentication request is in progress. Please wait.', 0, 'BUSY'),
      );
    }
    const operation = Promise.resolve().then(action);
    pending = operation;
    pendingKind = kind;
    const done = () => {
      if (pending === operation) {
        pending = null;
        pendingKind = null;
      }
    };
    operation.then(done, done);
    return operation;
  }

  function refresh() {
    const current = snapshot.session;
    if (!accessToken || !current) return Promise.resolve(null);
    return run('refresh', async () => {
      try {
        const renewed = await request('/auth/refresh', { method: 'POST', body: {}, token: accessToken });
        if (
          renewed?.memberId !== current.memberId ||
          renewed?.user?.id !== current.user.id ||
          renewed?.organization?.id !== current.organization.id
        ) {
          clear();
          return null;
        }
        return accept(renewed);
      } catch (error) {
        clear(
          'anonymous',
          error?.status === 401
            ? 'Session expired. Sign in again.'
            : 'Unable to renew your session. Sign in again.',
        );
        return null;
      }
    });
  }

  function keepAlive() {
    if (pending && pendingKind !== 'refresh') return Promise.resolve(null);
    if (snapshot.status !== 'authenticated' || !expiredSoon(expiresAt))
      return Promise.resolve(snapshot.session);
    return refresh();
  }

  function signIn(path, credentials) {
    return run(path, async () => {
      const data = await request(path, { method: 'POST', body: credentials });
      return accept(data);
    });
  }

  const login = (credentials) => signIn('/auth/login', credentials);
  const register = (credentials) => signIn('/auth/register', credentials);

  async function logout() {
    // Wait for any refresh already underway so logout revokes the latest cookie.
    if (pending && pendingKind === 'refresh') await pending;
    return run('logout', async () => {
      // A failed logout deliberately leaves the session intact so the UI can
      // show an honest error. Do not claim the server revoked a failed request.
      await request('/auth/logout', { method: 'POST', body: {} });
      clear();
    });
  }

  // Reusable for later fleet APIs. Automatically retry GET/HEAD only.
  // Never automatically replay a write after an unexpected 401.
  async function authorizedRequest(path, options = {}) {
    const refreshed = await keepAlive();
    if (!refreshed || !accessToken) {
      throw new ApiError('Sign in to continue.', 401, 'UNAUTHENTICATED');
    }
    const usedToken = accessToken;
    const memberId = snapshot.session.memberId;
    const method = (options.method || 'GET').toUpperCase();
    try {
      return await request(path, { ...options, token: usedToken });
    } catch (error) {
      if (error?.status !== 401) throw error;
      if (
        snapshot.status !== 'authenticated' ||
        snapshot.session?.memberId !== memberId ||
        (pending && pendingKind !== 'refresh')
      )
        throw error;
      const session = accessToken && accessToken !== usedToken ? snapshot.session : await refresh();
      if (!session || session.memberId !== memberId || !accessToken || !['GET', 'HEAD'].includes(method))
        throw error;
      return request(path, { ...options, token: accessToken });
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    keepAlive,
    login,
    register,
    logout,
    authorizedRequest,
    updateNames,
  };
}

export const authSession = createAuthStore();
