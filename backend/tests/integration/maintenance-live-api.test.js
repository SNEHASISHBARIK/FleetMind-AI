import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit opt-in: only new isolated test organizations are modified and retained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/maintenance-live';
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
      name: 'Maintenance API Test',
      email: 'maintenance-test-' + s + '@example.test',
      organizationName: 'Maintenance API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}

test(
  'maintenance lifecycle, tenant isolation and live analytics',
  { skip: process.env.FLEETMIND_MAINTENANCE_TEST !== '1', timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase(),
      a = await register(suffix + 'a');
    accounts.push(a);
    const b = await register(suffix + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken,
      post = (p, body, who = token) => req(p, { method: 'POST', body, token: who }),
      patch = (p, body, who = token) => req(p, { method: 'PATCH', body, token: who });
    expect(await req(path + '/records'), 401);
    const v = expect(
      await post('/vehicles', {
        name: 'Maintenance Test Truck',
        registrationNumber: 'FM-MT-' + suffix,
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
      }),
      201,
    );
    const body = {
      vehicleId: v.id,
      description: 'Oil change',
      scheduledAt: new Date(Date.now() - 86400000).toISOString(),
      cost: '3500',
    };
    expect(await post(path + '/records', body, other), 404);
    expect(await post(path + '/records', { ...body, organizationId: b.organization.id }), 400);
    const r = expect(await post(path + '/records', body), 201);
    assert.equal(r.status, 'SCHEDULED');
    expect(await post(path + '/records', body), 409);
    const list = expect(await req(path + '/records?status=OVERDUE', { token }), 200);
    assert.equal(list.overdue, 1);
    assert.equal(list.total, 1);
    assert.equal(expect(await req(path + '/records', { token: other }), 200).total, 0);
    const endpoint = path + '/records/' + r.id;
    expect(await patch(endpoint + '/status', { status: 'IN_PROGRESS', version: r.version }, other), 404);
    expect(await patch(endpoint + '/status', { status: 'COMPLETED', version: r.version }), 409);
    const started = expect(
      await patch(endpoint + '/status', { status: 'IN_PROGRESS', version: r.version }),
      200,
    );
    expect(await patch(endpoint + '/status', { status: 'CANCELLED', version: r.version }), 409);
    const completed = expect(
      await patch(endpoint + '/status', { status: 'COMPLETED', version: started.version }),
      200,
    );
    assert.ok(completed.completedAt);
    const summary = expect(await req(path + '/records', { token }), 200);
    assert.equal(summary.overdue, 0);
    assert.equal(summary.counts.COMPLETED, 1);
    assert.equal(Number(summary.costs[0].totalCost), 3500);
    const fleet = expect(await req('/fleet-analytics/summary', { token }), 200);
    assert.equal(fleet.current.maintenanceRecords, 1);
    assert.equal(fleet.current.overdueMaintenance, 0);
    assert.equal(fleet.expenses.length, 0);
    assert.equal(expect(await req('/vehicles/' + v.id, { token }), 200).status, 'AVAILABLE');
    const options = expect(await req('/prediction-analysis/options', { token }), 200);
    assert.equal(options.maintenanceRecords, 1);
    console.log(
      'Retained isolated test organizations and completed service:',
      a.organization.slug,
      b.organization.slug,
    );
  },
);
