import test from 'node:test';
import assert from 'node:assert/strict';
import { validateChat, validateAgent, validateHistory } from '../../src/validators/aiValidator.js';
import { aiRepository } from '../../src/repositories/aiRepository.js';
import { createAIService } from '../../src/services/aiServiceCore.js';
import { createGateway } from '../../src/services/aiGatewayService.js';
import { AuthError } from '../../src/utils/authError.js';
function fixture() {
  const calls = [],
    group = (name, rows) => ({
      groupBy: async (args) => {
        calls.push([name, args]);
        return rows.map(([status, n]) => ({ status, _count: { _all: n } }));
      },
    });
  const db = {
    vehicle: group('vehicle', [
      ['AVAILABLE', 2],
      ['MAINTENANCE', 1],
    ]),
    driver: group('driver', [['AVAILABLE', 1]]),
    shipment: {
      ...group('shipment', [
        ['PENDING', 3],
        ['DELAYED', 1],
      ]),
      count: async (args) => {
        calls.push(['shipmentCount', args]);
        return 1;
      },
    },
    routePlan: group('routePlan', [['PLANNED', 2]]),
    vehicleAssignment: {
      count: async (args) => {
        calls.push(['assignment', args]);
        return 1;
      },
    },
    fuelRecord: {
      aggregate: async (args) => {
        calls.push(['fuel', args]);
        return { _count: { _all: 1 }, _sum: { litres: 2, totalCost: 200 } };
      },
    },
    maintenanceRecord: {
      count: async (args) => {
        calls.push(['maintenance', args]);
        return 0;
      },
    },
    agentRun: {
      count: async (args) => {
        calls.push(['runCount', args]);
        return 2;
      },
      findMany: async (args) => {
        calls.push(['history', args]);
        return [];
      },
      create: async (args) => {
        calls.push(['create', args]);
        return { id: 'run1', ...args.data };
      },
    },
    auditLog: {
      create: async (args) => {
        calls.push(['audit', args]);
      },
    },
  };
  db.$transaction = async (fn) => fn(db);
  return { db, calls };
}
test('AI input validates consent, question length and prevents tenant injection', () => {
  assert.deepEqual(validateChat({ question: ' Fleet overview ', mode: 'LOCAL' }), {
    question: 'Fleet overview',
    mode: 'LOCAL',
  });
  assert.throws(() => validateChat({ question: 'test', mode: 'GEMINI' }), { code: 'VALIDATION_ERROR' });
  assert.equal(validateChat({ question: 'test', mode: 'GEMINI', allowExternal: true }).mode, 'GEMINI');
  assert.throws(() => validateChat({ question: 'test', mode: 'LOCAL', organizationId: 'other' }), {
    code: 'VALIDATION_ERROR',
  });
  assert.throws(() => validateChat({ question: 'x'.repeat(801), mode: 'LOCAL' }), {
    code: 'VALIDATION_ERROR',
  });
  assert.throws(() => validateAgent({ agent: 'dispatch' }), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateHistory({ page: '0' }), { code: 'VALIDATION_ERROR' });
});
test('aggregate snapshot and history use tenant scope, no PII retrieval', async () => {
  const { db, calls } = fixture(),
    repo = aiRepository(db);
  const f = await repo.snapshot('org-a', new Date('2026-12-20T00:00:00Z'));
  assert.equal(f.vehicles, 3);
  assert.equal(f.availableVehicles, 2);
  assert.equal(f.shipments, 4);
  assert.equal(f.fuelCostInr, 200);
  await repo.history('org-a', 1);
  assert.ok(calls.every(([, args]) => args.where.organizationId === 'org-a'));
  assert.ok(calls.filter(([name]) => name === 'fuel').some(([, args]) => args.where.currency === 'INR'));
  assert.equal(calls.find(([name]) => name === 'history')[1].where.agentName.startsWith, 'command:');
  assert.equal(Object.hasOwn(f, 'organizationId'), false);
});
test('chat passes only aggregate facts and question to bridge, not persisted', async () => {
  const { db, calls } = fixture();
  let sent;
  const gateway = {
    command: async (body) => {
      sent = body;
      return { answer: 'Example response', source: 'LOCAL' };
    },
  };
  const result = await createAIService(db, gateway).chat('org-a', {
    question: 'overview',
    mode: 'LOCAL',
  });
  assert.equal(result.source, 'LOCAL');
  assert.equal(sent.kind, 'CHAT');
  assert.equal(sent.question, 'overview');
  assert.equal(Object.hasOwn(sent.facts, 'organizationId'), false);
  assert.equal(calls.filter(([name]) => ['create', 'audit'].includes(name)).length, 0);
});
test('successful and failed analysis runs are tenant scoped and audited', async () => {
  const { db, calls } = fixture();
  const ai = createAIService(db, {
    command: async () => ({ answer: 'Review pending shipments', source: 'LOCAL' }),
  });
  const r = await ai.run('org-a', 'member-a', 'monitor');
  assert.equal(r.status, 'SUCCEEDED');
  assert.equal(r.organizationId, 'org-a');
  assert.equal(r.agentName, 'command:monitor');
  assert.deepEqual(calls.find(([name]) => name === 'audit')[1].data.metadata, {
    agent: 'monitor',
    status: 'SUCCEEDED',
  });
  const down = createAIService(db, {
    command: async () => {
      throw new AuthError(503, 'private details', 'AI_SERVICE_UNAVAILABLE');
    },
  });
  const failure = await down.run('org-b', 'member-b', 'report');
  assert.equal(failure.status, 'FAILED');
  assert.equal(failure.error, 'AI_SERVICE_UNAVAILABLE');
  assert.equal(failure.organizationId, 'org-b');
  assert.equal(failure.output, undefined);
});
test('gateway only connects to fixed loopback endpoints with internal credential', async () => {
  const seen = [];
  const gateway = createGateway(
    async (url, options) => {
      seen.push([url, options]);
      return {
        ok: true,
        json: async () =>
          url.endsWith('/health')
            ? { status: 'ok', geminiConfigured: false }
            : { answer: 'Example', source: 'LOCAL' },
      };
    },
    () => 'test-key',
  );
  assert.deepEqual(await gateway.health(), { connected: true, gemini: false });
  assert.equal((await gateway.command({ mode: 'LOCAL', facts: {} })).answer, 'Example');
  assert.ok(
    seen.every(
      ([url, opts]) =>
        url.startsWith('http://127.0.0.1:8002/') &&
        opts.headers.Authorization === 'Bearer test-key' &&
        opts.redirect === 'error',
    ),
  );
  const fail = createGateway(
    async () => ({ ok: false, status: 503, json: async () => ({ detail: 'GEMINI_NOT_CONFIGURED' }) }),
    () => 'test-key',
  );
  await assert.rejects(fail.command({ mode: 'GEMINI' }), { code: 'GEMINI_NOT_CONFIGURED' });
  const invalid = createGateway(
    async () => ({ ok: true, json: async () => ({ answer: 'something', source: 'GEMINI' }) }),
    () => 'test-key',
  );
  await assert.rejects(invalid.command({ mode: 'LOCAL' }), { code: 'AI_SERVICE_UNAVAILABLE' });
});
