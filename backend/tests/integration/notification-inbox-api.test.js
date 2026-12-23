import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit opt-in. Creates and retains isolated test organizations only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const root = testOrigin + '/api/v1',
  path = '/notification-inbox';
async function req(p, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(root + p, {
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
      name: 'Alert API Test',
      email: 'alert-test-' + s + '@example.test',
      organizationName: 'Alert API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'alert generation, duplicate scans, tenant inbox isolation and read persistence',
  { skip: process.env.FLEETMIND_NOTIFICATION_TEST !== '1', timeout: 120000 },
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
      other = b.accessToken;
    const post = (p, body, who = token) => req(p, { method: 'POST', body, token: who }),
      patch = (p, body, who = token) => req(p, { method: 'PATCH', body, token: who });
    expect(await req(path + '/records'), 401);
    expect(await post(path + '/scan', { recipientId: b.memberId }), 400);
    // Completed fixture creation is limited to the newly registered tenant.
    const v = expect(
      await post('/vehicles', {
        name: 'Alert Test Truck',
        registrationNumber: 'FM-NT-' + suffix,
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
      }),
      201,
    );
    // Use the installed maintenance API to create an upcoming service within seven days.
    const scheduledAt = new Date(Date.now() + 86400000).toISOString();
    expect(
      await post('/maintenance-live/records', {
        vehicleId: v.id,
        description: 'Notification integration test',
        scheduledAt,
      }),
      201,
    );
    const scan = expect(await post(path + '/scan', {}), 200);
    assert.equal(scan.counts.upcomingMaintenance, 1);
    assert.equal(scan.created, 1);
    assert.equal(expect(await post(path + '/scan', {}), 200).created, 0);
    const inbox = expect(await req(path + '/records?status=UNREAD', { token }), 200);
    assert.equal(inbox.unread, 1);
    assert.equal(inbox.items.length, 1);
    const id = inbox.items[0].id;
    assert.equal(expect(await req(path + '/records', { token: other }), 200).total, 0);
    expect(await patch(path + '/records/' + id + '/read', {}, other), 404);
    expect(await patch(path + '/records/' + id + '/read', {}), 200);
    assert.equal(expect(await req(path + '/records?status=READ', { token }), 200).items.length, 1);
    assert.equal(expect(await post(path + '/scan', {}), 200).unread, 0);
    expect(await post(path + '/read-all', {}), 200);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
