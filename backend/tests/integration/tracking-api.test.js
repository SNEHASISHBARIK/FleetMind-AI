import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in LOCAL test. Isolated synthetic organizations are retained for inspection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
const enabled = process.env.FLEETMIND_TRACKING_TEST === '1';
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
function event(socket, name, timeout = 12000) {
  return new Promise((resolve, reject) => {
    let timer;
    const handler = (data) => {
      clearTimeout(timer);
      resolve(data);
    };
    timer = setTimeout(() => {
      socket.off(name, handler);
      reject(new Error('Timed out waiting for ' + name));
    }, timeout);
    socket.once(name, handler);
  });
}
test(
  'local tracking: Redis ticket, tenant isolation, GPS persistence, pause and socket notifications',
  { skip: !enabled, timeout: 90000 },
  async (t) => {
    const requireFrontend = createRequire(new URL('../../../frontend/package.json', import.meta.url));
    const { io } = requireFrontend('socket.io-client');
    const accounts = [],
      sockets = [];
    t.after(async () => {
      for (const socket of sockets) socket.disconnect();
      for (const a of accounts)
        await request('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase();
    const a = await register(suffix + '-a');
    accounts.push(a);
    const b = await register(suffix + '-b');
    accounts.push(b);
    const token = a.accessToken,
      post = (path, body, key = token) => request(path, { method: 'POST', body, token: key });
    const patch = (path, body) => request(path, { method: 'PATCH', body, token });
    expect(await request('/tracking'), 401);
    const v = expect(
      await post('/vehicles', {
        registrationNumber: 'FM-TRK-' + suffix,
        name: 'Tracking Truck',
        vehicleType: 'TRUCK',
        capacityKg: '2000',
        odometerKm: '0',
      }),
      201,
    );
    const d = expect(
      await post('/drivers', { name: 'Tracking Driver', licenseNumber: 'FM-TRK-' + suffix }),
      201,
    );
    const pair = expect(
      await post('/drivers/' + d.id + '/assignments', { vehicleId: v.id }),
      201,
    ).currentAssignment;
    const s = expect(
      await post('/shipments', {
        cargoDescription: 'Tracking Test',
        customerName: 'Test Customer',
        origin: 'Bhubaneswar',
        destination: 'Cuttack',
        weightKg: '1000',
        scheduledDeliveryAt: '2030-01-01',
      }),
      201,
    );
    const path = '/tracking/' + s.id;
    expect(await request(path, { token: b.accessToken }), 404);
    expect(await post(path + '/start', {}, b.accessToken), 404);
    expect(await post(path + '/start', {}), 409);
    expect(await post('/shipments/' + s.id + '/dispatch', { assignmentId: pair.id }), 200);
    expect(await patch('/shipments/' + s.id + '/status', { status: 'IN_TRANSIT' }), 200);
    async function socketFor(ticket, success = true) {
      const socket = io(testOrigin, {
        path: '/fleetmind-tracking/socket.io',
        auth: { ticket },
        autoConnect: false,
        reconnection: false,
        timeout: 10000,
      });
      sockets.push(socket);
      const result = event(socket, success ? 'connect' : 'connect_error');
      socket.connect();
      await result;
      return socket;
    }
    const ticket = expect(await post('/tracking/socket-ticket', {}), 201).ticket;
    const sa = await socketFor(ticket);
    await socketFor(ticket, false);
    const sb = await socketFor(
      expect(await post('/tracking/socket-ticket', {}, b.accessToken), 201).ticket,
    );
    let unrelated = 0,
      updates = 0;
    sb.on('tracking:changed', () => unrelated++);
    sa.on('tracking:changed', () => updates++);
    expect(await post(path + '/start', { latitude: 20 }), 400);
    expect(await post(path + '/start', {}), 200);
    let history = [];
    for (let i = 0; i < 18 && history.length < 2; i++) {
      await wait(1000);
      history = expect(await request(path + '/history', { token }), 200);
    }
    assert.ok(history.length >= 2, 'Expected persisted backend GPS events');
    assert.ok(
      history.every((p) => p.source === 'SIMULATED' && p.shipmentId === s.id && p.vehicleId === v.id),
    );
    assert.ok(updates > 0);
    assert.equal(unrelated, 0);
    expect(await request(path + '/history', { token: b.accessToken }), 404);
    expect(await post(path + '/pause', {}), 200);
    await wait(750);
    const count = expect(await request(path + '/history', { token }), 200).length;
    await wait(3500);
    assert.equal(expect(await request(path + '/history', { token }), 200).length, count);
    assert.equal(expect(await request('/shipments/' + s.id, { token }), 200).status, 'IN_TRANSIT');
    expect(await post(path + '/start', {}), 200);
    expect(await patch('/shipments/' + s.id + '/status', { status: 'DELIVERED' }), 200);
    await wait(4000);
    assert.equal(expect(await request(path, { token }), 200).running, false);
    assert.ok(expect(await request(path + '/history', { token }), 200).length >= 2);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
