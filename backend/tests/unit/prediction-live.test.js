import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePrediction,
  validatePage,
  fuelAnalysis,
  delayFlags,
  maintenanceAnalysis,
  createPredictionService,
} from '../../src/services/predictionCore.js';
import { safeModel, createPredictionGateway } from '../../src/services/predictionGateway.js';
import { AuthError } from '../../src/utils/authError.js';
const id = 'aabbccdd-aabb-4cdd-8abb-aabbccddeeff',
  org = 'org-a',
  actor = 'member-a',
  now = new Date('2030-01-10T12:00:00Z');
test('prediction validates kind, target, economy, pagination and rejects tenant injection', () => {
  assert.deepEqual(validatePrediction({ kind: 'DELIVERY_DELAY', entityId: id }), {
    kind: 'DELIVERY_DELAY',
    entityId: id,
  });
  assert.throws(
    () => validatePrediction({ kind: 'DELIVERY_DELAY', entityId: id, organizationId: 'other' }),
    { status: 400 },
  );
  assert.throws(() => validatePrediction({ kind: 'FUEL_CONSUMPTION', entityId: id, economy: 0 }), {
    status: 400,
  });
  assert.throws(() => validatePrediction({ kind: 'FUEL_CONSUMPTION', entityId: id, economy: '4' }), {
    status: 400,
  });
  assert.throws(() => validatePrediction({ kind: 'ROUTE_OPTIMIZATION', entityId: id }), { status: 400 });
  assert.throws(() => validatePrediction({ kind: 'MAINTENANCE_RISK', entityId: 'bad' }), {
    status: 400,
  });
  assert.equal(validatePage({ page: '3' }), 3);
  assert.throws(() => validatePage({ page: '0' }), { status: 400 });
});
test('fuel estimate uses saved distance and supplied economy, not a trained model', () => {
  const result = fuelAnalysis(
    { id, distanceKm: '320', geometry: { properties: { planner: 'fleetmind-v1', source: 'ROAD' } } },
    4,
  );
  assert.equal(result.estimateLitres, 80);
  assert.equal(result.method, 'FORMULA');
  assert.equal(result.routeSource, 'ROAD');
  assert.throws(() => fuelAnalysis({ id, distanceKm: null }, 4), { status: 400 });
});
test('maintenance with no records is not a low-risk or safety guarantee', () => {
  const counts = { total: 0, overdue: 0, upcoming: 0, inProgress: 0, completed: 0 };
  assert.equal(
    maintenanceAnalysis({ status: 'AVAILABLE' }, counts, now).headline,
    'Insufficient maintenance history',
  );
  assert.equal(maintenanceAnalysis({ status: 'MAINTENANCE' }, counts, now).flagged, true);
  assert.equal(
    maintenanceAnalysis({ status: 'AVAILABLE' }, { ...counts, total: 2, overdue: 1 }, now).flagged,
    true,
  );
});
test('overdue shipment is an observed fact, not a model forecast', () => {
  const r = delayFlags(
    { status: 'ASSIGNED', scheduledDeliveryAt: '2030-01-09T12:00:00Z', vehicleId: id, driverId: id },
    now,
  );
  assert.equal(r.remainingHours, -24);
  assert.equal(r.method, 'RULE_BASED');
  assert.equal(r.headline, 'Recorded delay / overdue');
});
const model = {
  method: 'ML_LOGISTIC',
  modelVersion: 'lead-time-logistic-v1',
  samples: 60,
  trainSamples: 45,
  testSamples: 12,
  lateScore: 0.2,
  brier: 0.16,
  baselineBrier: 0.24,
};
test('prediction gateway rejects malformed output and does not persist arbitrary response fields', () => {
  assert.deepEqual(safeModel({ ...model, secret: 'not persisted' }), model);
  for (const invalid of [
    { ...model, lateScore: 5 },
    { ...model, trainSamples: 5 },
    { ...model, brier: 0.25 },
    { method: 'INSUFFICIENT_DATA', reason: 'arbitrary', samples: 30 },
  ])
    assert.throws(() => safeModel(invalid), { status: 503 });
});
test('gateway fixed localhost endpoint, no redirects, private bearer header', async () => {
  let calls = 0;
  const g = createPredictionGateway(
    async (url, opts) => {
      calls++;
      assert.match(url, /^http:\/\/127\.0\.0\.1:8002\/v1\/predictions\/(health|delay)$/);
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.headers.Authorization, 'Bearer test-only-secret');
      return {
        ok: true,
        json: async () =>
          url.endsWith('/health') ? { status: 'ok', modelVersion: model.modelVersion } : model,
      };
    },
    () => 'test-only-secret',
  );
  assert.equal(await g.health(), true);
  assert.deepEqual(await g.delay({ history: [] }), model);
  assert.equal(calls, 2);
});
function fixture({ overdue = false, unavailable = false, missing = false } = {}) {
  let calls = 0;
  const writes = [],
    shipment = {
      id,
      reference: 'SHP-1',
      status: 'ASSIGNED',
      createdAt: new Date('2030-01-08'),
      scheduledDeliveryAt: new Date(overdue ? '2030-01-09' : '2030-01-12'),
      vehicleId: null,
      driverId: null,
    };
  const assertScope = (q) => assert.equal(q.where.organizationId, org);
  const db = {
    shipment: {
      findFirst: async (q) => {
        assertScope(q);
        return missing ? null : shipment;
      },
      findMany: async (q) => {
        assertScope(q);
        assert.equal(q.where.status, 'DELIVERED');
        return [];
      },
    },
    prediction: {
      findMany: async (q) => {
        assertScope(q);
        assert.equal(q.where.agentRun.is.agentName.startsWith, 'prediction:v1:');
        return [];
      },
    },
    $transaction: async (fn) =>
      fn({
        agentRun: {
          create: async ({ data }) => {
            writes.push(data);
            return { id: 'run-1' };
          },
        },
        prediction: {
          create: async ({ data }) => {
            writes.push(data);
            return { id: 'p-1', ...data };
          },
        },
        auditLog: { create: async ({ data }) => writes.push(data) },
      }),
  };
  const service = createPredictionService(
    db,
    {
      delay: async () => {
        calls++;
        if (unavailable) throw new AuthError(503, 'unavailable');
        return model;
      },
    },
    () => now,
  );
  return { service, writes, calls: () => calls };
}
test('analysis persists model result, agent run and audit in tenant transaction without fabricated confidence', async () => {
  const f = fixture();
  const r = await f.service.run(org, actor, { kind: 'DELIVERY_DELAY', entityId: id });
  assert.equal(f.calls(), 1);
  assert.equal(r.payload.method, 'ML_LOGISTIC');
  assert.equal(r.confidence, null);
  assert.equal(f.writes.length, 3);
  for (const w of f.writes) assert.equal(w.organizationId, org);
  assert.equal(f.writes[2].actorId, actor);
  await f.service.history(org, 1);
});
test('unavailable local model falls back to screening; overdue skips model; missing record fails safely', async () => {
  const f = fixture({ unavailable: true });
  const r = await f.service.run(org, actor, { kind: 'DELIVERY_DELAY', entityId: id });
  assert.equal(r.payload.model.reason, 'MODEL_SERVICE_UNAVAILABLE');
  assert.equal(r.payload.method, 'RULE_BASED');
  const o = fixture({ overdue: true });
  const r2 = await o.service.run(org, actor, { kind: 'DELIVERY_DELAY', entityId: id });
  assert.equal(o.calls(), 0);
  assert.equal(r2.payload.model.method, 'NOT_APPLICABLE');
  const m = fixture({ missing: true });
  await assert.rejects(m.service.run(org, actor, { kind: 'DELIVERY_DELAY', entityId: id }), {
    status: 404,
  });
  assert.equal(m.writes.length, 0);
});
