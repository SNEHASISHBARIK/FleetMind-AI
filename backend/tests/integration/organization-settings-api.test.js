import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in only. Creates and retains two isolated test organizations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/organization-settings';
async function req(p, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + p, {
    method,
    headers,
    signal: AbortSignal.timeout(20000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
function expect(r, status) {
  assert.equal(r.status, status, 'Unexpected API response: ' + (r.json.code || r.json.message));
  return r.json.data;
}
async function register(s) {
  const r = await req('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Settings API Test',
      email: 'settings-test-' + s + '@example.test',
      organizationName: 'Settings API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'persistent profile/settings, tenant isolation and owner protection',
  { skip: process.env.FLEETMIND_SETTINGS_TEST !== '1', timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase(),
      a = await register(suffix + 'A');
    accounts.push(a);
    const b = await register(suffix + 'B');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken,
      patch = (p, body) => req(path + p, { method: 'PATCH', body, token });
    expect(await req(path), 401);
    const before = expect(await req(path, { token }), 200);
    assert.equal(before.organization.id, a.organization.id);
    assert.equal(before.role, 'OWNER');
    assert.equal(
      expect(await patch('/profile', { name: 'Settings Test Updated' }), 200).name,
      'Settings Test Updated',
    );
    const prefs = { name: 'Test Updated ' + suffix, timezone: 'Asia/Kolkata', currency: 'INR' };
    expect(await patch('/organization', prefs), 200);
    const saved = expect(await req(path, { token }), 200);
    assert.equal(saved.organization.name, prefs.name);
    assert.equal(saved.organization.slug, before.organization.slug);
    assert.equal(saved.user.name, 'Settings Test Updated');
    assert.equal(saved.settings.currency, 'INR');
    const roster = expect(await req(path + '/members', { token }), 200);
    assert.ok(roster.items.some((x) => x.id === a.memberId));
    assert.ok(!roster.items.some((x) => x.id === b.memberId));
    expect(await patch('/members/' + a.memberId, { role: 'VIEWER', isActive: false }), 403);
    expect(await patch('/members/' + b.memberId, { role: 'VIEWER', isActive: false }), 404);
    expect(await patch('/organization', { ...prefs, organizationId: b.organization.id }), 400);
    assert.equal(expect(await req(path, { token: other }), 200).organization.name, b.organization.name);
    const audit = expect(
      await req('/audit-history/records?q=UPDATE_ORGANIZATION_SETTINGS', { token }),
      200,
    );
    assert.ok(audit.items.some((r) => r.resourceId === a.organization.id));
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
