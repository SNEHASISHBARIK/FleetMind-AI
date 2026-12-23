import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateFilters,
  makePeriod,
  statusMap,
  summarizeDays,
  routeEstimate,
  createFleetAnalytics,
  STATUSES,
} from '../../src/services/fleetAnalyticsService.js';
const now = new Date('2026-12-20T04:00:00Z'),
  org = '00000000-0000-4000-8000-000000000001';
test('strict filters reject injected organization, unsupported period, status and page', () => {
  assert.deepEqual(validateFilters({}), { days: 30, page: 1, status: 'ALL' });
  assert.deepEqual(validateFilters({ days: '7', page: '2', status: 'MAINTENANCE' }, true), {
    days: 7,
    page: 2,
    status: 'MAINTENANCE',
  });
  for (const q of [
    { days: '0' },
    { days: ['7'] },
    { organizationId: 'foreign' },
    { page: '2' },
    { status: 'ALL' },
  ])
    assert.throws(() => validateFilters(q), { status: 400 });
  for (const q of [{ page: '0' }, { status: 'BAD' }, { page: '1.5' }, { page: ['2'] }])
    assert.throws(() => validateFilters(q, true), { status: 400 });
});
test('UTC calendar period includes today and fills absent days', () => {
  const p = makePeriod(7, now);
  assert.equal(p.start.toISOString(), '2026-12-14T00:00:00.000Z');
  assert.equal(p.dayKeys.length, 7);
  assert.equal(p.dayKeys.at(-1), '2026-12-20');
  const r = summarizeDays(p, [
    { day: '2026-12-18', created: 3n, delivered: 4n, eligible: 3n, onTime: 2n },
  ]);
  assert.equal(r.onTimeRate, 66.7);
  assert.equal(r.late, 1);
  assert.equal(r.missingDeadline, 1);
  assert.equal(r.days[0].created, 0);
  assert.doesNotThrow(() => JSON.stringify(r));
  assert.equal(summarizeDays(p, []).onTimeRate, null);
});
test('status counts are stable and do not invent records', () => {
  assert.deepEqual(statusMap([{ status: 'AVAILABLE', _count: { _all: 2 } }], STATUSES.vehicles), {
    AVAILABLE: 2,
    IN_TRANSIT: 0,
    MAINTENANCE: 0,
    INACTIVE: 0,
  });
});
test('route estimate accepts trusted stored estimate fields without geometry', () => {
  const r = routeEstimate({
    id: 'r',
    name: 'Route',
    status: 'PLANNED',
    geometry: {
      properties: {
        planner: 'fleetmind-v1',
        currency: 'INR',
        fuelCost: 200,
        fuelLitres: 4,
        source: 'ROAD',
      },
    },
    distanceKm: '80',
    durationMinutes: 60,
  });
  assert.equal(r.distanceKm, 80);
  assert.equal(r.fuelCostInr, 200);
  assert.equal(r.fuelLitres, 4);
  assert.ok(!('geometry' in r));
  assert.equal(
    routeEstimate({ geometry: { properties: { currency: 'USD', fuelCost: 10 } } }).fuelCostInr,
    null,
  );
  assert.equal(routeEstimate(null), null);
});
test('summary scopes every query, uses bound organization and period values, keeps currency totals separate', async () => {
  const seen = [];
  const scope = (q) => {
    assert.equal(q.where.organizationId, org);
    seen.push(q);
  };
  const model = {
    groupBy: async (q) => {
      scope(q);
      return [];
    },
    count: async (q) => {
      scope(q);
      return 0;
    },
    aggregate: async (q) => {
      scope(q);
      return { _count: { _all: 0 }, _sum: { litres: null } };
    },
    findMany: async (q) => {
      scope(q);
      return [];
    },
    findFirst: async (q) => {
      scope(q);
      return null;
    },
  };
  const tx = {
    vehicle: model,
    driver: model,
    shipment: model,
    vehicleAssignment: model,
    maintenanceRecord: model,
    routePlan: model,
    fuelRecord: model,
    expense: {
      groupBy: async (q) => {
        scope(q);
        return [
          { currency: 'INR', _count: { _all: 1 }, _sum: { amount: '200' } },
          { currency: 'USD', _count: { _all: 1 }, _sum: { amount: '5' } },
        ];
      },
    },
    $queryRaw: async (strings, ...values) => {
      assert.equal(values.filter((v) => v === org).length, 2);
      assert.equal(values.filter((v) => v instanceof Date).length, 4);
      assert.ok(strings.join('?').includes('"deliveredAt"<="scheduledDeliveryAt"'));
      return [{ day: '2026-12-20', created: 2n, delivered: 1n, eligible: 1n, onTime: 1n }];
    },
  };
  const svc = createFleetAnalytics(
    {
      $transaction: async (fn, opts) => {
        assert.equal(opts.isolationLevel, 'RepeatableRead');
        return fn(tx);
      },
    },
    () => now,
  );
  const s = await svc.summary(org, { days: 7 });
  assert.ok(seen.length >= 14);
  assert.equal(s.delivery.onTimeRate, 100);
  assert.equal(s.fuel.litres, null);
  assert.deepEqual(
    s.expenses.map((e) => [e.currency, e.amount]),
    [
      ['INR', 200],
      ['USD', 5],
    ],
  );
  assert.equal(s.current.totalVehicles, 0);
});
test('fleet table scope, status, bounded pagination, current versus period metrics', async () => {
  const id = 'v1';
  let grouped = 0;
  const row = {
    id,
    registrationNumber: 'FM-1',
    name: 'Truck',
    vehicleType: 'TRUCK',
    status: 'AVAILABLE',
    odometerKm: '500',
    vehicleAssignments: [{ driver: { name: 'Test driver' } }],
  };
  const tx = {
    vehicle: {
      findMany: async (q) => {
        assert.equal(q.where.organizationId, org);
        assert.equal(q.where.status, 'AVAILABLE');
        assert.equal(q.take, 21);
        assert.equal(q.skip, 20);
        assert.equal(q.select.vehicleAssignments.where.organizationId, org);
        return [row];
      },
    },
    shipment: {
      groupBy: async (q) => {
        assert.equal(q.where.organizationId, org);
        assert.deepEqual(q.where.vehicleId.in, [id]);
        grouped++;
        if (q.where.status === 'DELIVERED') {
          assert.ok(q.where.deliveredAt.gte instanceof Date);
          return [{ vehicleId: id, _count: { _all: 2 } }];
        }
        assert.ok(!q.where.deliveredAt);
        return [{ vehicleId: id, _count: { _all: 1 } }];
      },
    },
    fuelRecord: {
      groupBy: async (q) => {
        assert.equal(q.where.organizationId, org);
        assert.ok(q.where.recordedAt.gte);
        return [];
      },
    },
    maintenanceRecord: {
      groupBy: async (q) => {
        assert.equal(q.where.organizationId, org);
        assert.equal(q.where.scheduledAt.lt, now);
        return [];
      },
    },
  };
  const svc = createFleetAnalytics({ $transaction: (fn) => fn(tx) }, () => now);
  const r = await svc.vehicles(org, { days: 7, page: 2, status: 'AVAILABLE' });
  assert.equal(grouped, 2);
  assert.equal(r.page, 2);
  assert.equal(r.hasNext, false);
  assert.equal(r.items[0].assignedDriver, 'Test driver');
  assert.equal(r.items[0].delivered, 2);
  assert.equal(r.items[0].openShipments, 1);
  assert.equal(r.items[0].fuelLitres, null);
  assert.equal(r.items[0].odometerKm, 500);
});
