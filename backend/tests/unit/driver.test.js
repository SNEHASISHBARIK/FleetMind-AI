import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateDriver,
  validateDriverQuery,
  validateAssignment,
} from '../../src/validators/driverValidator.js';
import {
  driverWhere,
  availableVehicleWhere,
  driverRepository,
} from '../../src/repositories/driverRepository.js';
import {
  assertAssignable,
  licenseExpired,
  createDriverService,
  driverError,
} from '../../src/services/driverServiceCore.js';

const example = {
  name: ' Test Driver ',
  licenseNumber: ' od-test-1234 ',
  phone: '+91 99999 99999',
  licenseExpiresAt: '2028-01-15',
};
const vehicleId = '12345678-1234-1234-1234-123456789abc';
test('driver data normalizes license, date and default status', () => {
  const result = validateDriver(example);
  assert.equal(result.name, 'Test Driver');
  assert.equal(result.licenseNumber, 'OD-TEST-1234');
  assert.equal(result.licenseExpiresAt.toISOString(), '2028-01-15T00:00:00.000Z');
  assert.equal(result.status, 'AVAILABLE');
});
test('rejects tenant injection, manual on-duty, invalid license dates and invalid vehicle IDs', () => {
  for (const fields of [
    { organizationId: 'other' },
    { status: 'ON_DUTY' },
    { licenseExpiresAt: '2027-02-30' },
    { phone: 'invalid' },
  ]) {
    assert.throws(() => validateDriver({ ...example, ...fields }), { status: 400 });
  }
  assert.throws(() => validateAssignment({ vehicleId: '1' }), { status: 400 });
  assert.throws(() => validateAssignment({ vehicleId, organizationId: 'other' }), { status: 400 });
  assert.deepEqual(validateAssignment({ vehicleId }), { vehicleId });
});
test('query validates limits and scopes both driver and available vehicles', () => {
  assert.deepEqual(validateDriverQuery({ page: '2', status: 'ON_DUTY', q: ' Driver ' }), {
    page: 2,
    limit: 10,
    status: 'ON_DUTY',
    q: 'Driver',
  });
  assert.throws(() => validateDriverQuery({ organizationId: 'other' }), { status: 400 });
  assert.throws(() => validateDriverQuery({ limit: '500' }), { status: 400 });
  assert.throws(() => driverWhere(undefined));
  assert.equal(driverWhere('org-A', { q: 'A%_B' }).OR[0].name.contains, 'A\\%\\_B');
  assert.deepEqual(availableVehicleWhere('org-A'), {
    organizationId: 'org-A',
    status: 'AVAILABLE',
    vehicleAssignments: { none: { endedAt: null } },
  });
});
test('assignment requires available driver, valid recorded license, available unassigned vehicle', () => {
  const driver = {
    status: 'AVAILABLE',
    vehicleAssignments: [],
    licenseExpiresAt: new Date('2030-01-01'),
  };
  const vehicle = { status: 'AVAILABLE' },
    now = new Date('2029-01-01');
  assert.doesNotThrow(() => assertAssignable(driver, vehicle, null, now));
  assert.throws(() => assertAssignable(driver, null, null, now), { status: 404 });
  assert.throws(() => assertAssignable({ ...driver, status: 'ON_LEAVE' }, vehicle, null, now), {
    code: 'DRIVER_UNAVAILABLE',
  });
  assert.throws(() => assertAssignable({ ...driver, vehicleAssignments: [{}] }, vehicle, null, now), {
    code: 'DRIVER_ASSIGNED',
  });
  assert.throws(() => assertAssignable(driver, vehicle, { id: 'assignment' }, now), {
    code: 'VEHICLE_ASSIGNED',
  });
  assert.throws(() => assertAssignable(driver, { status: 'MAINTENANCE' }, null, now), {
    code: 'VEHICLE_UNAVAILABLE',
  });
  assert.throws(
    () => assertAssignable({ ...driver, licenseExpiresAt: new Date('2028-01-01') }, vehicle, null, now),
    { code: 'LICENSE_EXPIRED' },
  );
  assert.equal(licenseExpired(new Date('2029-01-01'), now), false);
});
test('repository uses composite driver and vehicle keys', async () => {
  const calls = [];
  const db = {
    driver: {
      findUnique: async (args) => {
        calls.push(args);
      },
    },
    vehicle: {
      findUnique: async (args) => {
        calls.push(args);
      },
    },
  };
  const repo = driverRepository(db);
  await repo.get('org-A', 'd1');
  await repo.vehicle('org-A', 'v1');
  assert.deepEqual(
    calls.map((x) => x.where),
    [
      { organizationId_id: { organizationId: 'org-A', id: 'd1' } },
      { organizationId_id: { organizationId: 'org-A', id: 'v1' } },
    ],
  );
});
test('assignment writes status and audit in one serializable transaction', async () => {
  const calls = [];
  const driver = { id: 'd1', status: 'AVAILABLE', vehicleAssignments: [] };
  const vehicle = { id: 'v1', status: 'AVAILABLE' };
  const tx = {
    driver: {
      findUnique: async () => driver,
      update: async (args) => {
        calls.push(args);
        return { ...driver, status: 'ON_DUTY', vehicleAssignments: [{ id: 'a1', vehicle }] };
      },
    },
    vehicle: { findUnique: async () => vehicle },
    vehicleAssignment: {
      findFirst: async () => null,
      create: async (args) => {
        calls.push(args);
        return { id: 'a1', vehicle };
      },
    },
    auditLog: {
      create: async (args) => {
        calls.push(args);
      },
    },
  };
  const service = createDriverService({
    $transaction: async (fn, opts) => {
      assert.equal(opts.isolationLevel, 'Serializable');
      return fn(tx);
    },
  });
  const row = await service.assign('org-A', 'm1', 'd1', 'v1');
  assert.equal(row.status, 'ON_DUTY');
  assert.equal(row.currentAssignment.id, 'a1');
  assert.deepEqual(calls[0].data, { organizationId: 'org-A', driverId: 'd1', vehicleId: 'v1' });
  assert.equal(calls[1].data.status, 'ON_DUTY');
  assert.equal(calls[2].data.action, 'ASSIGN_VEHICLE');
  assert.equal(calls[2].data.actorId, 'm1');
});
test('retries serialization conflicts and maps assignment uniqueness errors', async () => {
  let attempts = 0;
  const service = createDriverService({
    $transaction: async () => {
      attempts++;
      throw { code: 'P2034' };
    },
  });
  await assert.rejects(service.create('org-A', 'm1', {}), { code: 'CONCURRENT_CHANGE' });
  assert.equal(attempts, 3);
  assert.equal(driverError({ code: 'P2002' }, true).code, 'ASSIGNMENT_CONFLICT');
  assert.equal(driverError({ code: 'P2002' }).code, 'DUPLICATE_LICENSE');
});
