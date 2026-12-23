import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateShipment,
  validateDispatch,
  validateStatus,
  validateQuery,
} from '../../src/validators/shipmentValidator.js';
import {
  shipmentWhere,
  optionsWhere,
  shipmentRepository,
} from '../../src/repositories/shipmentRepository.js';
import {
  assertDispatchable,
  assertTransition,
  createShipmentService,
  shipmentError,
} from '../../src/services/shipmentServiceCore.js';
import { createVehicleService } from '../../src/services/vehicleServiceCore.js';
const payload = {
  cargoDescription: 'Industrial supplies',
  customerName: 'Demo Customer',
  origin: 'Bhubaneswar',
  destination: 'Sambalpur',
  weightKg: '1200.25',
  scheduledDeliveryAt: '2030-01-01',
};
const assignmentId = '12345678-1234-1234-1234-123456789abc';
test('validates shipment details and rejects privilege or state injection', () => {
  const val = validateShipment(payload);
  assert.equal(val.weightKg, '1200.25');
  assert.equal(val.scheduledDeliveryAt.toISOString(), '2030-01-01T00:00:00.000Z');
  for (const extra of [
    { organizationId: 'other' },
    { status: 'DELIVERED' },
    { driverId: 'other' },
    { weightKg: '0' },
    { destination: 'bhubaneswar' },
    { scheduledDeliveryAt: '2030-02-30' },
  ]) {
    assert.throws(() => validateShipment({ ...payload, ...extra }), { status: 400 });
  }
  assert.deepEqual(validateDispatch({ assignmentId }), { assignmentId });
  assert.throws(() => validateDispatch({ assignmentId, vehicleId: 'injected' }), { status: 400 });
});
test('passenger trips require a whole count, a name and a date without freight fields', () => {
  const trip = {
    customerName: 'Lead Passenger',
    passengerCount: 3,
    origin: payload.origin,
    destination: payload.destination,
    scheduledDeliveryAt: payload.scheduledDeliveryAt,
  };
  assert.equal(validateShipment(trip).passengerCount, 3);
  for (const patch of [
    { passengerCount: 0 },
    { passengerCount: -1 },
    { passengerCount: 1.5 },
    { passengerCount: '3' },
    { passengerCount: 32768 },
    { passengerCount: null },
    { customerName: '   ' },
    { scheduledDeliveryAt: '2030-02-30' },
    { weightKg: '100' },
    { cargoDescription: 'Freight' },
  ])
    assert.throws(() => validateShipment({ ...trip, ...patch }), { status: 400 });
  const vehicle = optionsWhere('org-a', trip).vehicle;
  assert.equal(vehicle.passengerSeats.gte, 3);
  assert.equal(vehicle.capacityKg, undefined);
});
test('validates query, explicit delay/cancel reason and state progression', () => {
  assert.deepEqual(validateQuery({ status: 'ASSIGNED', page: '2', limit: '5' }), {
    page: 2,
    limit: 5,
    status: 'ASSIGNED',
  });
  assert.throws(() => validateQuery({ organizationId: 'a' }), { status: 400 });
  assert.throws(() => validateStatus({ status: 'DELAYED' }), { status: 400 });
  assert.deepEqual(validateStatus({ status: 'CANCELLED', note: 'Customer requested cancellation' }), {
    status: 'CANCELLED',
    note: 'Customer requested cancellation',
  });
  assert.doesNotThrow(() => assertTransition('ASSIGNED', 'IN_TRANSIT'));
  assert.doesNotThrow(() => assertTransition('DELAYED', 'DELIVERED'));
  assert.throws(() => assertTransition('PENDING', 'DELIVERED'), { code: 'INVALID_TRANSITION' });
  assert.throws(() => assertTransition('DELIVERED', 'CANCELLED'), { code: 'INVALID_TRANSITION' });
});
test('dispatch enforces capacity, active assignment, license and no active shipment', () => {
  const shipment = { status: 'PENDING', weightKg: '1000' };
  const pair = {
    endedAt: null,
    vehicle: { status: 'AVAILABLE', capacityKg: '2000' },
    driver: { status: 'ON_DUTY', licenseExpiresAt: null },
  };
  assert.doesNotThrow(() => assertDispatchable(shipment, pair, null));
  assert.throws(() => assertDispatchable(shipment, null, null), { status: 404 });
  assert.throws(() => assertDispatchable(shipment, pair, {}), { code: 'SHIPMENT_CONFLICT' });
  assert.throws(() => assertDispatchable({ ...shipment, weightKg: '3000' }, pair, null), {
    code: 'CAPACITY_EXCEEDED',
  });
  assert.throws(
    () =>
      assertDispatchable(
        shipment,
        { ...pair, driver: { status: 'ON_DUTY', licenseExpiresAt: new Date('2020-01-01') } },
        null,
      ),
    { code: 'LICENSE_EXPIRED' },
  );
});
test('repository builds tenant scoped keys and eligible fleet filters', async () => {
  const calls = [];
  const repo = shipmentRepository({
    shipment: { findUnique: async (args) => calls.push(args) },
    vehicleAssignment: { findUnique: async (args) => calls.push(args) },
  });
  await repo.get('org-a', 's1');
  await repo.pair('org-a', 'a1');
  assert.deepEqual(
    calls.map((x) => x.where),
    [
      { organizationId_id: { organizationId: 'org-a', id: 's1' } },
      { organizationId_id: { organizationId: 'org-a', id: 'a1' } },
    ],
  );
  assert.throws(() => shipmentWhere(undefined));
  const options = optionsWhere('org-a', { weightKg: '1000' });
  assert.equal(options.vehicle.capacityKg.gte, '1000');
  assert.deepEqual(options.vehicle.shipments.none.status.in, ['ASSIGNED', 'IN_TRANSIT', 'DELAYED']);
});
test('status transition updates shipment, vehicle, event and audit in one transaction', async () => {
  const calls = [];
  const existing = {
    id: 's1',
    status: 'ASSIGNED',
    vehicleId: 'v1',
    driverId: 'd1',
    weightKg: '1000',
    vehicle: { id: 'v1', status: 'AVAILABLE', capacityKg: '2000' },
  };
  const pair = {
    vehicle: { status: 'AVAILABLE', capacityKg: '2000' },
    driver: { status: 'ON_DUTY', licenseExpiresAt: null },
  };
  const tx = {
    shipment: {
      findUnique: async () => existing,
      update: async (args) => {
        calls.push(args.data);
        return { ...existing, ...args.data };
      },
    },
    vehicleAssignment: { findFirst: async () => pair },
    vehicle: {
      update: async (args) => {
        calls.push(args.data);
        return { id: 'v1' };
      },
    },
    shipmentEvent: { create: async (args) => calls.push(args.data) },
    auditLog: { create: async (args) => calls.push(args.data) },
  };
  const service = createShipmentService({
    $transaction: async (fn, opts) => {
      assert.equal(opts.isolationLevel, 'Serializable');
      return fn(tx);
    },
  });
  const row = await service.transition('org-a', 'member1', 's1', { status: 'IN_TRANSIT', note: '' });
  assert.equal(row.status, 'IN_TRANSIT');
  assert.equal(calls[0].status, 'IN_TRANSIT');
  assert.equal(calls[1].status, 'IN_TRANSIT');
  assert.equal(calls[2].shipmentId, 's1');
  assert.equal(calls[3].action, 'UPDATE_SHIPMENT_STATUS');
});
test('vehicle updates cannot bypass active shipment status or capacity', async () => {
  const row = { id: 'v1', status: 'AVAILABLE', capacityKg: '2000', odometerKm: '0' };
  const tx = {
    vehicle: { findUnique: async () => row },
    shipment: { findFirst: async () => ({ id: 's1' }) },
  };
  const service = createVehicleService({ $transaction: async (fn) => fn(tx) });
  await assert.rejects(service.update('org-a', 'm1', 'v1', { status: 'INACTIVE' }), {
    code: 'ACTIVE_SHIPMENT',
  });
  await assert.rejects(service.update('org-a', 'm1', 'v1', { capacityKg: '100' }), {
    code: 'ACTIVE_SHIPMENT',
  });
  assert.equal(shipmentError({ code: 'P2002' }).code, 'SHIPMENT_CONFLICT');
});
