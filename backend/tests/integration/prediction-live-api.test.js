import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in only, against the local development server. Retains isolated test organizations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/prediction-analysis';
async function req(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(20000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
function expect(r, status) {
  assert.equal(r.status, status, 'Unexpected response: ' + (r.json.code || r.json.message));
  return r.json.data;
}
async function register(s) {
  const r = await req('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Prediction API Test',
      email: 'prediction-test-' + s + '@example.test',
      organizationName: 'Prediction API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'local predictions: Python bridge, persisted screening, fuel, maintenance, tenant isolation and unchanged fleet',
  { skip: process.env.FLEETMIND_PREDICTION_TEST !== '1', timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const s = randomBytes(5).toString('hex'),
      a = await register(s + 'a');
    accounts.push(a);
    const b = await register(s + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken,
      post = (p, body, key = token) => req(p, { method: 'POST', body, token: key });
    expect(await req(path + '/options'), 401);
    const v = expect(
      await post('/vehicles', {
        name: 'Prediction Test Truck',
        registrationNumber: 'FM-PT-' + s.toUpperCase(),
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
        status: 'AVAILABLE',
      }),
      201,
    );
    const ship = expect(
      await post('/shipments', {
        cargoDescription: 'Prediction test',
        customerName: 'Test customer',
        origin: 'Bhubaneswar',
        destination: 'Jharsuguda',
        weightKg: '100',
        scheduledDeliveryAt: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
      }),
      201,
    );
    const input = {
      shipmentId: ship.id,
      economy: 4,
      fuelPrice: 95,
      speed: 45,
      objective: 'FASTEST',
      mode: 'ESTIMATE',
    };
    const preview = expect(await post('/routes/preview', input), 200);
    const route = expect(await post('/routes', { ...input, optionId: preview.options[0].id }), 201);
    const opt = expect(await req(path + '/options', { token }), 200);
    assert.equal(opt.modelConnected, true, 'Start the updated Python AI service and retry');
    assert.equal(opt.delivered, 0);
    assert.ok(opt.shipments.some((r) => r.id === ship.id));
    assert.ok(opt.routes.some((r) => r.id === route.id));
    assert.equal(expect(await req(path + '/options', { token: other }), 200).shipments.length, 0);
    const delay = { kind: 'DELIVERY_DELAY', entityId: ship.id };
    expect(await post(path + '/runs', { ...delay, organizationId: b.organization.id }), 400);
    expect(await post(path + '/runs', delay, other), 404);
    const d = expect(await post(path + '/runs', delay), 201);
    assert.equal(d.payload.method, 'RULE_BASED');
    assert.equal(d.payload.model.reason, 'TOO_FEW_DELIVERIES');
    assert.equal(d.confidence, null);
    const m = expect(await post(path + '/runs', { kind: 'MAINTENANCE_RISK', entityId: v.id }), 201);
    assert.equal(m.payload.headline, 'Insufficient maintenance history');
    const f = expect(
      await post(path + '/runs', { kind: 'FUEL_CONSUMPTION', entityId: route.id, economy: 4 }),
      201,
    );
    assert.equal(f.payload.estimateLitres, Math.round((f.payload.distanceKm / 4) * 100) / 100);
    assert.equal(expect(await req(path + '/history', { token }), 200).items.length, 3);
    assert.equal(expect(await req(path + '/history', { token: other }), 200).items.length, 0);
    assert.equal(expect(await req('/shipments/' + ship.id, { token }), 200).status, 'PENDING');
    assert.equal(expect(await req('/vehicles/' + v.id, { token }), 200).status, 'AVAILABLE');
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
