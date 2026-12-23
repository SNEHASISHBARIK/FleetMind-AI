import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, validatePage } from '../../src/validators/routeValidator.js';
import {
  calculateOptions,
  haversine,
  mapboxRoutes,
  cityScenarios,
} from '../../src/services/routePlanner.js';
import { routeRepository } from '../../src/repositories/routeRepository.js';
test('existing Bhadrak trip and Jharsuguda spelling can be planned', async () => {
  const scenarios = cityScenarios('jharsuguda', 'bhadrak');
  assert.equal(scenarios[0][0].name, 'Jharsuguda');
  assert.equal(scenarios[0].at(-1).name, 'Bhadrak');
  assert.equal(cityScenarios('puri', 'jharsaguda')[0].at(-1).name, 'Jharsuguda');
});
import { createRouteService } from '../../src/services/routeServiceCore.js';
const id = '12345678-1234-1234-1234-123456789abc';
const row = {
  id,
  organizationId: 'org',
  origin: 'Bhubaneswar',
  destination: 'Cuttack',
  status: 'PENDING',
  vehicleId: null,
};
const input = {
  shipmentId: id,
  economy: 4,
  fuelPrice: 95,
  speed: 45,
  objective: 'FASTEST',
  mode: 'ESTIMATE',
};
test('rejects unauthorized fields, invalid assumptions, and invalid pages', () => {
  assert.deepEqual(validatePlan(input), input);
  for (const data of [
    { organizationId: 'other' },
    { fuelPrice: 0 },
    { economy: Infinity },
    { speed: 121 },
    { objective: 'AI' },
    { optionId: 'a' },
  ])
    assert.throws(() => validatePlan({ ...input, ...data }), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validatePage({ page: '0' }), { code: 'VALIDATION_ERROR' });
});
test('offline route compares direct baseline and two distinct city-stop estimates with stable identity', async () => {
  const r = await calculateOptions(row, input);
  assert.equal(r.options.length, 3);
  assert.equal(new Set(r.options.map((x) => x.id)).size, 3);
  assert.ok(
    r.options
      .slice(1)
      .every(
        (x) => x.source === 'WAYPOINT_ESTIMATE' && x.stops.length === 3 && x.coordinates.length === 3,
      ),
  );
  const o = r.options[0];
  assert.equal(o.source, 'STRAIGHT_LINE_ESTIMATE');
  assert.ok(o.distanceKm > 15 && o.distanceKm < 25);
  assert.equal(o.fuelCost, Math.round((o.distanceKm / 4) * 95 * 100) / 100);
  assert.equal(o.fuelLitres, Math.round((o.distanceKm / 4) * 100) / 100);
  assert.equal(o.id, r.recommendedId);
  assert.equal((await calculateOptions(row, { ...input, optionId: o.id })).options[0].id, o.id);
  assert.notEqual((await calculateOptions({ ...row, status: 'ASSIGNED' }, input)).options[0].id, o.id);
  assert.ok(haversine([0, 0], [1, 0]) > 111);
  await assert.rejects(calculateOptions({ ...row, destination: 'unknown' }, input), {
    code: 'UNSUPPORTED_ROUTE',
  });
});
test('provider alternatives are ranked by selected goal, never invented', async () => {
  const coordinates = [
    [85, 20],
    [86, 21],
  ];
  const provider = async ({ stops }) =>
    stops.length > 2
      ? []
      : [
          { source: 'MAPBOX_DRIVING', distanceKm: 90, durationMinutes: 60, coordinates },
          {
            source: 'MAPBOX_DRIVING',
            distanceKm: 70,
            durationMinutes: 90,
            coordinates: [
              [85, 20],
              [85.5, 21],
              [86, 21],
            ],
          },
        ];
  const a = await calculateOptions(row, { ...input, mode: 'AUTO' }, { provider });
  assert.equal(a.recommendedId, a.options[0].id);
  const b = await calculateOptions(
    row,
    { ...input, mode: 'AUTO', objective: 'LOWEST_FUEL_COST' },
    { provider },
  );
  assert.equal(b.recommendedId, b.options[1].id);
  const f = await calculateOptions(row, { ...input, mode: 'AUTO' }, { provider: async () => [] });
  assert.equal(f.options.length, 3);
});
test('Mapbox query is fixed-host and invalid or failed responses fall back', async () => {
  const route = { start: [85, 20], end: [86, 21] };
  assert.deepEqual(
    await mapboxRoutes(route, {
      token: 'local-test',
      fetcher: async (url) => {
        assert.equal(url.hostname, 'api.mapbox.com');
        assert.equal(url.searchParams.get('geometries'), 'geojson');
        return {
          ok: true,
          json: async () => ({
            code: 'Ok',
            routes: [
              {
                distance: 100000,
                duration: 3600,
                geometry: { type: 'LineString', coordinates: [route.start, route.end] },
              },
              { distance: 0 },
            ],
          }),
        };
      },
    }),
    [
      {
        source: 'MAPBOX_DRIVING',
        distanceKm: 100,
        durationMinutes: 60,
        coordinates: [route.start, route.end],
      },
    ],
  );
  assert.deepEqual(
    await mapboxRoutes(route, {
      token: 'local-test',
      fetcher: async () => {
        throw Error('offline');
      },
    }),
    [],
  );
});
test('tenant-scoped query and cancel conditions', async () => {
  const db = {
    shipment: { findUnique: (args) => args },
    routePlan: { findMany: (args) => args, updateMany: (args) => args },
  };
  const repo = routeRepository(db);
  assert.deepEqual((await repo.shipment('org', id)).where, {
    organizationId_id: { organizationId: 'org', id },
  });
  assert.deepEqual((await repo.list('org', 2)).where, { organizationId: 'org' });
  assert.deepEqual((await repo.cancel('org', id)).where, {
    organizationId: 'org',
    id,
    status: { in: ['DRAFT', 'PLANNED'] },
  });
});
test('save recomputes the option, uses transaction for stops and audit, leaves shipment unchanged', async () => {
  let saved;
  const log = [];
  const db = {
    shipment: { findUnique: async () => row },
    routePlan: {
      create: async ({ data }) => {
        saved = { ...data, id };
        log.push('create');
        return { id };
      },
      findUnique: async () => saved,
    },
    routeStop: {
      createMany: async ({ data }) => {
        assert.equal(data.length, 3);
        assert.ok(data.every((d) => d.organizationId === 'org'));
        log.push('stops');
      },
    },
    auditLog: {
      create: async ({ data }) => {
        assert.equal(data.actorId, 'actor');
        log.push('audit');
      },
    },
  };
  db.$transaction = async (fn, opts) => {
    assert.equal(opts.isolationLevel, 'Serializable');
    return fn(db);
  };
  const svc = createRouteService(db);
  const preview = await svc.preview('org', input);
  await assert.rejects(svc.save('org', 'actor', { ...input, optionId: '0'.repeat(64) }), {
    code: 'ROUTE_CONFLICT',
  });
  const result = await svc.save('org', 'actor', { ...input, optionId: preview.options[1].id });
  assert.deepEqual(log, ['create', 'stops', 'audit']);
  assert.equal(result.status, 'PLANNED');
  assert.equal(result.estimate.source, 'WAYPOINT_ESTIMATE');
  assert.equal(result.estimate.stops.length, 3);
  assert.equal(row.status, 'PENDING');
});

