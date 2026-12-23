import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in LOCAL test. Isolated synthetic organizations are retained for inspection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const enabled = process.env.FLEETMIND_ROUTE_TRACKING_TEST === '1';
const base = testOrigin + '/api/v1';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function request(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(10000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    json: await res.json(),
    cookie: res.headers.get('set-cookie')?.split(';')[0],
  };
}
function expect(r, status) {
  assert.equal(r.status, status, 'Unexpected response: ' + (r.json.code || r.json.message || ''));
  return r.json.data;
}
async function register(suffix) {
  const r = await request('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Tracking API Test',
      email: 'tracking-test-' + suffix + '@example.test',
      organizationName: 'Tracking API Test ' + suffix,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}

test(
  'isolated local saved-route playback: route options, geometry, persistence and tenant isolation',
  { skip: !enabled, timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await request('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase();
    const a = await register(suffix + '-route-a');
    accounts.push(a);
    const b = await register(suffix + '-route-b');
    accounts.push(b);
    const token = a.accessToken,
      post = (path, body, key = token) => request(path, { method: 'POST', body, token: key }),
      get = (path, key = token) => request(path, { token: key });
    const v = expect(
      await post('/vehicles', {
        registrationNumber: 'FM-RTP-' + suffix,
        name: 'Route Playback Truck',
        vehicleType: 'TRUCK',
        capacityKg: '2000',
        odometerKm: '0',
      }),
      201,
    );
    const d = expect(
      await post('/drivers', { name: 'Route Playback Driver', licenseNumber: 'FM-RTP-' + suffix }),
      201,
    );
    const pair = expect(
      await post('/drivers/' + d.id + '/assignments', { vehicleId: v.id }),
      201,
    ).currentAssignment;
    const s = expect(
      await post('/shipments', {
        cargoDescription: 'Route Playback Test',
        customerName: 'Synthetic Customer',
        origin: 'Bhubaneswar',
        destination: 'Jharsuguda',
        weightKg: '1000',
        scheduledDeliveryAt: '2030-01-01',
      }),
      201,
    );
    const path = '/tracking/' + s.id;
    expect(await post('/shipments/' + s.id + '/dispatch', { assignmentId: pair.id }), 200);
    expect(
      await request('/shipments/' + s.id + '/status', {
        method: 'PATCH',
        body: { status: 'IN_TRANSIT' },
        token,
      }),
      200,
    );
    const inputs = {
      shipmentId: s.id,
      economy: 4,
      fuelPrice: 95,
      speed: 45,
      objective: 'SHORTEST',
      mode: 'ESTIMATE',
    };
    const preview = expect(await post('/routes/preview', inputs), 200);
    const option = preview.options.find((x) => x.source === 'WAYPOINT_ESTIMATE');
    assert.ok(option);
    const plan = expect(await post('/routes', { ...inputs, optionId: option.id }), 201);
    assert.equal(expect(await get(path + '/options'), 200).items[0].id, plan.id);
    expect(await get(path + '/options', b.accessToken), 404);
    expect(await post(path + '/start', { routePlanId: plan.id }, b.accessToken), 404);
    const started = expect(await post(path + '/start', { routePlanId: plan.id }), 200);
    assert.equal(started.routePlanId, plan.id);
    assert.deepEqual(started.route.coordinates, option.coordinates);
    assert.equal(started.latest.source, 'SIMULATED');
    assert.equal(expect(await get('/tracking/overview'), 200).counts.inTransit, 1);
    let state = started;
    for (let i = 0; i < 12 && state.progress === 0; i++) {
      await wait(1000);
      state = expect(await get(path), 200);
    }
    assert.ok(state.progress > 0);
    expect(await post(path + '/pause', {}), 200);
    const history = expect(await get(path + '/history'), 200);
    assert.ok(history.length >= 2);
    assert.equal(expect(await get(path + '/options'), 200).locked, true);
    expect(await post(path + '/start', { routePlanId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }), 409);
    assert.equal(expect(await post(path + '/start', {}), 200).routePlanId, plan.id);
    expect(await post(path + '/pause', {}), 200);
    assert.equal(expect(await get('/shipments/' + s.id), 200).status, 'IN_TRANSIT');
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
