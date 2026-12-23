import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthStore } from '../src/services/authSession.js';
import { apiRequest, ApiError } from '../src/services/authApi.js';

const data = (token = 'test-access-token') => ({
  user: { id: 'user1', name: 'Test User', email: 'test@example.test' },
  organization: { id: 'org1', name: 'Test Fleet', slug: 'test-fleet' },
  role: 'OWNER',
  memberId: 'member1',
  accessToken: token,
  expiresIn: 900,
});
const unauthorized = () => new ApiError('Invalid or expired session.', 401, 'INVALID_SESSION');

test('new page loads start signed out even if a refresh cookie exists', async () => {
  const calls = [];
  const request = async (path) => {
    calls.push(path);
    return data();
  };
  const first = createAuthStore(request);
  await first.login({});
  assert.equal(first.getSnapshot().status, 'authenticated');
  const reopened = createAuthStore(request);
  assert.equal(reopened.getSnapshot().status, 'anonymous');
  assert.equal(await reopened.keepAlive(), null);
  await assert.rejects(reopened.authorizedRequest('/vehicles'), { status: 401 });
  assert.deepEqual(calls, ['/auth/login']);
});

test('simultaneous renewals share the signed-in session and a single request', async () => {
  let calls = 0;
  const store = createAuthStore(async (path, options) => {
    if (path === '/auth/login') return { ...data('first'), expiresIn: 10 };
    assert.equal(path, '/auth/refresh');
    assert.equal(options.token, 'first');
    calls++;
    return data('renewed');
  });
  await store.login({});
  await Promise.all([store.keepAlive(), store.keepAlive()]);
  assert.equal(calls, 1);
  assert.equal(store.getSnapshot().status, 'authenticated');
  assert.equal(store.getSnapshot().session.accessToken, undefined);
});

test('renewal cannot switch to another membership or retain a rejected session', async () => {
  for (const renew of [
    () => ({ ...data(), memberId: 'other' }),
    () => {
      throw unauthorized();
    },
  ]) {
    const store = createAuthStore(async (path) =>
      path === '/auth/login' ? { ...data(), expiresIn: 10 } : renew(),
    );
    await store.login({});
    await store.keepAlive();
    assert.equal(store.getSnapshot().status, 'anonymous');
    assert.equal(store.getSnapshot().session, null);
  }
});

test('login and registration send the real backend fields', async () => {
  const calls = [];
  const store = createAuthStore(async (path, options) => {
    calls.push({ path, options });
    return data();
  });
  await store.register({
    name: 'Test User',
    organizationName: 'Test Fleet',
    captchaId: 'registration-challenge',
    answer: '11',
    email: 'test@example.test',
    password: 'not-a-real-password',
  });
  assert.equal(calls[0].path, '/auth/register');
  assert.equal(calls[0].options.body.organizationName, 'Test Fleet');
  assert.equal(calls[0].options.body.captchaId, 'registration-challenge');
  assert.equal(calls[0].options.body.answer, '11');
  await store.login({
    email: 'test@example.test',
    password: 'not-a-real-password',
    captchaId: 'login-challenge',
    answer: '9',
  });
  assert.equal(calls[1].path, '/auth/login');
  assert.equal(calls[1].options.body.captchaId, 'login-challenge');
  assert.equal(calls[1].options.body.answer, '9');
  assert.equal(store.getSnapshot().session.role, 'OWNER');
});

test('a failed or offline login never opens a protected page', async () => {
  for (const error of [unauthorized(), new ApiError('Network unavailable.')]) {
    const store = createAuthStore(async () => {
      throw error;
    });
    await assert.rejects(store.login({}), { status: error.status });
    assert.equal(store.getSnapshot().status, 'anonymous');
    await assert.rejects(store.authorizedRequest('/vehicles'), { status: 401 });
  }
});