test('screenshot spelling works, unknown and equivalent cities are rejected', async () => {
  const r = await calculateOptions({ ...row, origin: 'bhubenswer', destination: 'jharsuguda' }, input);
  assert.equal(r.options.length, 3);
  assert.equal(r.options[0].stops[0].name, 'Bhubaneswar');
  assert.equal(r.options[0].stops[1].name, 'Jharsuguda');
  assert.deepEqual(
    r.options.slice(1).map((x) => x.stops[1].name),
    ['Angul', 'Cuttack'],
  );
  assert.throws(() => cityScenarios('bhubenswer', 'bbsr'), { code: 'UNSUPPORTED_ROUTE' });
  assert.throws(() => cityScenarios('unknown', 'Puri'), { code: 'UNSUPPORTED_ROUTE' });
});
test('one provider route requests two via-city road options; no synthetic roads', async () => {
  const queries = [];
  const provider = async ({ stops }) => {
    queries.push(stops.map((s) => s.name));
    return [
      {
        source: 'MAPBOX_DRIVING',
        distanceKm: 90,
        durationMinutes: 60,
        coordinates: stops.map((s) => s.coordinates),
      },
    ];
  };
  const r = await calculateOptions(row, { ...input, mode: 'AUTO' }, { provider });
  assert.equal(queries.length, 3);
  assert.equal(r.options.length, 3);
  assert.ok(r.options.every((x) => x.source === 'MAPBOX_DRIVING'));
  assert.ok(r.options.slice(1).every((x) => x.stops.length === 3));
});
test('Mapbox uses ordered intermediate waypoint coordinates and disables alternatives for via-city queries', async () => {
  const stops = cityScenarios('Bhubaneswar', 'Jharsuguda')[1];
  let called;
  await mapboxRoutes(
    { start: stops[0].coordinates, end: stops.at(-1).coordinates, stops },
    {
      token: 'test',
      fetcher: async (url) => {
        called = url;
        return { ok: false };
      },
    },
  );
  assert.ok(called.pathname.endsWith(stops.map((s) => s.coordinates.join(',')).join(';')));
  assert.equal(called.searchParams.get('alternatives'), 'false');
});
