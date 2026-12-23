import test from 'node:test';
import assert from 'node:assert/strict';
import {
  routeFor,
  progressAt,
  nextLocation,
  shipmentId,
  noBody,
  historyLimit,
} from '../../src/validators/trackingValidator.js';
import { assertTrackable, createTrackingService } from '../../src/services/trackingServiceCore.js';
test('passenger journey to Bhadrak has usable simulation coordinates', () => {
  const route = routeFor('Jharsuguda', 'BHADRAK');
  assert.ok(route);
  assert.deepEqual(route.end, [86.5, 21.0667]);
  assert.ok(routeFor('Puri', 'jharsaguda'));
  assert.equal(routeFor('unknown place', 'Bhadrak'), null);
});
import {
  savedPath,
  savedLocation,
  routeProgress,
  startFields,
  BINDING,
} from '../../src/services/trackingPath.js';
import { trackingRepository } from '../../src/repositories/trackingRepository.js';
test('simulated routes support aliases, reject unknown and identical locations, and converge', () => {
  const route = routeFor('Bhubaneswar', 'Cuttack');
  assert.ok(route);
  assert.equal(routeFor('Bhubaneswar', 'bbsr'), null);
  assert.equal(routeFor('Mumbai', 'Cuttack'), null);
  let point = null;
  for (let i = 0; i < 21; i++) point = nextLocation(route, point);
  assert.equal(point.complete, true);
  assert.equal(point.speedKph, '0.00');
  assert.ok(progressAt(route, point) > 0.9999);
});
test('tracking input rejects arbitrary location, tenant and invalid limits', () => {
  assert.throws(() => noBody({ organizationId: 'x' }), { status: 400 });
  assert.throws(() => noBody({ latitude: 1 }), { status: 400 });
  assert.throws(() => shipmentId('wrong'), { status: 400 });
  assert.throws(() => historyLimit({ limit: '1000' }), { status: 400 });
  assert.equal(historyLimit({ limit: '30' }), 30);
});
test('simulation demands in-transit shipment and active driver-vehicle assignment', () => {
  const s = {
    status: 'IN_TRANSIT',
    vehicleId: 'v',
    driverId: 'd',
    vehicle: { status: 'IN_TRANSIT' },
    driver: { status: 'ON_DUTY' },
    origin: 'Bhubaneswar',
    destination: 'Puri',
  };
  assert.ok(assertTrackable(s, {}));
  assert.throws(() => assertTrackable({ ...s, status: 'DELAYED' }, {}), {
    code: 'SHIPMENT_NOT_IN_TRANSIT',
  });
  assert.throws(() => assertTrackable(s, null), { code: 'SHIPMENT_NOT_IN_TRANSIT' });
  assert.throws(() => assertTrackable({ ...s, destination: 'Unsupported' }, {}), {
    code: 'UNSUPPORTED_ROUTE',
  });
});
test('repository scopes history to trusted tenant, shipment and simulated provenance', async () => {
  let where;
  const repo = trackingRepository({
    trackingEvent: {
      findMany: async (args) => {
        where = args.where;
        return [];
      },
    },
  });
  await repo.history('org-a', 's1', 10);
  assert.deepEqual(where, { organizationId: 'org-a', shipmentId: 's1', source: 'SIMULATED' });
  assert.throws(() => repo.history('', 's1', 10));
});
const row = {
  id: 's1',
  status: 'IN_TRANSIT',
  vehicleId: 'v',
  driverId: 'd',
  vehicle: { status: 'IN_TRANSIT' },
  driver: { status: 'ON_DUTY' },
  origin: 'bhubenswer',
  destination: 'Jharsuguda',
};
const base = routeFor(row.origin, row.destination);
const makePlan = (id = 'p1') => ({
  id,
  shipmentId: row.id,
  vehicleId: 'v',
  status: 'PLANNED',
  name: 'Via Angul',
  distanceKm: '300',
  durationMinutes: 400,
  geometry: {
    type: 'LineString',
    coordinates: [base.start, [85.101, 20.84], [83.97, 21.47], base.end],
    properties: {
      planner: 'fleetmind-v1',
      source: 'WAYPOINT_ESTIMATE',
      stops: ['Bhubaneswar', 'Angul', 'Sambalpur', 'Jharsuguda'],
    },
  },
});
function fixture() {
  const plans = [makePlan(), makePlan('p2')],
    events = [],
    shipment = { ...row };
  let authorized = true;
  const db = {
    shipment: {
      findUnique: async ({ where }) =>
        where.organizationId_id.organizationId === 'org-a' && where.organizationId_id.id === row.id
          ? { ...shipment }
          : null,
    },
    vehicleAssignment: { findFirst: async () => ({ id: 'a' }) },
    routePlan: {
      findMany: async ({ where }) =>
        where.organizationId !== 'org-a'
          ? []
          : plans.filter(
              (p) =>
                p.shipmentId === where.shipmentId &&
                (!where.geometry || p.geometry.properties.trackingBinding === BINDING) &&
                (!where.status || where.status.in.includes(p.status)),
            ),
      findFirst: async ({ where }) =>
        where.organizationId === 'org-a'
          ? plans.find((p) => p.id === where.id && p.shipmentId === where.shipmentId) || null
          : null,
      updateMany: async ({ where, data }) => {
        const p = plans.find(
          (p) =>
            p.id === where.id &&
            p.shipmentId === where.shipmentId &&
            where.organizationId === 'org-a' &&
            where.status.in.includes(p.status),
        );
        if (!p) return { count: 0 };
        Object.assign(p, data);
        return { count: 1 };
      },
    },
    trackingEvent: {
      findFirst: async () => events.at(-1) || null,
      count: async () => events.length,
      create: async (args) => {
        const e = { ...args.data, id: String(events.length + 1) };
        events.push(e);
        return e;
      },
    },
  };
  db.$transaction = async (fn) => fn(db);
  return {
    db,
    plans,
    events,
    shipment,
    service: () => createTrackingService(db, { authorize: async () => authorized }),
    revoke: () => {
      authorized = false;
    },
  };
}
test('saved geometry follows curved path with precise start/end, not a straight interpolation', () => {
  const path = savedPath(row, makePlan()),
    half = savedLocation(path, 10);
  assert.deepEqual(
    [Number(savedLocation(path, 0).longitude), Number(savedLocation(path, 0).latitude)],
    base.start,
  );
  assert.deepEqual(
    [Number(savedLocation(path, 20).longitude), Number(savedLocation(path, 20).latitude)],
    base.end,
  );
  assert.ok(Math.abs(Number(half.latitude) - (base.start[1] + base.end[1]) / 2) > 0.01);
  assert.equal(savedLocation(path, 20).complete, true);
  assert.equal(routeProgress(11), 0.5);
  assert.throws(() => savedPath(row, { ...makePlan(), vehicleId: 'other' }), {
    code: 'INVALID_TRACKING_ROUTE',
  });
  const unrelated = makePlan();
  unrelated.geometry.coordinates[0] = [0, 0];
  assert.throws(() => savedPath(row, unrelated), { code: 'INVALID_TRACKING_ROUTE' });
  assert.throws(() => startFields({ latitude: 1 }), { status: 400 });
  assert.throws(() => startFields({ routePlanId: 'bad' }), { status: 400 });
});
test('legacy direct simulation saves provenance and stops after status changes or session revocation', async () => {
  const f = fixture(),
    s = f.service();
  await s.start('org-a', 's1', {});
  await s.tick();
  await s.tick();
  assert.equal(f.events.length, 3);
  assert.equal(f.events[0].source, 'SIMULATED');
  assert.equal(f.events[0].shipmentId, 's1');
  assert.equal(f.events[0].organizationId, 'org-a');
  f.shipment.status = 'DELAYED';
  await s.tick();
  assert.equal(f.events.length, 3);
  assert.equal((await s.state('org-a', 's1')).running, false);
  f.shipment.status = 'IN_TRANSIT';
  await assert.rejects(s.start('org-a', 's1', {}, { routePlanId: 'p1' }), { status: 409 });
  await s.start('org-a', 's1', {});
  f.revoke();
  await s.tick();
  assert.equal(f.events.length, 3);
  assert.equal((await s.state('org-a', 's1')).running, false);
  s.stop();
});
test('saved route locks at first point, persists across service restart and finishes without marking delivered', async () => {
  const f = fixture(),
    s = f.service();
  assert.equal((await s.options('org-a', 's1')).items.length, 2);
  await assert.rejects(s.options('org-b', 's1'), { status: 404 });
  await assert.rejects(s.start('org-a', 's1', {}, { routePlanId: 'wrong' }), { status: 404 });
  const started = await s.start('org-a', 's1', {}, { routePlanId: 'p1' });
  assert.equal(started.routePlanId, 'p1');
  assert.equal(started.progress, 0);
  assert.equal(f.events.length, 1);
  assert.equal(f.plans[0].geometry.properties.trackingBinding, BINDING);
  for (let i = 0; i < 10; i++) await s.tick();
  assert.equal((await s.state('org-a', 's1')).progress, 50);
  await s.pause('org-a', 's1');
  s.stop();
  const second = f.service();
  assert.equal((await second.state('org-a', 's1')).routePlanId, 'p1');
  assert.equal((await second.options('org-a', 's1')).locked, true);
  await assert.rejects(second.start('org-a', 's1', {}, { routePlanId: 'p2' }), { status: 409 });
  await second.start('org-a', 's1', {});
  for (let i = 0; i < 10; i++) await second.tick();
  assert.equal(f.events.length, 21);
  const done = await second.state('org-a', 's1');
  assert.equal(done.progress, 100);
  assert.equal(done.running, false);
  assert.equal(done.status, 'IN_TRANSIT');
  assert.equal(done.latest.speedKph, 0);
  second.stop();
});
test('cancelled bound route pauses without replacing history', async () => {
  const f = fixture(),
    s = f.service();
  await s.start('org-a', 's1', {}, { routePlanId: 'p1' });
  f.plans[0].status = 'CANCELLED';
  await s.tick();
  assert.equal(f.events.length, 1);
  const state = await s.state('org-a', 's1');
  assert.equal(state.running, false);
  assert.ok(state.routeError);
  assert.equal(state.routePlanId, 'p1');
  await assert.rejects(s.start('org-a', 's1', {}), { status: 409 });
  s.stop();
});
