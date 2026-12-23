import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateVehicle,
  validateVehicleQuery,
  vehicleId,
} from '../../src/validators/vehicleValidator.js';
import { vehicleWhere, vehicleRepository } from '../../src/repositories/vehicleRepository.js';
import { createVehicleService, vehicleError } from '../../src/services/vehicleServiceCore.js';

const input = {
  registrationNumber: ' od-02-ab-1234 ',
  name: 'Demo Truck',
  vehicleType: 'TRUCK',
  capacityKg: '5000.25',
  odometerKm: 400,
};

test('normalizes registration, decimals and vehicle defaults', () => {
  assert.deepEqual(validateVehicle(input), {
    registrationNumber: 'OD-02-AB-1234',
    name: 'Demo Truck',
    vehicleType: 'TRUCK',
    status: 'AVAILABLE',
    capacityKg: '5000.25',
    odometerKm: '400',
  });
  assert.deepEqual(validateVehicle({ status: 'INACTIVE' }, { partial: true }), { status: 'INACTIVE' });
  assert.deepEqual(validateVehicle({ capacityKg: null }, { partial: true }), { capacityKg: null });
});

test('rejects invalid data and tenant or ID mass assignment', () => {
  for (const extra of [
    { organizationId: 'other' },
    { id: 'false-id' },
    { status: 'Active' },
    { odometerKm: -1 },
    { capacityKg: '1.234' },
    { vehicleType: 'UNKNOWN' },
    { registrationNumber: '!!' },
  ]) {
    assert.throws(() => validateVehicle({ ...input, ...extra }), { status: 400 });
  }
  assert.throws(() => validateVehicle({}, { partial: true }), { status: 400 });
  assert.throws(() => vehicleId('1'), { status: 400 });
  assert.equal(
    vehicleId('12345678-1234-1234-1234-123456789abc'),
    '12345678-1234-1234-1234-123456789abc',
  );
});

test('validates pagination and status filters; rejects injected query fields', () => {
  assert.deepEqual(validateVehicleQuery({ q: ' Truck ', status: 'AVAILABLE', page: '2', limit: '5' }), {
    page: 2,
    limit: 5,
    q: 'Truck',
    status: 'AVAILABLE',
  });
  for (const query of [
    { page: '0' },
    { limit: '101' },
    { status: 'BOGUS' },
    { organizationId: 'other' },
    { q: ['x'] },
  ]) {
    assert.throws(() => validateVehicleQuery(query), { status: 400 });
  }
  assert.throws(() => vehicleWhere(undefined));
  const where = vehicleWhere('org-A', { q: 'A%_B', status: 'AVAILABLE' });
  assert.equal(where.organizationId, 'org-A');
  assert.equal(where.status, 'AVAILABLE');
  assert.equal(where.OR[0].registrationNumber.contains, 'A\\%\\_B');
});

test('repository uses composite tenant/vehicle key for read, update and delete', async () => {
  const calls = [];
  const db = {
    vehicle: Object.fromEntries(
      ['findUnique', 'update', 'delete'].map((method) => [
        method,
        async (args) => {
          calls.push(args);
          return {};
        },
      ]),
    ),
  };
  const repo = vehicleRepository(db);
  await repo.get('org-A', 'v1');
  await repo.update('org-A', 'v1', { status: 'INACTIVE' });
  await repo.remove('org-A', 'v1');
  for (const args of calls)
    assert.deepEqual(args.where, { organizationId_id: { organizationId: 'org-A', id: 'v1' } });
});

test('creation and audit log use the same transaction and trusted membership', async () => {
  const calls = [];
  const row = { id: 'v1', ...validateVehicle(input), vehicleAssignments: [] };
  const tx = {
    vehicle: {
      create: async (args) => {
        calls.push(args);
        return row;
      },
    },
    auditLog: {
      create: async (args) => {
        calls.push(args);
      },
    },
  };
  const service = createVehicleService({ $transaction: async (work) => work(tx) });
  const result = await service.create('org-A', 'member-A', validateVehicle(input));
  assert.equal(result.id, 'v1');
  assert.equal(result.assignedDriver, null);
  assert.equal(calls[0].data.organizationId, 'org-A');
  assert.equal(calls[1].data.organizationId, 'org-A');
  assert.equal(calls[1].data.actorId, 'member-A');
  assert.equal(calls[1].data.action, 'CREATE_VEHICLE');
  assert.equal(calls[1].data.resourceId, 'v1');
});

test('handles duplicate registrations, missing vehicles and blocked deletes', () => {
  assert.equal(vehicleError({ code: 'P2002' }).status, 409);
  assert.equal(vehicleError({ code: 'P2025' }).status, 404);
  assert.equal(vehicleError({ code: 'P2003' }).code, 'VEHICLE_IN_USE');
});
