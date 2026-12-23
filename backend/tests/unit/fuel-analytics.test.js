import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateFuel,
  validateFilters,
  validateSearch,
  validateDelete,
  createFuelAnalytics,
  version,
} from '../../src/services/fuelAnalyticsService.js';
const org = '11111111-1111-1111-1111-111111111111',
  vehicleId = '22222222-2222-2222-2222-222222222222',
  id = '33333333-3333-3333-3333-333333333333',
  date = '2026-01-01T00:00:00.000Z',
  now = new Date('2026-01-02T00:00:00.000Z');
const body = {
  vehicleId,
  litres: '50.125',
  totalCost: '4750.50',
  odometerKm: '15000',
  recordedAt: date,
};
test('validates exact decimals, timestamps, filters and prevents tenant or currency injection', () => {
  assert.equal(validateFuel(body, false, now).litres, '50.125');
  for (const patch of [
    { organizationId: org },
    { currency: 'USD' },
    { litres: '0' },
    { litres: '1.0001' },
    { litres: 1 },
    { totalCost: '-1' },
    { totalCost: '1e5' },
    { odometerKm: '1.001' },
    { vehicleId: 'bad' },
    { recordedAt: '2026-02-01T00:00:00.000Z' },
    { recordedAt: '2026-01-01' },
  ])
    assert.throws(() => validateFuel({ ...body, ...patch }, false, now), { code: 'VALIDATION_ERROR' });
  assert.equal(validateFuel({ ...body, odometerKm: null, totalCost: '0' }, false, now).odometerKm, null);
  assert.deepEqual(validateFilters({ days: '7', page: '2', vehicleId }), {
    days: 7,
    page: 2,
    vehicleId,
  });
  for (const q of [{ organizationId: org }, { days: '8' }, { page: '0' }, { vehicleId: 'abc' }])
    assert.throws(() => validateFilters(q), { code: 'VALIDATION_ERROR' });
  assert.equal(validateSearch({ q: ' ABC ' }), 'ABC');
  assert.throws(() => validateSearch({ q: [] }));
  assert.throws(() => validateDelete({ version: 'bad' }));
});
test('atomic scoped create/update/delete and stale version rejection', async () => {
  let existing = null,
    events = [],
    calls = 0;
  const scoped = (w) => assert.equal(w.organizationId, org);
  const row = {
    ...validateFuel(body, false, now),
    id,
    currency: 'INR',
    vehicle: { id: vehicleId, registrationNumber: 'TEST', name: 'Truck' },
  };
  let vehicleExists = true;
  const tx = {
    vehicle: {
      findFirst: async ({ where }) => {
        scoped(where);
        return vehicleExists ? { id: vehicleId } : null;
      },
    },
    fuelRecord: {
      findFirst: async ({ where }) => {
        scoped(where);
        return where.id === id ? existing : null;
      },
      create: async ({ data }) => {
        scoped(data);
        existing = { ...row, ...data };
        return existing;
      },
      update: async ({ where, data }) => {
        assert.deepEqual(where.organizationId_id, { organizationId: org, id });
        existing = { ...existing, ...data };
        return existing;
      },
      delete: async ({ where }) => {
        assert.deepEqual(where.organizationId_id, { organizationId: org, id });
        existing = null;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        scoped(data);
        assert.equal(data.actorId, 'member');
        events.push(data);
      },
    },
  };
  const db = {
    $transaction: async (fn, opts) => {
      assert.equal(opts.isolationLevel, 'Serializable');
      calls++;
      return fn(tx);
    },
  };
  const svc = createFuelAnalytics(db, () => now);
  vehicleExists = false;
  await assert.rejects(svc.save(org, 'member', validateFuel(body, false, now)), { status: 404 });
  vehicleExists = true;
  const first = await svc.save(org, 'member', validateFuel(body, false, now));
  assert.equal(first.litres, '50.125');
  assert.equal(events[0].action, 'FUEL_RECORD_CREATED');
  const second = await svc.save(
    org,
    'member',
    validateFuel({ ...body, litres: '55', version: first.version }, true, now),
    id,
  );
  assert.notEqual(first.version, second.version);
  await assert.rejects(svc.remove(org, 'member', id, first.version), { code: 'STALE_RECORD' });
  existing.currency = 'USD';
  await assert.rejects(svc.remove(org, 'member', id, version(existing)), { code: 'CURRENCY_READ_ONLY' });
  existing.currency = 'INR';
  await svc.remove(org, 'member', id, second.version);
  assert.equal(existing, null);
  assert.equal(events.length, 3);
  assert.equal(events[2].action, 'FUEL_RECORD_DELETED');
  assert.equal(calls, 6);
});
test('serialization conflicts are retried and scoped options search is bounded', async () => {
  let attempts = 0;
  const svc = createFuelAnalytics({
    $transaction: async () => {
      attempts++;
      throw { code: 'P2034' };
    },
    vehicle: {
      findMany: async ({ where, take }) => {
        assert.equal(where.organizationId, org);
        assert.equal(take, 101);
        assert.equal(where.OR[0].registrationNumber.contains, 'TEST');
        return [];
      },
    },
  });
  await assert.rejects(svc.save(org, 'member', validateFuel(body, false, now)), {
    code: 'CONCURRENT_CHANGE',
  });
  assert.equal(attempts, 3);
  assert.deepEqual(await svc.options(org, 'TEST'), { items: [], more: false });
});