test('logout clears the memory session only after success', async () => {
  let failLogout = true;
  const store = createAuthStore(async (path) => {
    if (path === '/auth/logout') {
      if (failLogout) throw new ApiError('Network unavailable.');
      return undefined;
    }
    return data();
  });
  await store.login({});
  await assert.rejects(store.logout(), { status: 0 });
  assert.equal(store.getSnapshot().status, 'authenticated');
  failLogout = false;
  await store.logout();
  assert.equal(store.getSnapshot().status, 'anonymous');
  assert.equal(store.getSnapshot().session, null);
});

test('protected GET refreshes once and retries with a new access token', async () => {
  let refreshes = 0;
  const sent = [];
  const store = createAuthStore(async (path, options) => {
    if (path === '/auth/login') return data('token-1');
    if (path === '/auth/refresh') {
      refreshes++;
      assert.equal(options.token, 'token-1');
      return data('token-2');
    }
    sent.push(options.token);
    if (options.token === 'token-1') throw unauthorized();
    return { ok: true };
  });
  await store.login({});
  assert.deepEqual(await store.authorizedRequest('/auth/me'), { ok: true });
  assert.deepEqual(sent, ['token-1', 'token-2']);
  assert.equal(refreshes, 1);
});

test('POST is not replayed automatically after an unauthorized response', async () => {
  let writes = 0;
  const store = createAuthStore(async (path) => {
    if (path === '/auth/refresh' || path === '/auth/login') return data();
    writes++;
    throw unauthorized();
  });
  await store.login({});
  await assert.rejects(store.authorizedRequest('/vehicles', { method: 'POST', body: {} }), {
    status: 401,
  });
  assert.equal(writes, 1);
});

test('fetch sends JSON and credentials, rejects non-API paths, and handles errors', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'http://localhost:5000/api/v1/auth/login');
      assert.equal(options.credentials, 'include');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(options.body), { email: 'test@example.test' });
      return new Response(JSON.stringify({ success: true, data: data() }), { status: 200 });
    };
    assert.equal(
      (await apiRequest('/auth/login', { method: 'POST', body: { email: 'test@example.test' } })).role,
      'OWNER',
    );
    await assert.rejects(apiRequest('//example.test'), { code: 'INVALID_PATH' });
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ success: false, code: 'VALIDATION_ERROR', message: 'Enter a valid email.' }),
        { status: 400 },
      );
    await assert.rejects(apiRequest('/auth/login', { method: 'POST', body: {} }), {
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('settings update the current names without replacing credentials or permissions', async () => {
  const store = createAuthStore(async (path, options) => {
    if (path === '/auth/refresh' || path === '/auth/login') return data();
    assert.equal(options.token, 'test-access-token');
    return 'ok';
  });
  await store.login({});
  const original = store.getSnapshot().session;
  store.updateNames('member1', {
    user: { id: 'user1', name: 'New Name', email: 'wrong' },
    organization: { id: 'org1', name: 'New Fleet' },
    role: 'DRIVER',
  });
  const current = store.getSnapshot().session;
  assert.equal(current.user.name, 'New Name');
  assert.equal(current.organization.name, 'New Fleet');
  assert.equal(current.user.email, original.user.email);
  assert.equal(current.role, original.role);
  assert.equal(current.expiresAt, original.expiresAt);
  assert.equal(await store.authorizedRequest('/vehicles'), 'ok');
});

test('late settings responses cannot rename a different account or revive a signed-out session', async () => {
  const store = createAuthStore(async () => data());
  await store.login({});
  const before = store.getSnapshot();
  store.updateNames('other-member', { user: { id: 'user1', name: 'Other' } });
  store.updateNames('member1', { user: { id: 'other-user', name: 'Other' } });
  assert.equal(store.getSnapshot(), before);
  await store.logout();
  store.updateNames('member1', { user: { id: 'user1', name: 'Other' } });
  assert.equal(store.getSnapshot().session, null);
});
