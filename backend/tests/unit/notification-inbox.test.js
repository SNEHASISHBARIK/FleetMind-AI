import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createNotificationInbox,
  digestId,
  validateFilters,
  validateId,
  validateEmpty,
  currentCounts,
} from '../../src/services/notificationInboxService.js';
const org = '11111111-1111-1111-1111-111111111111',
  member = '22222222-2222-2222-2222-222222222222',
  other = '33333333-3333-3333-3333-333333333333',
  org2 = '44444444-4444-4444-4444-444444444444';
const now = new Date('2026-12-21T10:00:00.000Z');
test('notification filters and empty body validation prevent identity injection', () => {
  assert.deepEqual(validateFilters({ page: '2', status: 'UNREAD', severity: 'WARNING' }), {
    page: 2,
    status: 'UNREAD',
    severity: 'WARNING',
  });
  for (const q of [
    { organizationId: org },
    { recipientId: member },
    { page: '0' },
    { severity: 'X' },
    { status: ['ALL'] },
    { page: '10000' },
  ])
    assert.throws(() => validateFilters(q), { code: 'VALIDATION_ERROR' });
  for (const body of [null, { recipientId: member }, { organizationId: org }, [], { readAt: null }])
    assert.throws(() => validateEmpty(body), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateId('wrong'));
  validateEmpty({});
});
test('stable alert identity changes with day, recipient, organization and category', () => {
  const id = digestId(org, member, '2026-12-21', 'overdueShipments');
  assert.equal(validateId(id), id);
  assert.equal(id, digestId(org, member, '2026-12-21', 'overdueShipments'));
  for (const v of [
    digestId(org, other, '2026-12-21', 'overdueShipments'),
    digestId(org2, member, '2026-12-21', 'overdueShipments'),
    digestId(org, member, '2026-12-22', 'overdueShipments'),
    digestId(org, member, '2026-12-21', 'pendingApprovals'),
  ])
    assert.notEqual(v, id);
});
function buildDb() {
  const rows = [],
    calls = [];
  let clock = now;
  const count = (table, where) => {
    assert.ok(where.organizationId);
    calls.push({ table, where });
    if (where.organizationId !== org) return 0;
    return table === 'shipment' && where.scheduledDeliveryAt ? 2 : table === 'approval' ? 1 : 0;
  };
  const matches = (w, r) => {
    assert.ok(w.organizationId);
    assert.ok(w.recipientId);
    return (
      r.organizationId === w.organizationId &&
      r.recipientId === w.recipientId &&
      (!w.id || w.id === r.id) &&
      (!w.severity || w.severity === r.severity) &&
      (!w.createdAt || r.createdAt <= w.createdAt.lte) &&
      (w.readAt === undefined ? true : w.readAt === null ? r.readAt === null : r.readAt !== null)
    );
  };
  const db = {
    shipment: { count: async ({ where }) => count('shipment', where) },
    maintenanceRecord: { count: async ({ where }) => count('maintenance', where) },
    driver: { count: async ({ where }) => count('driver', where) },
    approval: { count: async ({ where }) => count('approval', where) },
    workflowRun: { count: async ({ where }) => count('workflow', where) },
    notification: {
      createMany: async ({ data, skipDuplicates }) => {
        assert.equal(skipDuplicates, true);
        let count = 0;
        for (const row of data) {
          if (!rows.some((r) => r.id === row.id)) {
            rows.push({ ...row, readAt: null });
            count++;
          }
        }
        return { count };
      },
      count: async ({ where }) => rows.filter((r) => matches(where, r)).length,
      findMany: async ({ where, skip, take }) =>
        rows.filter((r) => matches(where, r)).slice(skip, skip + take),
      findFirst: async ({ where }) => rows.find((r) => matches(where, r)),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of rows) {
          if (matches(where, r)) {
            Object.assign(r, data);
            count++;
          }
        }
        return { count };
      },
    },
    $transaction: async (fn, opts) => {
      assert.equal(opts.isolationLevel, 'RepeatableRead');
      return fn(db);
    },
  };
  return {
    rows,
    calls,
    db,
    svc: createNotificationInbox(db, () => clock),
    advance: (d) => {
      clock = d;
    },
  };
}
test('current facts are scoped and distinguish overdue from upcoming', async () => {
  const { db, calls } = buildDb();
  const counts = await currentCounts(db, org, now);
  assert.equal(counts.overdueShipments, 2);
  assert.equal(counts.pendingApprovals, 1);
  assert.equal(calls.length, 8);
  assert.ok(calls.every((c) => c.where.organizationId === org));
  const maintenance = calls.filter((c) => c.table === 'maintenance');
  assert.equal(maintenance[0].where.scheduledAt.lt, now);
  assert.equal(maintenance[1].where.scheduledAt.gte, now);
  assert.equal(maintenance[1].where.scheduledAt.lte.toISOString(), '2026-12-28T10:00:00.000Z');
  assert.equal(calls.find((c) => c.table === 'driver').where.status.not, 'INACTIVE');
});
test('daily snapshot persistence, duplicate prevention and recipient-private read actions', async () => {
  const { rows, svc, advance } = buildDb();
  const first = await svc.scan(org, member);
  assert.equal(first.created, 2);
  assert.equal(first.unread, 2);
  assert.equal((await svc.scan(org, member)).created, 0);
  assert.equal(rows.length, 2);
  assert.equal((await svc.scan(org2, member)).created, 0);
  assert.equal((await svc.scan(org, other)).created, 2);
  const id = rows[0].id;
  await assert.rejects(svc.markRead(org, other, id), { status: 404 });
  await assert.rejects(svc.markRead(org2, member, id), { status: 404 });
  const r = await svc.markRead(org, member, id);
  assert.equal(r.unread, 1);
  const ts = rows[0].readAt;
  assert.equal((await svc.markRead(org, member, id)).changed, 0);
  assert.equal(rows[0].readAt, ts);
  const list = await svc.list(org, member, validateFilters({ status: 'UNREAD' }));
  assert.equal(list.items.length, 1);
  assert.equal(list.total, 2);
  assert.equal(list.unread, 1);
  assert.equal((await svc.list(org, other, validateFilters({}))).unread, 2);
  assert.equal((await svc.markAllRead(org, member)).changed, 1);
  assert.equal((await svc.list(org, other, validateFilters({}))).unread, 2);
  assert.equal((await svc.scan(org, member)).created, 0);
  advance(new Date('2026-12-22T10:00:00.000Z'));
  assert.equal((await svc.scan(org, member)).created, 2);
  assert.equal((await svc.list(org, member, validateFilters({}))).total, 4);
});
test('concurrent transaction retry is bounded', async () => {
  let attempts = 0;
  const svc = createNotificationInbox(
    {
      $transaction: async () => {
        attempts++;
        throw { code: 'P2034' };
      },
    },
    () => now,
  );
  await assert.rejects(svc.scan(org, member), { code: 'CONCURRENT_CHANGE' });
  assert.equal(attempts, 3);
});
