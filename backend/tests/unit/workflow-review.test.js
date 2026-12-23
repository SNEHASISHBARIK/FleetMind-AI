import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  createWorkflowService,
  validateStart,
  validateDecision,
  validateId,
  validatePage,
  TEMPLATES,
  APPROVER_ROLES,
  REVIEW,
} from '../../src/services/workflowReviewCore.js';
import { AuthError } from '../../src/utils/authError.js';

function fixture(
  command = async (p) => ({ answer: 'Analysis for ' + (p.agent || 'summary'), source: p.mode }),
) {
  const tables = { workflowRun: [], agentRun: [], approval: [], auditLog: [] },
    jobs = [],
    calls = [];
  function matches(row, where) {
    return Object.entries(where).every(([k, v]) => {
      if (k === 'workflowRun')
        return tables.workflowRun.some(
          (w) =>
            w.id === row.workflowRunId && w.organizationId === row.organizationId && matches(w, v.is),
        );
      if (v && typeof v === 'object' && 'startsWith' in v) return row[k]?.startsWith(v.startsWith);
      return row[k] === v;
    });
  }
  const db = {};
  for (const [name, rows] of Object.entries(tables)) {
    db[name] = {
      findFirst: async ({ where }) => rows.find((r) => matches(r, where)) || null,
      findMany: async ({ where, skip = 0, take = 100 }) =>
        rows.filter((r) => matches(r, where)).slice(skip, skip + take),
      create: async ({ data }) => {
        const row = { id: randomUUID(), ...data };
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of rows)
          if (matches(r, where)) {
            Object.assign(r, data);
            count++;
          }
        return { count };
      },
    };
  }
  db.$transaction = async (fn) => fn(db);
  const service = createWorkflowService(
    db,
    {
      health: async () => ({ connected: true, gemini: true }),
      command: async (p) => {
        calls.push(p);
        return command(p);
      },
    },
    {
      snapshot: async (org) => ({
        capturedAt: '2026-12-20T00:00:00.000Z',
        vehicles: org === 'a' ? 2 : 0,
      }),
      schedule: (fn) => jobs.push(fn),
    },
  );
  return { service, tables, jobs, calls };
}
test('workflow validation uses allowed templates, explicit Gemini consent, no tenant injection', () => {
  assert.equal(TEMPLATES.length, 5);
  assert.deepEqual(validateStart({ template: 'daily', mode: 'LOCAL', allowExternal: false }), {
    template: 'daily',
    mode: 'LOCAL',
  });
  for (const body of [
    { template: 'daily', mode: 'GEMINI', allowExternal: false },
    { template: 'daily', mode: 'LOCAL', allowExternal: true },
    { template: 'daily', mode: 'LOCAL', allowExternal: false, organizationId: 'b' },
    { template: 'unknown', mode: 'LOCAL', allowExternal: false },
  ])
    assert.throws(() => validateStart(body), { code: 'VALIDATION_ERROR' });
  assert.deepEqual(validateDecision({ decision: 'APPROVED', note: '  ok  ' }), {
    decision: 'APPROVED',
    note: 'ok',
  });
  assert.throws(() => validateDecision({ decision: 'APPROVED', note: 'x'.repeat(501) }));
  assert.throws(() => validateDecision({ decision: 'APPROVED', decidedById: 'b' }));
  assert.throws(() => validateId('bogus'));
  assert.doesNotThrow(() => validateId(randomUUID()));
  assert.throws(() => validatePage({ page: '0' }));
  assert.equal(validatePage({ page: '2' }), 2);
  assert.deepEqual(APPROVER_ROLES, ['OWNER', 'ADMIN', 'MANAGER']);
});
test('sequential real-service commands create linked analysis records and one pending review; tenant-scoped approval is final', async () => {
  const { service, tables, jobs, calls } = fixture();
  const run = await service.start('a', 'member-a', { template: 'daily', mode: 'LOCAL' });
  assert.equal(run.status, 'RUNNING');
  assert.equal(jobs.length, 1);
  await assert.rejects(() => service.start('a', 'member-a', { template: 'daily', mode: 'LOCAL' }), {
    code: 'WORKFLOW_CONFLICT',
  });
  await jobs.shift()();
  assert.deepEqual(
    calls.map((c) => c.agent),
    ['orchestrator', 'report'],
  );
  assert.ok(calls.every((c) => c.facts.vehicles === 2 && c.mode === 'LOCAL'));
  assert.equal(run.status, 'AWAITING_APPROVAL');
  assert.equal(tables.agentRun.length, 2);
  assert.ok(tables.agentRun.every((r) => r.workflowRunId === run.id && r.status === 'SUCCEEDED'));
  const review = tables.approval[0];
  assert.equal(review.actionType, REVIEW);
  assert.equal(review.status, 'PENDING');
  assert.equal((await service.list('b', 1)).items.length, 0);
  assert.equal((await service.reviews('b', 1)).items.length, 0);
  await assert.rejects(
    () => service.decide('b', 'member-b', review.id, { decision: 'APPROVED', note: '' }),
    { code: 'NOT_FOUND' },
  );
  await service.decide('a', 'member-a', review.id, { decision: 'APPROVED', note: 'Checked' });
  assert.equal(run.status, 'SUCCEEDED');
  assert.equal(review.status, 'APPROVED');
  assert.equal(review.decidedById, 'member-a');
  await assert.rejects(
    () => service.decide('a', 'member-a', review.id, { decision: 'REJECTED', note: '' }),
    { code: 'WORKFLOW_CONFLICT' },
  );
  assert.deepEqual(
    tables.auditLog.map((a) => a.action),
    ['WORKFLOW_STARTED', 'WORKFLOW_AWAITING_APPROVAL', 'WORKFLOW_REVIEW_APPROVED'],
  );
});
test('Gemini is only used for final optional summary, rejection ends review without fleet action', async () => {
  const { service, jobs, calls, tables } = fixture();
  const run = await service.start('a', 'member-a', { template: 'daily', mode: 'GEMINI' });
  await jobs.shift()();
  assert.deepEqual(
    calls.map((c) => c.mode),
    ['LOCAL', 'LOCAL', 'GEMINI'],
  );
  assert.equal(calls.at(-1).kind, 'CHAT');
  assert.ok(!Object.hasOwn(calls.at(-1).facts, 'organizationId'));
  await service.decide('a', 'member-a', tables.approval[0].id, {
    decision: 'REJECTED',
    note: 'Review again',
  });
  assert.equal(run.status, 'CANCELLED');
  assert.equal(tables.approval[0].status, 'REJECTED');
});
test('failure persists failed step without creating an approval', async () => {
  const { service, jobs, tables } = fixture(async () => {
    throw new AuthError(502, 'hidden details', 'GEMINI_FAILED');
  });
  const run = await service.start('a', 'member-a', { template: 'daily', mode: 'LOCAL' });
  await jobs.shift()();
  assert.equal(run.status, 'FAILED');
  assert.equal(run.error, 'GEMINI_FAILED');
  assert.equal(tables.agentRun[0].status, 'FAILED');
  assert.equal(tables.approval.length, 0);
  assert.equal(tables.agentRun.length, 1);
});
test('cancel blocks late agent result and leaves no pending review', async () => {
  let resolve, started;
  const entered = new Promise((r) => (started = r));
  const { service, jobs, tables } = fixture(() => {
    started();
    return new Promise((r) => (resolve = r));
  });
  const run = await service.start('a', 'member-a', { template: 'daily', mode: 'LOCAL' });
  const execution = jobs.shift()();
  await entered;
  await assert.rejects(() => service.cancel('b', 'member-b', run.id), { code: 'NOT_FOUND' });
  await service.cancel('a', 'member-a', run.id);
  resolve({ answer: 'Late response', source: 'LOCAL' });
  await execution;
  assert.equal(run.status, 'CANCELLED');
  assert.equal(tables.agentRun[0].status, 'CANCELLED');
  assert.equal(tables.agentRun[0].output, undefined);
  assert.equal(tables.approval.length, 0);
});
