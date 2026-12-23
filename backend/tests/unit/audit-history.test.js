import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_ROLES,
  validateFilters,
  validateId,
  safeMetadata,
  serialize,
  createAuditHistory,
} from '../../src/services/auditHistoryService.js';
const id = '11111111-1111-1111-1111-111111111111',
  member = '22222222-2222-2222-2222-222222222222',
  org = '33333333-3333-3333-3333-333333333333',
  other = '44444444-4444-4444-4444-444444444444',
  now = new Date('2026-12-21T05:00:00.000Z');
const row = {
  id,
  actorId: member,
  action: 'UPDATE_VEHICLE',
  resourceType: 'vehicle',
  resourceId: id,
  occurredAt: now,
  actor: { id: member, organizationId: org, role: 'MANAGER', user: { name: 'Test Member' } },
  metadata: {
    from: 'AVAILABLE',
    to: 'IN_TRANSIT',
    licenseNumber: 'private',
    after: { vehicleId: id, cost: '120.00', description: 'private' },
    error: 'private',
  },
};
test('audit access and strict filters', () => {
  assert.deepEqual(AUDIT_ROLES, ['OWNER', 'ADMIN', 'MANAGER']);
  assert.deepEqual(validateFilters({}), {
    days: 30,
    page: 1,
    resource: 'ALL',
    actor: 'ALL',
    search: '',
  });
  assert.equal(validateFilters({ days: 'ALL', page: '3', actor: member }).page, 3);
  for (const q of [
    { organizationId: other },
    { days: '0' },
    { page: '-1' },
    { page: ['1'] },
    { resource: 'wrong' },
    { actor: 'wrong' },
    { q: 'x'.repeat(81) },
  ])
    assert.throws(() => validateFilters(q));
  assert.throws(() => validateId('wrong'));
});
test('only allowlisted structured details and current organization actor', () => {
  const details = safeMetadata({
    ...row.metadata,
    fields: ['name', 'licenseNumber', 'private', 'name'],
    source: 'secret',
    before: { amount: '25.50', recordedAt: now.toISOString(), phone: 'private', currency: 'INR' },
    status: 'private',
  });
  assert.deepEqual(details, {
    from: 'AVAILABLE',
    to: 'IN_TRANSIT',
    fields: ['name', 'licenseNumber'],
    before: { amount: '25.50', currency: 'INR', recordedAt: now.toISOString() },
    after: { vehicleId: id, cost: '120.00' },
    errorRecorded: true,
  });
  assert.deepEqual(
    safeMetadata({
      after: {
        amount: '=1+1',
        vehicleId: 'token',
        status: 'arbitrary',
        currency: 'abcdef',
        cost: Infinity,
      },
      to: { secret: 'x' },
    }),
    {},
  );
  assert.equal(serialize(row, other).actor, null);
  assert.equal(serialize(row, org).actor.name, 'Test Member');
  assert.equal(serialize({ ...row, action: '<private>', resourceId: 'private' }, org).action, 'UNKNOWN');
  assert.equal(serialize({ ...row, resourceId: 'not-uuid' }, org).resourceId, null);
});
test('list is tenant-scoped, paginated and metadata free; search escapes wildcards', async () => {
  const db = {
    auditLog: {
      findMany: async (args) => {
        assert.equal(args.where.organizationId, org);
        assert.equal(args.skip, 20);
        assert.equal(args.take, 21);
        assert.equal(args.select.metadata, undefined);
        assert.equal(args.where.resourceType.equals, 'VEHICLE');
        assert.equal(args.where.actorId, member);
        assert.equal(args.where.OR[0].action.contains, 'a\\%\\_');
        assert.equal(args.where.OR[3].actor.is.organizationId, org);
        assert.equal(args.where.occurredAt.gte.toISOString(), '2026-12-15T00:00:00.000Z');
        return Array(21).fill(row);
      },
      count: async ({ where }) => {
        assert.equal(where.organizationId, org);
        return 41;
      },
      findFirst: async ({ where }) => {
        assert.equal(where.organizationId, org);
        return { occurredAt: now };
      },
    },
    organizationMember: {
      findMany: async ({ where }) => {
        assert.deepEqual(where, { organizationId: org });
        return [row.actor];
      },
    },
    $transaction: async (fn) => fn(db),
  };
  const result = await createAuditHistory(db, () => now).list(
    org,
    validateFilters({ days: '7', page: '2', actor: member, resource: 'VEHICLE', q: 'a%_' }),
  );
  assert.equal(result.items.length, 20);
  assert.equal(result.hasNext, true);
  assert.equal(result.matching, 41);
  assert.equal(result.memberActions, 41);
  assert.equal(result.system, 0);
  assert.equal(result.items[0].metadata, undefined);
});
test('detail selects only tenant-owned records, strips metadata, rejects missing records', async () => {
  const service = createAuditHistory({
    auditLog: {
      findFirst: async ({ where, select }) => {
        assert.equal(where.id, id);
        assert.equal(select.metadata, true);
        return where.organizationId === org ? row : null;
      },
    },
  });
  assert.equal((await service.detail(org, id)).details.errorRecorded, true);
  await assert.rejects(
    () => service.detail(other, id),
    (e) => e.statusCode === 404 || e.status === 404,
  );
});
