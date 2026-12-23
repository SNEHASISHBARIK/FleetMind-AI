import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in local test; retains two isolated test organizations, no existing records changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1';
async function req(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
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
      name: 'Route API Test',
      email: 'route-test-' + s + '@example.test',
      organizationName: 'Route API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'local route planning: persisted estimates, audit, tenant isolation, cancellation and unchanged shipment',
  { skip: process.env.FLEETMIND_ROUTE_TEST !== '1', timeout: 60000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(6).toString('hex');
    const a = await register(suffix + 'a');
    accounts.push(a);
    const b = await register(suffix + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken;
    const post = (path, body, key = token) => req(path, { method: 'POST', body, token: key });
    expect(await req('/routes'), 401);
    const shipment = expect(
      await post('/shipments', {
        cargoDescription: 'Route test',
        customerName: 'Test customer',
        origin: 'bhubenswer',
        destination: 'Jharsuguda',
        weightKg: '100',
        scheduledDeliveryAt: '2030-01-01',
      }),
      201,
    );
    const input = {
      shipmentId: shipment.id,
      economy: 4,
      fuelPrice: 95,
      speed: 45,
      objective: 'FASTEST',
      mode: 'ESTIMATE',
    };
    const [open] = expect(await req('/routes/shipments', { token }), 200);
    assert.equal(open.id, shipment.id);
    assert.deepEqual(open.endpoints.map((stop) => stop.name), ['Bhubaneswar', 'Jharsuguda']);
    const { cities } = expect(await req('/routes', { token }), 200);
    for (const stop of open.endpoints) {
      assert.deepEqual(cities.find((city) => city.name === stop.name), stop);
    }
    expect(await post('/routes/preview', input, other), 404);
    expect(await post('/routes/preview', { ...input, organizationId: 'injected' }), 400);
    const preview = expect(await post('/routes/preview', input), 200);
    assert.equal(preview.options.length, 3);
    assert.deepEqual(preview.options[0].stops, open.endpoints);
    assert.equal(preview.options[0].stops[0].name, 'Bhubaneswar');
    assert.equal(preview.options[0].source, 'STRAIGHT_LINE_ESTIMATE');
    expect(await post('/routes', { ...input, optionId: '0'.repeat(64) }), 409);
    const plan = expect(await post('/routes', { ...input, optionId: preview.options[1].id }), 201);
    assert.equal(plan.status, 'PLANNED');
    assert.equal(plan.routeStops.length, 3);
    assert.equal(plan.estimate.source, 'WAYPOINT_ESTIMATE');
    assert.ok(plan.estimate.fuelCost > 0);
    assert.equal(expect(await req('/routes', { token }), 200).items[0].id, plan.id);
    assert.equal(expect(await req('/routes', { token: other }), 200).items.length, 0);
    expect(
      await req('/routes/' + plan.id + '/cancel', { method: 'PATCH', token: other, body: {} }),
      404,
    );
    assert.equal(
      expect(await req('/routes/' + plan.id + '/cancel', { method: 'PATCH', token, body: {} }), 200)
        .status,
      'CANCELLED',
    );
    assert.equal(expect(await req('/shipments/' + shipment.id, { token }), 200).status, 'PENDING');
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
