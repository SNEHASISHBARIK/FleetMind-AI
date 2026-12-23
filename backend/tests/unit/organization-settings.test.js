import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOrganizationSettings,
  validateProfile,
  validateOrganization,
  validateMember,
  validateMemberId,
  validatePage,
} from '../../src/services/organizationSettingsService.js';
const org = '11111111-1111-1111-1111-111111111111',
  other = '22222222-2222-2222-2222-222222222222',
  userId = '33333333-3333-3333-3333-333333333333',
  owner = '44444444-4444-4444-4444-444444444444',
  target = '55555555-5555-5555-5555-555555555555';
const auth = { organization: { id: org }, user: { id: userId }, memberId: owner, role: 'OWNER' };
const prefs = { name: 'Updated fleet', timezone: 'Asia/Kolkata', currency: 'INR' };
const publicOrg = { id: org, name: 'Current fleet', slug: 'fleet-test' };
const memberRow = {
  id: target,
  role: 'VIEWER',
  isActive: true,
  joinedAt: '2026-12-21T00:00:00Z',
  user: { name: 'Test member', isActive: true },
};
function fake(role = 'OWNER', row = memberRow) {
  const calls = [];
  let organization = { ...publicOrg },
    settings = { timezone: 'UTC', currency: 'USD', preferences: { keep: true } },
    user = { id: userId, name: 'Before', email: 'local@example.test', passwordHash: 'never-return' };
  const select = (r, selected) =>
    Object.fromEntries(
      Object.keys(selected)
        .filter((k) => selected[k] === true)
        .map((k) => [k, r[k]]),
    );
  const db = {
    $transaction: async (fn, opt) => {
      calls.push(['transaction', opt]);
      return fn(db);
    },
    organizationMember: {
      findFirst: async ({ where }) => {
        assert.equal(where.organizationId, org);
        if (where.id === owner) {
          assert.equal(where.userId, userId);
          assert.equal(where.isActive, true);
          return { id: owner, role };
        }
        return where.id === target ? row : null;
      },
      findMany: async ({ where, skip, take }) => {
        assert.deepEqual(where, { organizationId: org });
        assert.equal(skip, 20);
        assert.equal(take, 21);
        return [row];
      },
      count: async ({ where }) => {
        assert.deepEqual(where, { organizationId: org });
        return 21;
      },
      updateMany: async ({ where, data }) => {
        assert.equal(where.organizationId, org);
        assert.equal(where.id, target);
        assert.deepEqual(where.role, { not: 'OWNER' });
        calls.push(['member', data]);
        return { count: 1 };
      },
    },
    user: {
      findUniqueOrThrow: async ({ where, select: s }) => {
        assert.equal(where.id, userId);
        return select(user, s);
      },
      update: async ({ where, data, select: s }) => {
        assert.equal(where.id, userId);
        calls.push(['user', data]);
        user = { ...user, ...data };
        return select(user, s);
      },
    },
    organization: {
      findUniqueOrThrow: async ({ where, select: s }) => {
        assert.equal(where.id, org);
        return select(organization, s);
      },
      update: async ({ where, data, select: s }) => {
        assert.equal(where.id, org);
        calls.push(['organization', data]);
        organization = { ...organization, ...data };
        return select(organization, s);
      },
    },
    organizationSettings: {
      findUnique: async ({ where, select: s }) => {
        assert.equal(where.organizationId, org);
        return select(settings, s);
      },
      upsert: async ({ where, create, update, select: s }) => {
        assert.equal(where.organizationId, org);
        assert.equal(create.organizationId, org);
        assert.equal(update.preferences, undefined);
        calls.push(['settings', update]);
        settings = { ...settings, ...update };
        return select(settings, s);
      },
    },
    auditLog: {
      create: async ({ data }) => {
        assert.equal(data.organizationId, org);
        assert.equal(data.actorId, owner);
        calls.push(['audit', data]);
      },
    },
  };
  return { db, calls };
}
test('strict input validation and permitted defaults', () => {
  assert.deepEqual(validateProfile({ name: '  Snehasish  ' }), { name: 'Snehasish' });
  assert.deepEqual(validateOrganization(prefs), prefs);
  assert.equal(
    validateOrganization({ ...prefs, timezone: 'America/Chicago', currency: 'CHF' }).currency,
    'CHF',
  );
  for (const b of [
    { name: 'A' },
    { name: 'A\nB' },
    { name: 'Test', role: 'OWNER' },
    { name: 'Test', userId: other },
  ])
    assert.throws(() => validateProfile(b));
  for (const b of [
    { ...prefs, organizationId: other },
    { ...prefs, timezone: 'fake-zone' },
    { ...prefs, currency: 'BTC' },
    { ...prefs, timezone: [] },
  ])
    assert.throws(() => validateOrganization(b));
  for (const b of [
    { role: 'OWNER', isActive: true },
    { role: 'ADMIN', isActive: 'false' },
    { role: 'VIEWER', isActive: true, userId: other },
  ])
    assert.throws(() => validateMember(b));
  assert.equal(validateMemberId(target), target);
  assert.throws(() => validateMemberId('bad'));
  assert.throws(() => validatePage({ organizationId: other }));
  assert.equal(validatePage({ page: '2' }), 2);
});
test('profile only changes own name, audits once, never returns password', async () => {
  const { db, calls } = fake('VIEWER'),
    service = createOrganizationSettings(db);
  const result = await service.get(auth);
  assert.equal(result.user.passwordHash, undefined);
  assert.equal(result.canManageOrganization, false);
  assert.equal(result.settings.preferences, undefined);
  const updated = await service.profile(auth, { name: 'After' });
  assert.equal(updated.name, 'After');
  assert.equal(updated.passwordHash, undefined);
  await service.profile(auth, { name: 'After' });
  assert.equal(calls.filter((x) => x[0] === 'user').length, 1);
  const audit = calls.find((x) => x[0] === 'audit')[1];
  assert.equal(audit.resourceId, userId);
  assert.deepEqual(audit.metadata, { fields: ['name'] });
});
test('settings writes require real database owner/admin and preserve preferences/slug', async () => {
  const { db, calls } = fake('ADMIN'),
    s = createOrganizationSettings(db);
  const result = await s.organization(auth, prefs);
  assert.equal(result.organization.slug, 'fleet-test');
  assert.equal(result.settings.currency, 'INR');
  await s.organization(auth, prefs);
  assert.equal(calls.filter((x) => x[0] === 'audit').length, 1);
  assert.deepEqual(calls.find((x) => x[0] === 'organization')[1], { name: 'Updated fleet' });
  const f = fake('VIEWER');
  await assert.rejects(
    () => createOrganizationSettings(f.db).organization(auth, prefs),
    (e) => e.status === 403,
  );
  assert.equal(f.calls.filter((x) => x[0] === 'audit').length, 0);
});
test('admin sees own organization roster only, cannot manage membership', async () => {
  const { db, calls } = fake('ADMIN'),
    s = createOrganizationSettings(db);
  const list = await s.members(auth, 2);
  assert.equal(list.total, 21);
  assert.equal(list.canManageMembers, false);
  assert.equal(list.items[0].name, 'Test member');
  await assert.rejects(
    () => s.member(auth, target, { role: 'MANAGER', isActive: true }),
    (e) => e.status === 403,
  );
  assert.equal(
    calls.some((c) => c[0] === 'member'),
    false,
  );
});
test('owner changes existing non-owner membership only, protected owner/self and missing target', async () => {
  const { db, calls } = fake(),
    s = createOrganizationSettings(db);
  const result = await s.member(auth, target, { role: 'MANAGER', isActive: false });
  assert.equal(result.isActive, false);
  assert.equal(result.role, 'MANAGER');
  assert.deepEqual(calls.find((c) => c[0] === 'member')[1], { role: 'MANAGER', isActive: false });
  assert.equal(calls.find((c) => c[0] === 'audit')[1].resourceId, target);
  await assert.rejects(
    () => s.member(auth, owner, { role: 'VIEWER', isActive: false }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    () => s.member(auth, other, { role: 'VIEWER', isActive: false }),
    (e) => e.status === 404,
  );
  const f = fake('OWNER', { ...memberRow, role: 'OWNER' });
  await assert.rejects(
    () => createOrganizationSettings(f.db).member(auth, target, { role: 'VIEWER', isActive: false }),
    (e) => e.status === 403,
  );
  assert.equal(
    f.calls.some((c) => c[0] === 'member'),
    false,
  );
});
