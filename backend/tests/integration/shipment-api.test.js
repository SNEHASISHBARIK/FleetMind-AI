import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit local test: two isolated organizations and their new records retained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const enabled = process.env.FLEETMIND_SHIPMENT_TEST === '1';
const base = testOrigin + '/api/v1';
async function request(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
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
      name: 'Shipment API Test',
      email: 'shipment-test-' + suffix + '@example.test',
      organizationName: 'Shipment API Test ' + suffix,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'local shipment dispatch, capacity, concurrency, tenant isolation, status and events',
  { skip: !enabled, timeout: 90000 },
  async (t) => {
    const suffix = randomBytes(5).toString('hex').toUpperCase();
    const { default: prisma, disconnectDatabase } = await import('../../src/config/database.js');
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await request('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
      await disconnectDatabase();
    });
    expect(await request('/shipments'), 401);
    const a = await register(suffix + '-a');
    accounts.push(a);
    const b = await register(suffix + '-b');
    accounts.push(b);
    const token = a.accessToken;
    const post = (path, body, key = token) => request(path, { method: 'POST', body, token: key });
    const patch = (path, body, key = token) => request(path, { method: 'PATCH', body, token: key });
    const vehicle = expect(
      await post('/vehicles', {
        registrationNumber: 'FM-SHP-' + suffix,
        name: 'Test Truck',
        vehicleType: 'TRUCK',
        capacityKg: '2000',
        odometerKm: '0',
      }),
      201,
    );
    const driver = expect(
      await post('/drivers', { name: 'Test Driver', licenseNumber: 'FM-SHP-' + suffix }),
      201,
    );
    const assigned = expect(
      await post('/drivers/' + driver.id + '/assignments', { vehicleId: vehicle.id }),
      201,
    );
    const pairId = assigned.currentAssignment.id;
    const data = {
      cargoDescription: 'Test Packages',
      customerName: 'Test Customer',
      origin: 'Bhubaneswar',
      destination: 'Cuttack',
      weightKg: '1000',
      scheduledDeliveryAt: '2030-01-01',
    };
    expect(await post('/shipments', { ...data, status: 'DELIVERED' }), 400);
    const s1 = expect(await post('/shipments', data), 201);
    const s2 = expect(await post('/shipments', data), 201);
    const heavy = expect(await post('/shipments', { ...data, weightKg: '3000' }), 201);
    expect(await request('/shipments/' + s1.id, { token: b.accessToken }), 404);
    expect(
      await post('/shipments/' + s1.id + '/dispatch', { assignmentId: pairId }, b.accessToken),
      404,
    );
    expect(await post('/shipments/' + heavy.id + '/dispatch', { assignmentId: pairId }), 409);
    assert.equal(
      expect(await request('/shipments/' + s1.id + '/dispatch-options', { token }), 200).items[0].id,
      pairId,
    );
    const results = await Promise.all([
      post('/shipments/' + s1.id + '/dispatch', { assignmentId: pairId }),
      post('/shipments/' + s2.id + '/dispatch', { assignmentId: pairId }),
    ]);
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    const chosen = results[0].status === 200 ? s1 : s2,
      other = chosen.id === s1.id ? s2 : s1;
    // Database partial indexes also reject direct attempts to double-book.
    await assert.rejects(
      prisma.shipment.update({
        where: { id: other.id },
        data: { status: 'ASSIGNED', vehicleId: vehicle.id, driverId: driver.id },
      }),
      { code: 'P2002' },
    );
    expect(await patch('/vehicles/' + vehicle.id, { status: 'MAINTENANCE' }), 409);
    expect(
      await request('/drivers/' + driver.id + '/assignments/current', { method: 'DELETE', token }),
      409,
    );
    expect(await patch('/shipments/' + chosen.id + '/status', { status: 'DELIVERED' }), 409);
    expect(await patch('/shipments/' + chosen.id + '/status', { status: 'IN_TRANSIT' }), 200);
    assert.equal(expect(await request('/vehicles/' + vehicle.id, { token }), 200).status, 'IN_TRANSIT');
    expect(await patch('/shipments/' + chosen.id + '/status', { status: 'DELAYED' }), 400);
    expect(
      await patch('/shipments/' + chosen.id + '/status', { status: 'DELAYED', note: 'Test delay' }),
      200,
    );
    const delivered = expect(
      await patch('/shipments/' + chosen.id + '/status', { status: 'DELIVERED' }),
      200,
    );
    assert.ok(delivered.deliveredAt);
    assert.equal(expect(await request('/vehicles/' + vehicle.id, { token }), 200).status, 'AVAILABLE');
    const details = expect(await request('/shipments/' + chosen.id, { token }), 200);
    assert.deepEqual(
      new Set(details.events.map((x) => x.status)),
      new Set(['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED', 'DELIVERED']),
    );
    expect(await post('/shipments/' + other.id + '/dispatch', { assignmentId: pairId }), 200);
    expect(
      await patch('/shipments/' + other.id + '/status', {
        status: 'CANCELLED',
        note: 'Test cancellation',
      }),
      200,
    );
    expect(
      await request('/drivers/' + driver.id + '/assignments/current', { method: 'DELETE', token }),
      200,
    );
    const listing = expect(await request('/shipments?status=DELIVERED', { token }), 200);
    assert.equal(listing.total, 1);
    const trip = expect(
      await post('/shipments', {
        customerName: 'Lead Passenger',
        passengerCount: 4,
        origin: data.origin,
        destination: data.destination,
        scheduledDeliveryAt: data.scheduledDeliveryAt,
      }),
      201,
    );
    const path = '/shipments/' + trip.id;
    assert.match(trip.reference, /^TRIP-/);
    assert.equal(trip.weightKg, null);
    assert.equal(trip.cargoDescription, null);
    expect(await request(path, { token: b.accessToken }), 404);
    expect(await patch(path, { weightKg: '50' }), 400);
    expect(await patch('/shipments/' + heavy.id, { passengerCount: 2 }), 400);
    const van = expect(
      await post('/vehicles', {
        registrationNumber: 'FM-TRIP-' + suffix,
        name: 'Passenger van',
        vehicleType: 'VAN',
        passengerSeats: 3,
        capacityKg: '1500',
      }),
      201,
    );
    const available = expect(await request('/drivers/available-vehicles?purpose=BOTH', { token }), 200);
    const candidate = available.items.find((v) => v.id === van.id);
    assert.equal(candidate.passengerSeats, 3);
    assert.equal(candidate.capacityKg, '1500');
    const passengerVehicles = expect(
      await request('/drivers/available-vehicles?purpose=PASSENGER', { token }),
      200,
    );
    assert.ok(passengerVehicles.items.every((v) => v.passengerSeats > 0));
    expect(await request('/drivers/available-vehicles?purpose=INVALID', { token }), 400);
    const vanDriver = expect(
      await post('/drivers/' + driver.id + '/assignments', { vehicleId: van.id }),
      201,
    );
    assert.equal(vanDriver.currentAssignment.vehicle.passengerSeats, 3);
    assert.equal(vanDriver.currentAssignment.vehicle.capacityKg, '1500');
    const assignment = { assignmentId: vanDriver.currentAssignment.id };
    const options = async () => expect(await request(path + '/dispatch-options', { token }), 200).items;
    assert.equal((await options()).length, 0);
    expect(await post(path + '/dispatch', assignment), 409);
    expect(await patch(path, { passengerCount: 3 }), 200);
    const saved = expect(await request(path, { token }), 200);
    assert.equal(saved.passengerCount, 3);
    assert.equal(saved.customerName, 'Lead Passenger');
    assert.equal(saved.scheduledDeliveryAt.slice(0, 10), data.scheduledDeliveryAt);
    assert.equal((await options())[0].vehicle.passengerSeats, 3);
    expect(await post(path + '/dispatch', assignment), 200);
    const freight = expect(await post('/shipments', data), 201);
    expect(await post('/shipments/' + freight.id + '/dispatch', assignment), 409);
    expect(await patch('/vehicles/' + van.id, { passengerSeats: 2 }), 409);
    expect(await patch(path + '/status', { status: 'IN_TRANSIT' }), 200);
    expect(await patch(path + '/status', { status: 'DELIVERED' }), 200);
    expect(await post('/shipments/' + freight.id + '/dispatch', assignment), 200);
    expect(await patch('/shipments/' + freight.id + '/status', { status: 'IN_TRANSIT' }), 200);
    expect(await patch('/shipments/' + freight.id + '/status', { status: 'DELIVERED' }), 200);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
