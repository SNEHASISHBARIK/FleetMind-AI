import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in test against the LOCAL running development backend.
// Creates one isolated test user/organization, retained in PostgreSQL for inspection.
// Random password is never printed. Never run against production.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const base = testOrigin + '/api/v1/auth';
const enabled = process.env.FLEETMIND_AUTH_TEST === '1';
function getCookie(response) {
  const header = response.headers.get('set-cookie');
  assert.ok(header?.startsWith('fleetmind_refresh='));
  assert.match(header, /httponly/i);
  assert.doesNotMatch(header, /max-age=|expires=/i);
  assert.match(header, /samesite=strict/i);
  return header.split(';')[0];
}

async function request(path, { body, token, cookie, origin } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  });
  return { response, status: response.status, json: await response.json() };
}
function expectStatus(result, status) {
  assert.equal(
    result.status,
    status,
    'Unexpected HTTP status; API code: ' + (result.json?.code || '-'),
  );
}

test(
  'local auth flow: register, permissions, login, rotate, revoke, logout',
  { skip: !enabled },
  async () => {
    const suffix = randomBytes(8).toString('hex');
    const email = 'auth-test-' + suffix + '@example.test';
    const password = randomBytes(32).toString('base64url');
    const account = { name: 'Auth Test', email, password, organizationName: 'Auth Test ' + suffix };

    expectStatus(await request('/me'), 401);
    expectStatus(
      await request('/register', { body: account, origin: 'https://untrusted.example' }),
      403,
    );
    for (const path of ['/register', '/login']) {
      const missing = await request(path, { body: account });
      expectStatus(missing, 400);
      assert.equal(missing.json.code, 'INVALID_CAPTCHA');
      assert.equal(missing.response.headers.get('set-cookie'), null);
      const challenge = await authCaptcha(path.slice(1));
      const wrong = await request(path, { body: { ...account, ...challenge, answer: '0' } });
      expectStatus(wrong, 400);
      assert.equal(wrong.json.code, 'INVALID_CAPTCHA');
      const replay = await request(path, { body: { ...account, ...challenge } });
      expectStatus(replay, 400);
      assert.equal(replay.json.code, 'INVALID_CAPTCHA');
    }
    const mismatch = await request('/register', {
      body: { ...account, ...(await authCaptcha('login')) },
    });
    expectStatus(mismatch, 400);
    assert.equal(mismatch.json.code, 'INVALID_CAPTCHA');
    const registration = await request('/register', {
      body: { ...account, role: 'ADMIN', ...(await authCaptcha('register')) },
    });
    expectStatus(registration, 201);
    assert.equal(registration.json.data.role, 'OWNER');
    assert.equal(registration.json.data.user.email, email);
    assert.equal(registration.json.data.user.passwordHash, undefined);
    assert.equal(registration.json.data.refreshToken, undefined);
    const firstCookie = getCookie(registration.response);
    const firstAccess = registration.json.data.accessToken;
    const me = await request('/me', { token: firstAccess });
    expectStatus(me, 200);
    assert.equal(me.json.data.organization.id, registration.json.data.organization.id);
    expectStatus(await request('/organization/settings', { token: firstAccess }), 200);
    expectStatus(
      await request('/register', { body: { ...account, ...(await authCaptcha('register')) } }),
      409,
    );
    expectStatus(
      await request('/login', {
        body: { ...(await authCaptcha('login')), email, password: 'invalid-password' },
      }),
      401,
    );
    expectStatus(await request('/me', { token: firstAccess + 'x' }), 401);

    // Opening a new tab with a cookie alone must not sign the user in.
    expectStatus(await request('/refresh', { body: {}, cookie: firstCookie }), 401);
    expectStatus(await request('/refresh', { body: {}, token: firstAccess }), 401);
    const other = await request('/login', {
      body: { ...(await authCaptcha('login')), email, password },
    });
    expectStatus(other, 200);
    const otherCookie = getCookie(other.response);
    expectStatus(
      await request('/refresh', {
        body: {},
        token: other.json.data.accessToken,
        cookie: firstCookie,
      }),
      401,
    );
    expectStatus(await request('/logout', { body: {}, cookie: otherCookie }), 200);
    const rotated = await request('/refresh', {
      body: {},
      cookie: firstCookie,
      token: firstAccess,
    });
    expectStatus(rotated, 200);
    const secondCookie = getCookie(rotated.response);
    const secondAccess = rotated.json.data.accessToken;
    assert.notEqual(firstCookie, secondCookie);
    expectStatus(
      await request('/refresh', { body: {}, cookie: firstCookie, token: firstAccess }),
      401,
    );
    expectStatus(await request('/me', { token: firstAccess }), 401);
    expectStatus(await request('/me', { token: secondAccess }), 200);
    expectStatus(await request('/logout', { body: {}, cookie: secondCookie }), 200);
    expectStatus(await request('/me', { token: secondAccess }), 401);
    expectStatus(
      await request('/refresh', { body: {}, cookie: secondCookie, token: secondAccess }),
      401,
    );

    const signedIn = await request('/login', {
      body: { ...(await authCaptcha('login')), email, password },
    });
    expectStatus(signedIn, 200);
    const lastCookie = getCookie(signedIn.response);
    expectStatus(await request('/me', { token: signedIn.json.data.accessToken }), 200);
    expectStatus(await request('/logout', { body: {}, cookie: lastCookie }), 200);
    console.log('Retained local test account:', email);
    console.log('Retained local test organization:', registration.json.data.organization.slug);
  },
);
