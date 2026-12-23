import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRecord,
  validateFilters,
  validateTransition,
  createMaintenance,
  version,
} from '../../src/services/maintenanceService.js';
const org = '11111111-1111-1111-1111-111111111111',
  vehicleId = '22222222-2222-2222-2222-222222222222',
  id = '33333333-3333-3333-3333-333333333333',
  scheduledAt = '2026-01-01T00:00:00.000Z',
  now = new Date('2026-01-02T00:00:00.000Z');
const body = { vehicleId, description: 'Oil change', scheduledAt, cost: '3500.50' };
test('validates schedule, cost, filters and rejects tenant, status and privilege injection', () => {
  assert.equal(validateRecord(body).cost, '3500.50');
  for (const patch of [
    { organizationId: org },
    { currency: 'USD' },
    { status: 'COMPLETED' },
    { description: 'a' },
    { cost: '-1' },
    { cost: '1.001' },
    { cost: 7 },
    { scheduledAt: '2026-01-01' },
    { vehicleId: 'bad' },
  ])
    assert.throws(() => validateRecord({ ...body, ...patch }), { code: 'VALIDATION_ERROR' });
  assert.equal(validateRecord({ ...body, cost: null }).cost, null);
  assert.deepEqual(validateFilters({ page: '2', status: 'OVERDUE', vehicleId }), {
    page: 2,
    status: 'OVERDUE',
    vehicleId,
  });
  assert.throws(() => validateFilters({ organizationId: org }));
  assert.throws(() => validateTransition({ status: 'SCHEDULED', version: 'a'.repeat(64) }));
});
test('tenant scoped lifecycle, duplicate and stale protections; completion is recorded, not vehicle status', async () => {
  let row = null,
    events = [],
    exists = true;
  const scoped = (w) => assert.equal(w.organizationId, org);
  const tx = {
    vehicle: {
      findFirst: async ({ where }) => {
        scoped(where);
        return exists ? { id: vehicleId } : null;
      },
    },
    maintenanceRecord: {
      findFirst: async ({ where }) => {
        scoped(where);
        if (where.id === id) return row;
        if (where.id?.not === id) return null;
        return row && ['SCHEDULED', 'IN_PROGRESS'].includes(row.status) ? row : null;
      },
      create: async ({ data }) => {
        scoped(data);
        row = {
          id,
          ...data,
          createdAt: now,
          completedAt: null,
          vehicle: { id: vehicleId, name: 'Truck', registrationNumber: 'FM-TEST', status: 'AVAILABLE' },
        };
        return row;
      },
      update: async ({ where, data }) => {
        assert.deepEqual(where.organizationId_id, { organizationId: org, id });
        row = { ...row, ...data };
        return row;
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
  const svc = createMaintenance(
    {
      $transaction: async (fn, opts) => {
        assert.equal(opts.isolationLevel, 'Serializable');
        return fn(tx);
      },
    },
    () => now,
  );
  exists = false;
  await assert.rejects(svc.create(org, 'member', validateRecord(body)), { status: 404 });
  exists = true;
  const first = await svc.create(org, 'member', validateRecord(body));
  assert.equal(first.status, 'SCHEDULED');
  await assert.rejects(svc.create(org, 'member', validateRecord(body)), {
    code: 'DUPLICATE_MAINTENANCE',
  });
  await assert.rejects(
    svc.transition(org, 'member', id, { status: 'COMPLETED', version: first.version }),
    { code: 'INVALID_STATUS' },
  );
  const edited = await svc.update(
    org,
    'member',
    id,
    validateRecord(
      { description: 'Oil and filter', scheduledAt, cost: '4000', version: first.version },
      true,
    ),
  );
  assert.notEqual(first.version, edited.version);
  await assert.rejects(
    svc.transition(org, 'member', id, { status: 'IN_PROGRESS', version: first.version }),
    { code: 'STALE_RECORD' },
  );
  const started = await svc.transition(org, 'member', id, {
    status: 'IN_PROGRESS',
    version: edited.version,
  });
  const done = await svc.transition(org, 'member', id, {
    status: 'COMPLETED',
    version: started.version,
  });
  assert.equal(done.completedAt, now.toISOString());
  assert.equal(done.vehicle.status, 'AVAILABLE');
  await assert.rejects(
    svc.transition(org, 'member', id, { status: 'CANCELLED', version: done.version }),
    { code: 'INVALID_STATUS' },
  );
  row.currency = 'USD';
  await assert.rejects(
    svc.update(
      org,
      'member',
      id,
      validateRecord({ description: 'Updated', scheduledAt, cost: '4000', version: version(row) }, true),
    ),
    { code: 'CURRENCY_READ_ONLY' },
  );
  assert.equal(events.length, 4);
  assert.equal(events.at(-1).metadata.after.status, 'COMPLETED');
});
test('list separates selected status from vehicle overview, completed costs and overdue window', async () => {
  const tx = {
    maintenanceRecord: {
      findMany: async ({ where, take }) => {
        assert.equal(where.organizationId, org);
        assert.equal(where.status, 'COMPLETED');
        assert.equal(take, 21);
        return [];
      },
      count: async ({ where }) => {
        assert.equal(where.organizationId, org);
        return where.scheduledAt?.lt ? 2 : where.scheduledAt?.gte ? 1 : 3;
      },
      groupBy: async ({ by, where }) => {
        assert.equal(where.organizationId, org);
        return by[0] === 'status'
          ? [{ status: 'SCHEDULED', _count: { _all: 2 } }]
          : [{ currency: 'INR', _count: { _all: 1 }, _sum: { cost: '4000' } }];
      },
    },
  };
  const svc = createMaintenance(
    {
      $transaction: async (fn, opts) => {
        assert.equal(opts.isolationLevel, 'RepeatableRead');
        return fn(tx);
      },
    },
    () => now,
  );
  const result = await svc.list(org, { page: 1, status: 'COMPLETED', vehicleId });
  assert.equal(result.counts.SCHEDULED, 2);
  assert.equal(result.overdue, 2);
  assert.equal(result.upcoming, 1);
  assert.equal(result.costs[0].totalCost, '4000');
});
