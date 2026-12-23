import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit opt-in: only new isolated test organizations are modified and retained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/fleet-analytics';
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
      name: 'Analytics API Test',
      email: 'analytics-test-' + s + '@example.test',
      organizationName: 'Analytics API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'live fleet analytics: delivered dates, status, pagination and tenant isolation',
  { skip: process.env.FLEETMIND_ANALYTICS_TEST !== '1', timeout: 90000 },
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
      post = (p, body) => req(p, { method: 'POST', body, token }),
      patch = (p, body) => req(p, { method: 'PATCH', body, token });
    expect(await req(path + '/summary'), 401);
    expect(await req(path + '/summary?days=5', { token }), 400);
    expect(await req(path + '/summary?organizationId=' + b.organization.id, { token }), 400);
    const v = expect(
      await post('/vehicles', {
        name: 'Analytics Test Truck',
        registrationNumber: 'FM-AT-' + suffix,
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
      }),
      201,
    );
    const d = expect(
      await post('/drivers', {
        name: 'Analytics Test Driver',
        licenseNumber: 'FM-AT-' + suffix,
        licenseExpiresAt: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
      }),
      201,
    );
    const pair = expect(await post('/drivers/' + d.id + '/assignments', { vehicleId: v.id }), 201);
    const shipment = expect(
      await post('/shipments', {
        cargoDescription: 'Analytics test',
        customerName: 'Test customer',
        origin: 'Bhubaneswar',
        destination: 'Cuttack',
        weightKg: '100',
        scheduledDeliveryAt: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
      }),
      201,
    );
    expect(
      await post('/shipments/' + shipment.id + '/dispatch', { assignmentId: pair.currentAssignment.id }),
      200,
    );
    expect(await patch('/shipments/' + shipment.id + '/status', { status: 'IN_TRANSIT' }), 200);
    expect(await patch('/shipments/' + shipment.id + '/status', { status: 'DELIVERED' }), 200);
    const s = expect(await req(path + '/summary?days=7', { token }), 200);
    assert.equal(s.current.totalVehicles, 1);
    assert.equal(s.current.totalDrivers, 1);
    assert.equal(s.current.totalShipments, 1);
    assert.equal(s.delivery.created, 1);
    assert.equal(s.delivery.delivered, 1);
    assert.equal(s.delivery.onTimeRate, 100);
    assert.equal(s.delivery.days.length, 7);
    assert.equal(s.fuel.litres, null);
    assert.equal(s.expenses.length, 0);
    const fleet = expect(await req(path + '/vehicles?days=7&status=AVAILABLE', { token }), 200);
    assert.equal(fleet.items.length, 1);
    assert.equal(fleet.items[0].id, v.id);
    assert.equal(fleet.items[0].delivered, 1);
    assert.equal(fleet.items[0].fuelLitres, null);
    assert.equal(fleet.items[0].odometerKm, 100);
    assert.equal(expect(await req(path + '/vehicles?days=7&page=2', { token }), 200).items.length, 0);
    assert.equal(expect(await req(path + '/vehicles?status=INACTIVE', { token }), 200).items.length, 0);
    const isolated = expect(await req(path + '/summary?days=7', { token: other }), 200);
    assert.equal(isolated.current.totalVehicles, 0);
    assert.equal(isolated.delivery.delivered, 0);
    assert.equal(isolated.delivery.onTimeRate, null);
    assert.equal(expect(await req(path + '/vehicles', { token: other }), 200).items.length, 0);
    assert.equal(expect(await req('/shipments/' + shipment.id, { token }), 200).status, 'DELIVERED');
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
