import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicitly opt in against the local server. Two isolated test organizations
// and their audit logs are retained. Tests do not touch existing user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const enabled = process.env.FLEETMIND_VEHICLE_TEST === '1';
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
  const json = await response.json();
  return { status: response.status, json, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
function expect(result, status) {
  assert.equal(
    result.status,
    status,
    'Unexpected API response: ' + (result.json.code || result.json.message || ''),
  );
  return result.json.data;
}
async function register(suffix) {
  const response = await request('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Vehicle API Test',
      email: 'vehicle-test-' + suffix + '@example.test',
      organizationName: 'Vehicle API Test ' + suffix,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(response, 201), cookie: response.cookie };
}

test(
  'local vehicles API: CRUD, filters, isolation, permissions and audit',
  { skip: !enabled, timeout: 60000 },
  async (t) => {
    const suffix = randomBytes(5).toString('hex');
    const { default: prisma, disconnectDatabase } = await import('../../src/config/database.js');
    const accounts = [];
    t.after(async () => {
      for (const account of accounts) {
        await request('/auth/logout', { method: 'POST', body: {}, cookie: account.cookie }).catch(
          () => {},
        );
      }
      await disconnectDatabase();
    });
    const unauthorized = await fetch(base + '/vehicles');
    assert.equal(unauthorized.status, 401);
    assert.ok(
      unauthorized.headers.has('ratelimit-limit'),
      'Global limiter must run before the vehicles router',
    );
    const a = await register(suffix + '-a');
    accounts.push(a);
    const b = await register(suffix + '-b');
    accounts.push(b);
    const token = a.accessToken;
    const vehicle = {
      registrationNumber: 'FM-TEST-' + suffix.toUpperCase(),
      name: 'API Test Truck',
      vehicleType: 'TRUCK',
      capacityKg: '5000.50',
      odometerKm: '250',
      status: 'AVAILABLE',
    };
    const post = (body, accessToken = token) =>
      request('/vehicles', { method: 'POST', token: accessToken, body });

    expect(await post({ ...vehicle, organizationId: b.organization.id }), 400);
    expect(await post({ ...vehicle, odometerKm: -1 }), 400);
    const created = expect(await post(vehicle), 201);
    assert.equal(created.registrationNumber, vehicle.registrationNumber);
    assert.equal(created.assignedDriver, null);
    expect(await post(vehicle), 409);

    const other = expect(await post(vehicle, b.accessToken), 201);
    assert.notEqual(other.id, created.id);
    const page = expect(
      await request('/vehicles?q=api%20test&status=AVAILABLE&page=1&limit=1', { token }),
      200,
    );
    assert.equal(page.total, 1);
    assert.equal(page.items[0].id, created.id);
    assert.equal(page.summary.total, 1);
    expect(await request('/vehicles?status=BAD', { token }), 400);
    expect(await request('/vehicles/' + created.id, { token }), 200);

    for (const method of ['GET', 'PATCH', 'DELETE']) {
      expect(
        await request('/vehicles/' + created.id, {
          method,
          token: b.accessToken,
          ...(method === 'PATCH' ? { body: { status: 'INACTIVE' } } : {}),
        }),
        404,
      );
    }
    const updated = expect(
      await request('/vehicles/' + created.id, {
        method: 'PATCH',
        token,
        body: { status: 'MAINTENANCE' },
      }),
      200,
    );
    assert.equal(updated.status, 'MAINTENANCE');
    const filtered = expect(await request('/vehicles?status=AVAILABLE', { token }), 200);
    assert.equal(filtered.total, 0);
    assert.equal(filtered.summary.MAINTENANCE, 1);

    // Only modify the isolated test member created above. Existing accounts untouched.
    await prisma.organizationMember.update({ where: { id: b.memberId }, data: { role: 'VIEWER' } });
    expect(await request('/vehicles', { token: b.accessToken }), 200);
    expect(
      await post({ ...vehicle, registrationNumber: vehicle.registrationNumber + '-2' }, b.accessToken),
      403,
    );
    expect(
      await request('/vehicles/' + other.id, {
        method: 'PATCH',
        token: b.accessToken,
        body: { status: 'INACTIVE' },
      }),
      403,
    );
    expect(await request('/vehicles/' + other.id, { method: 'DELETE', token: b.accessToken }), 403);
    await prisma.organizationMember.update({ where: { id: b.memberId }, data: { role: 'OWNER' } });

    // Link a test vehicle to a maintenance record and verify the FK blocks deletion.
    const maintenance = await prisma.maintenanceRecord.create({
      data: {
        organizationId: a.organization.id,
        vehicleId: created.id,
        description: 'Isolated API deletion test',
      },
    });
    expect(await request('/vehicles/' + created.id, { method: 'DELETE', token }), 409);
    await prisma.maintenanceRecord.delete({ where: { id: maintenance.id } });

    expect(await request('/vehicles/' + created.id, { method: 'DELETE', token }), 200);
    expect(await request('/vehicles/' + created.id, { token }), 404);
    expect(await request('/vehicles/' + other.id, { method: 'DELETE', token: b.accessToken }), 200);
    const audit = await prisma.auditLog.findMany({
      where: { organizationId: a.organization.id, resourceId: created.id },
    });
    assert.deepEqual(
      new Set(audit.map((row) => row.action)),
      new Set(['CREATE_VEHICLE', 'UPDATE_VEHICLE', 'DELETE_VEHICLE']),
    );
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
