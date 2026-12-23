import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit opt-in. Creates and retains two isolated test organizations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/audit-history/records';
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
      name: 'Audit API Test',
      email: 'audit-test-' + s + '@example.test',
      organizationName: 'Audit API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'audit events from the vehicle API and tenant isolation',
  { skip: process.env.FLEETMIND_AUDIT_TEST !== '1', timeout: 90000 },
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
    expect(await req(path), 401);
    const vehicle = expect(
      await req('/vehicles', {
        method: 'POST',
        token,
        body: {
          name: 'Audit Test Truck',
          registrationNumber: 'FM-AT-' + suffix,
          vehicleType: 'TRUCK',
          capacityKg: '5000',
          odometerKm: '100',
        },
      }),
      201,
    );
    const result = expect(await req(path + '?resource=VEHICLE&q=CREATE_VEHICLE', { token }), 200);
    const event = result.items.find((e) => e.resourceId === vehicle.id);
    assert.ok(event);
    assert.equal(event.action, 'CREATE_VEHICLE');
    assert.equal(event.actor.id, a.memberId);
    assert.equal(event.metadata, undefined);
    const info = expect(await req(path + '/' + event.id, { token }), 200);
    assert.equal(info.id, event.id);
    assert.equal(info.details.registrationNumber, undefined);
    assert.ok(
      expect(await req(path + '?actor=' + a.memberId, { token }), 200).items.some(
        (x) => x.id === event.id,
      ),
    );
    assert.equal(expect(await req(path + '?resource=VEHICLE', { token: other }), 200).matching, 0);
    expect(await req(path + '/' + event.id, { token: other }), 404);
    expect(await req(path + '?organizationId=' + a.organization.id, { token: other }), 400);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
