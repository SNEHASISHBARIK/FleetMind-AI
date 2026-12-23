import { AuthError } from '../utils/authError.js';
import { aiRepository } from '../repositories/aiRepository.js';

export const PREFIX = 'workflow:';
export const REVIEW = 'FLEET_ANALYSIS_REVIEW_V1';
export const TEMPLATES = Object.freeze([
  {
    id: 'fleet',
    title: 'Complete Fleet Analysis',
    description: 'Review the entire fleet, delays, routes, costs and maintenance.',
    steps: ['orchestrator', 'monitor', 'route', 'cost', 'maintenance', 'report'],
  },
  {
    id: 'delay',
    title: 'Delivery Delay Analysis',
    description: 'Review overdue deliveries, assignment concerns and route plans.',
    steps: ['orchestrator', 'monitor', 'route', 'report'],
  },
  {
    id: 'route',
    title: 'Route Optimization Review',
    description: 'Review existing route estimates and recorded fuel spend.',
    steps: ['orchestrator', 'route', 'cost', 'report'],
  },
  {
    id: 'maintenance',
    title: 'Maintenance Review',
    description: 'Review recorded maintenance status and overdue work.',
    steps: ['orchestrator', 'maintenance', 'report'],
  },
  {
    id: 'daily',
    title: 'Daily Fleet Report',
    description: 'Prepare an organization-level operational report.',
    steps: ['orchestrator', 'report'],
  },
]);
export const APPROVER_ROLES = ['OWNER', 'ADMIN', 'MANAGER'];
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const conflict = (m) => new AuthError(409, m, 'WORKFLOW_CONFLICT');
const missing = () => new AuthError(404, 'Workflow or review not found.', 'NOT_FOUND');
const scoped = (org) => {
  if (typeof org !== 'string' || !org) throw Error('Missing tenant');
  return { organizationId: org };
};
const wfScope = (org) => ({ ...scoped(org), name: { startsWith: PREFIX } });
const reviewScope = (org) => ({ ...scoped(org), actionType: REVIEW });
const template = (id) => TEMPLATES.find((t) => t.id === id);
function exact(body, allowed) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !allowed.includes(k))
  )
    throw bad('Invalid request fields.');
}
export function validateStart(body) {
  exact(body, ['template', 'mode', 'allowExternal']);
  if (!template(body.template)) throw bad('Select an available workflow.');
  if (!['LOCAL', 'GEMINI'].includes(body.mode)) throw bad('Select an analysis mode.');
  if (body.mode === 'GEMINI' ? body.allowExternal !== true : body.allowExternal !== false)
    throw bad('Confirm external processing only for Gemini mode.');
  return { template: body.template, mode: body.mode };
}
export function validateDecision(body) {
  exact(body, ['decision', 'note']);
  if (!['APPROVED', 'REJECTED'].includes(body.decision)) throw bad('Choose approve or reject.');
  const note = body.note === undefined ? '' : body.note;
  if (typeof note !== 'string' || note.trim().length > 500)
    throw bad('Decision note must be at most 500 characters.');
  return { decision: body.decision, note: note.trim() };
}
export function validateId(id) {
  if (
    typeof id !== 'string' ||
    !/^\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b$/i.test(id)
  )
    throw bad('Invalid record ID.');
  return id;
}
export function validatePage(q) {
  if (
    Object.keys(q).some((k) => k !== 'page') ||
    (q.page !== undefined &&
      (typeof q.page !== 'string' || !/^\d{1,5}$/.test(q.page) || Number(q.page) < 1))
  )
    throw bad('Invalid page.');
  return Number(q.page || 1);
}
const stepSelect = {
  id: true,
  agentName: true,
  status: true,
  input: true,
  output: true,
  error: true,
  startedAt: true,
  finishedAt: true,
};
const reviewSelect = {
  id: true,
  status: true,
  title: true,
  decisionNote: true,
  decidedAt: true,
  createdAt: true,
  workflowRunId: true,
};
const runSelect = {
  id: true,
  name: true,
  status: true,
  input: true,
  output: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  agentRuns: { select: stepSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  approvals: { where: { actionType: REVIEW }, select: reviewSelect },
};
const order = [{ createdAt: 'desc' }, { id: 'desc' }],
  size = 10;
const safeError = (e) => (e instanceof AuthError ? e.code : 'WORKFLOW_FAILED');
async function audit(tx, org, actor, action, id, metadata) {
  await tx.auditLog.create({
    data: {
      ...scoped(org),
      actorId: actor,
      action,
      resourceType: 'WORKFLOW_RUN',
      resourceId: id,
      metadata,
    },
  });
}
function response(items, page) {
  return { items: items.slice(0, size), page, hasNext: items.length > size };
}

export function createWorkflowService(
  db,
  gateway,
  { snapshot = (org) => aiRepository(db).snapshot(org), schedule = (fn) => setImmediate(fn) } = {},
) {
  // Every state-changing transaction obtains the parent workflow row first.
  // A cancelled job cannot write late results or create a review.
  const running = (org, id) => ({ ...wfScope(org), id, status: 'RUNNING' });
  async function lock(tx, org, id) {
    return (
      (await tx.workflowRun.updateMany({ where: running(org, id), data: { status: 'RUNNING' } }))
        .count === 1
    );
  }
  async function execute(org, actor, row, def, mode) {
    try {
      const facts = await snapshot(org);
      const plans = [...def.steps, ...(mode === 'GEMINI' ? ['gemini-summary'] : [])];
      for (const [index, agent] of plans.entries()) {
        const start = await db.$transaction(async (tx) => {
          if (!(await lock(tx, org, row.id))) return null;
          return tx.agentRun.create({
            data: {
              ...scoped(org),
              workflowRunId: row.id,
              agentName: PREFIX + agent,
              status: 'RUNNING',
              startedAt: new Date(),
              input: { index, capturedAt: facts.capturedAt },
            },
          });
        });
        if (!start) return;
        let answer, error;
        try {
          answer = await gateway.command(
            agent === 'gemini-summary'
              ? {
                  kind: 'CHAT',
                  mode: 'GEMINI',
                  question:
                    'Prepare a concise ' +
                    def.title +
                    ' based only on these aggregate facts. Distinguish recorded counts from estimates, identify unknowns and recommend human review. No actions are authorized.',
                  facts,
                }
              : { kind: 'AGENT', mode: 'LOCAL', agent, facts },
          );
        } catch (e) {
          error = safeError(e);
        }
        const changed = await db.$transaction(async (tx) => {
          if (!(await lock(tx, org, row.id))) return false;
          await tx.agentRun.updateMany({
            where: { ...scoped(org), id: start.id, workflowRunId: row.id, status: 'RUNNING' },
            data: {
              status: error ? 'FAILED' : 'SUCCEEDED',
              finishedAt: new Date(),
              ...(error ? { error } : { output: answer }),
            },
          });
          if (error) {
            await tx.workflowRun.updateMany({
              where: running(org, row.id),
              data: { status: 'FAILED', finishedAt: new Date(), error },
            });
            await audit(tx, org, actor, 'WORKFLOW_FAILED', row.id, { agent, error });
          }
          return true;
        });
        if (!changed || error) return;
      }
      await db.$transaction(async (tx) => {
        if (!(await lock(tx, org, row.id))) return;
        await tx.workflowRun.updateMany({
          where: running(org, row.id),
          data: {
            status: 'AWAITING_APPROVAL',
            output: {
              capturedAt: facts.capturedAt,
              completedSteps: plans.length,
              mode,
              reviewOnly: true,
            },
          },
        });
        const review = await tx.approval.create({
          data: {
            ...scoped(org),
            workflowRunId: row.id,
            title: def.title + ' · Review',
            actionType: REVIEW,
            status: 'PENDING',
            payload: { template: def.id, capturedAt: facts.capturedAt, reviewOnly: true },
          },
        });
        await audit(tx, org, actor, 'WORKFLOW_AWAITING_APPROVAL', row.id, { approvalId: review.id });
      });
    } catch (e) {
      console.error('FleetMind workflow processing failed:', e?.code || e?.name || 'Error');
      try {
        await db.$transaction(async (tx) => {
          if (!(await lock(tx, org, row.id))) return;
          const error = safeError(e),
            finishedAt = new Date();
          await tx.agentRun.updateMany({
            where: { ...scoped(org), workflowRunId: row.id, status: 'RUNNING' },
            data: { status: 'FAILED', error, finishedAt },
          });
          await tx.workflowRun.updateMany({
            where: running(org, row.id),
            data: { status: 'FAILED', error, finishedAt },
          });
          await audit(tx, org, actor, 'WORKFLOW_FAILED', row.id, { error });
        });
      } catch (e2) {
        console.error('FleetMind could not record workflow failure:', e2?.code || e2?.name || 'Error');
      }
    }
  }
  return {
    async list(org, page) {
      const items = await db.workflowRun.findMany({
        where: wfScope(org),
        select: runSelect,
        orderBy: order,
        skip: (page - 1) * size,
        take: size + 1,
      });
      return response(items, page);
    },
    async reviews(org, page) {
      const items = await db.approval.findMany({
        where: { ...reviewScope(org), workflowRun: { is: { name: { startsWith: PREFIX } } } },
        select: { ...reviewSelect, workflowRun: { select: runSelect } },
        orderBy: order,
        skip: (page - 1) * size,
        take: size + 1,
      });
      return response(items, page);
    },
    async start(org, actor, input) {
      const def = template(input.template);
      if (!def) throw bad('Unknown workflow.');
      const health = await gateway.health();
      if (!health.connected)
        throw new AuthError(503, 'Start the Python AI service on port 8002.', 'AI_SERVICE_UNAVAILABLE');
      if (input.mode === 'GEMINI' && !health.gemini)
        throw new AuthError(503, 'Gemini is not configured.', 'GEMINI_NOT_CONFIGURED');
      let row;
      try {
        row = await db.$transaction(
          async (tx) => {
            if (
              await tx.workflowRun.findFirst({
                where: { ...wfScope(org), status: 'RUNNING' },
                select: { id: true },
              })
            )
              throw conflict('A workflow is already running. Wait for it or cancel it.');
            const result = await tx.workflowRun.create({
              data: {
                ...scoped(org),
                name: PREFIX + def.id,
                status: 'RUNNING',
                startedAt: new Date(),
                input: {
                  template: def.id,
                  mode: input.mode,
                  steps: [...def.steps, ...(input.mode === 'GEMINI' ? ['gemini-summary'] : [])],
                },
              },
            });
            await audit(tx, org, actor, 'WORKFLOW_STARTED', result.id, {
              template: def.id,
              mode: input.mode,
            });
            return result;
          },
          { isolationLevel: 'Serializable' },
        );
      } catch (e) {
        if (e?.code === 'P2034')
          throw conflict('A concurrent workflow request was detected. Refresh and try again.');
        throw e;
      }
      schedule(() => execute(org, actor, row, def, input.mode));
      return row;
    },
    async cancel(org, actor, id) {
      return db.$transaction(async (tx) => {
        const row = await tx.workflowRun.findFirst({
          where: { ...wfScope(org), id },
          select: { status: true },
        });
        if (!row) throw missing();
        const finishedAt = new Date();
        const updated = await tx.workflowRun.updateMany({
          where: { ...wfScope(org), id, status: 'RUNNING' },
          data: { status: 'CANCELLED', finishedAt },
        });
        if (updated.count !== 1)
          throw conflict(
            'Only a running workflow can be cancelled. Review completed analysis through Approvals.',
          );
        await tx.agentRun.updateMany({
          where: { ...scoped(org), workflowRunId: id, status: 'RUNNING' },
          data: { status: 'CANCELLED', finishedAt },
        });
        await audit(tx, org, actor, 'WORKFLOW_CANCELLED', id, {});
        return { id, status: 'CANCELLED' };
      });
    },
    async decide(org, actor, id, { decision, note }) {
      return db.$transaction(async (tx) => {
        const row = await tx.approval.findFirst({
          where: { ...reviewScope(org), id, workflowRun: { is: { name: { startsWith: PREFIX } } } },
          select: { workflowRunId: true, status: true },
        });
        if (!row) throw missing();
        if (row.status !== 'PENDING' || !row.workflowRunId)
          throw conflict('This review already has a decision.');
        const decidedAt = new Date(),
          status = decision === 'APPROVED' ? 'SUCCEEDED' : 'CANCELLED';
        if (
          (
            await tx.workflowRun.updateMany({
              where: { ...wfScope(org), id: row.workflowRunId, status: 'AWAITING_APPROVAL' },
              data: { status, finishedAt: decidedAt },
            })
          ).count !== 1
        )
          throw conflict('This workflow is no longer awaiting approval.');
        if (
          (
            await tx.approval.updateMany({
              where: { ...reviewScope(org), id, workflowRunId: row.workflowRunId, status: 'PENDING' },
              data: { status: decision, decisionNote: note || null, decidedById: actor, decidedAt },
            })
          ).count !== 1
        )
          throw conflict('This review already has a decision.');
        await audit(tx, org, actor, 'WORKFLOW_REVIEW_' + decision, row.workflowRunId, {
          approvalId: id,
        });
        return { id, status: decision, workflowStatus: status };
      });
    },
  };
}
