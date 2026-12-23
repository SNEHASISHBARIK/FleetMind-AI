import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in LOCAL integration test. Creates two isolated organizations and test
// records retained for inspection. Does not change existing user records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const enabled = process.env.FLEETMIND_DRIVER_TEST === '1';
const base = testOrigin + '/api/v1';
async function request(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    json: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
function expect(result, status) {
  assert.equal(
    result.status,
    status,
    'Unexpected response: ' + (result.json.code || result.json.message || ''),
  );
  return result.json.data;
}
async function register(suffix) {
  const result = await request('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Driver API Test',
      email: 'driver-test-' + suffix + '@example.test',
      organizationName: 'Driver API Test ' + suffix,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(result, 201), cookie: result.cookie };
}
test(
  'local driver CRUD, unique concurrent assignments, release, history, tenant isolation and roles',
  { skip: !enabled, timeout: 60000 },
  async (t) => {
    const suffix = randomBytes(5).toString('hex').toUpperCase();
    const { default: prisma, disconnectDatabase } = await import('../../src/config/database.js');
    const accounts = [];
    t.after(async () => {
      for (const account of accounts)
        await request('/auth/logout', { method: 'POST', body: {}, cookie: account.cookie }).catch(
          () => {},
        );
      await disconnectDatabase();
    });
    expect(await request('/drivers'), 401);
    const a = await register(suffix + '-a');
    accounts.push(a);
    const b = await register(suffix + '-b');
    accounts.push(b);
    const token = a.accessToken;
    const driverData = {
      name: 'Test Driver',
      licenseNumber: 'FM-TEST-' + suffix,
      phone: null,
      status: 'AVAILABLE',
    };
    const postDriver = (body, key = token) => request('/drivers', { method: 'POST', body, token: key });
    const postVehicle = (registrationNumber, key = token) =>
      request('/vehicles', {
        method: 'POST',
        body: {
          registrationNumber,
          name: 'Test Truck',
          vehicleType: 'TRUCK',
          status: 'AVAILABLE',
          odometerKm: '0',
        },
        token: key,
      });
    expect(await postDriver({ ...driverData, status: 'ON_DUTY' }), 400);
    expect(await postDriver({ ...driverData, organizationId: b.organization.id }), 400);
    const d1 = expect(await postDriver(driverData), 201);
    const d2 = expect(
      await postDriver({
        ...driverData,
        name: 'Second Driver',
        licenseNumber: driverData.licenseNumber + '-2',
      }),
      201,
    );
    const spare = expect(
      await postDriver({ ...driverData, licenseNumber: driverData.licenseNumber + '-SPARE' }),
      201,
    );
    expect(await request('/drivers/' + spare.id, { method: 'DELETE', token }), 200);
    expect(await postDriver(driverData), 409);
    expect(await postDriver(driverData, b.accessToken), 201);
    const v1 = expect(await postVehicle('FM-V-' + suffix), 201);
    const v2 = expect(await postVehicle('FM-V2-' + suffix), 201);
    const foreign = expect(await postVehicle('FM-FOREIGN-' + suffix, b.accessToken), 201);
    const assign = (id, vehicleId, key = token) =>
      request(`/drivers/${id}/assignments`, { method: 'POST', body: { vehicleId }, token: key });
    const release = (id) => request(`/drivers/${id}/assignments/current`, { method: 'DELETE', token });
    expect(await assign(d1.id, foreign.id), 404);
    expect(await request('/drivers/' + d1.id, { token: b.accessToken }), 404);
    expect(
      await request('/drivers/' + d1.id, {
        method: 'PATCH',
        token: b.accessToken,
        body: { name: 'Changed' },
      }),
      404,
    );
    expect(await request('/drivers/available-vehicles', { token }), 200);
    const pair = await Promise.all([assign(d1.id, v1.id), assign(d2.id, v1.id)]);
    assert.deepEqual(pair.map((x) => x.status).sort(), [201, 409]);
    const chosen = pair[0].status === 201 ? d1 : d2;
    const other = chosen.id === d1.id ? d2 : d1;
    const assigned = expect(await request('/drivers/' + chosen.id, { token }), 200);
    assert.equal(assigned.status, 'ON_DUTY');
    assert.equal(assigned.currentAssignment.vehicle.id, v1.id);
    assert.equal(
      expect(await request('/vehicles/' + v1.id, { token }), 200).assignedDriver.id,
      chosen.id,
    );
    // Verify both partial unique indexes directly through the test database.
    await assert.rejects(
      prisma.vehicleAssignment.create({
        data: { organizationId: a.organization.id, driverId: other.id, vehicleId: v1.id },
      }),
      { code: 'P2002' },
    );
    await assert.rejects(
      prisma.vehicleAssignment.create({
        data: { organizationId: a.organization.id, driverId: chosen.id, vehicleId: v2.id },
      }),
      { code: 'P2002' },
    );
    expect(await assign(chosen.id, v2.id), 409);
    expect(
      await request('/drivers/' + chosen.id, { method: 'PATCH', body: { status: 'ON_LEAVE' }, token }),
      409,
    );
    const filtered = expect(await request('/drivers?status=ON_DUTY', { token }), 200);
    assert.equal(filtered.total, 1);
    expect(
      await request('/vehicles/' + v1.id, { method: 'PATCH', token, body: { status: 'IN_TRANSIT' } }),
      200,
    );
    expect(await release(chosen.id), 409);
    expect(
      await request('/vehicles/' + v1.id, { method: 'PATCH', token, body: { status: 'AVAILABLE' } }),
      200,
    );
    assert.equal(expect(await release(chosen.id), 200).status, 'AVAILABLE');
    assert.equal(expect(await request('/vehicles/' + v1.id, { token }), 200).assignedDriver, null);
    const history = expect(await request('/drivers/' + chosen.id, { token }), 200).assignmentHistory;
    assert.ok(history[0].endedAt);
    expect(await request('/drivers/' + chosen.id, { method: 'DELETE', token }), 409);
    expect(await assign(other.id, v1.id), 201);
    expect(await release(other.id), 200);
    // Downgrade only the test member to verify live RBAC.
    await prisma.organizationMember.update({ where: { id: b.memberId }, data: { role: 'VIEWER' } });
    expect(await request('/drivers', { token: b.accessToken }), 200);
    expect(
      await postDriver({ ...driverData, licenseNumber: driverData.licenseNumber + '-3' }, b.accessToken),
      403,
    );
    await prisma.organizationMember.update({ where: { id: b.memberId }, data: { role: 'OWNER' } });
    const log = await prisma.auditLog.findMany({
      where: { organizationId: a.organization.id, resourceId: history[0].id },
    });
    assert.deepEqual(new Set(log.map((x) => x.action)), new Set(['ASSIGN_VEHICLE', 'RELEASE_VEHICLE']));
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
