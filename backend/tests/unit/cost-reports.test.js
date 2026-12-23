import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCostReports,
  validateExpense,
  validateSearch,
  validateFilters,
  validateDelete,
  version,
} from '../../src/services/costReportsService.js';
const org = '11111111-1111-1111-1111-111111111111',
  vehicleId = '22222222-2222-2222-2222-222222222222',
  id = '33333333-3333-3333-3333-333333333333',
  now = new Date('2026-12-21T10:00:00.000Z'),
  incurredAt = '2026-12-21T09:00:00.000Z';
const body = {
  vehicleId,
  category: 'TOLL',
  amount: '500.25',
  description: '  Highway toll  ',
  incurredAt,
};
test('expense validation rejects invalid amount, dates, category and tenant injection', () => {
  const data = validateExpense(body, false, now);
  assert.equal(data.description, 'Highway toll');
  assert.equal(data.amount, '500.25');
  for (const patch of [
    { organizationId: org },
    { currency: 'USD' },
    { category: 'BAD' },
    { amount: '0' },
    { amount: '-1' },
    { amount: '1.234' },
    { amount: '1e6' },
    { amount: 50 },
    { amount: '1000000000000' },
    { incurredAt: '2026-12-22T00:00:00.000Z' },
    { incurredAt: '2026-12-21' },
    { description: 'a'.repeat(501) },
    { description: {} },
    { vehicleId: 'bad' },
  ]) {
    assert.throws(() => validateExpense({ ...body, ...patch }, false, now), {
      code: 'VALIDATION_ERROR',
    });
  }
  assert.equal(
    validateExpense({ ...body, vehicleId: null, description: null }, false, now).vehicleId,
    null,
  );
  assert.deepEqual(
    validateFilters({ days: '7', page: '2', vehicleId: 'UNASSIGNED', category: 'TOLL' }),
    { days: 7, page: 2, vehicleId: 'UNASSIGNED', category: 'TOLL' },
  );
  for (const q of [
    { organizationId: org },
    { days: '1' },
    { page: '0' },
    { category: 'bad' },
    { vehicleId: '' },
    { vehicleId: [] },
    { page: ['1'] },
  ])
    assert.throws(() => validateFilters(q), { code: 'VALIDATION_ERROR' });
  assert.throws(() => validateDelete({ version: 'bad' }));
  assert.equal(validateSearch({ q: ' ABC ' }), 'ABC');
});
test('scoped expense mutations, duplicate prevention, audit and stale-version rejection', async () => {
  let row = null,
    vehicleExists = true,
    duplicate = false,
    events = [];
  const scoped = (w) => assert.equal(w.organizationId, org);
  const tx = {
    expense: {
      findFirst: async ({ where }) => {
        scoped(where);
        return where.id === id ? row : duplicate ? { id } : null;
      },
      create: async ({ data }) => {
        scoped(data);
        row = { id, vehicle: null, ...data };
        return row;
      },
      update: async ({ where, data }) => {
        assert.deepEqual(where.organizationId_id, { organizationId: org, id });
        row = { ...row, ...data };
        return row;
      },
      delete: async ({ where }) => {
        assert.deepEqual(where.organizationId_id, { organizationId: org, id });
        row = null;
      },
    },
    vehicle: {
      findFirst: async ({ where }) => {
        scoped(where);
        return vehicleExists ? { id: vehicleId } : null;
      },
    },
    auditLog: {
      create: async ({ data }) => {
        scoped(data);
        assert.equal(data.actorId, 'member');
        events.push(data);
      },
    },
  };
  const svc = createCostReports(
    {
      $transaction: async (fn, opts) => {
        assert.equal(opts.isolationLevel, 'Serializable');
        return fn(tx);
      },
    },
    () => now,
  );
  vehicleExists = false;
  await assert.rejects(svc.save(org, 'member', validateExpense(body, false, now)), { status: 404 });
  vehicleExists = true;
  const first = await svc.save(org, 'member', validateExpense(body, false, now));
  assert.equal(first.currency, 'INR');
  assert.equal(first.amount, '500.25');
  duplicate = true;
  await assert.rejects(svc.save(org, 'member', validateExpense(body, false, now)), {
    code: 'DUPLICATE_EXPENSE',
  });
  duplicate = false;
  const second = await svc.save(
    org,
    'member',
    validateExpense({ ...body, vehicleId: null, amount: '600', version: first.version }, true, now),
    id,
  );
  assert.notEqual(first.version, second.version);
  await assert.rejects(svc.remove(org, 'member', id, first.version), { code: 'STALE_RECORD' });
  row.currency = 'USD';
  await assert.rejects(svc.remove(org, 'member', id, version(row)), { code: 'CURRENCY_READ_ONLY' });
  row.currency = 'INR';
  await svc.remove(org, 'member', id, second.version);
  assert.equal(row, null);
  assert.deepEqual(
    events.map((e) => e.action),
    ['EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED'],
  );
  assert.equal(events[1].metadata.before.amount, '500.25');
});
test('separate ledgers use tenant and date scopes; category applies to expenses only', async () => {
  const calls = [];
  const record = (table, args, result) => {
    calls.push({ table, ...args });
    assert.equal(args.where.organizationId, org);
    return result;
  };
  const tx = {
    expense: {
      findMany: async (args) => record('expenseRows', args, []),
      count: async (args) => record('expenseCount', args, 2),
      groupBy: async (args) =>
        record(
          'expenseGroup',
          args,
          args.by.includes('category')
            ? [
                { currency: 'INR', category: 'TOLL', _count: { _all: 1 }, _sum: { amount: '500.25' } },
                { currency: 'USD', category: 'TOLL', _count: { _all: 1 }, _sum: { amount: '12.50' } },
              ]
            : [
                { currency: 'INR', _count: { _all: 1 }, _sum: { amount: '500.25' } },
                { currency: 'USD', _count: { _all: 1 }, _sum: { amount: '12.50' } },
              ],
        ),
    },
    fuelRecord: {
      groupBy: async (args) =>
        record('fuel', args, [{ currency: 'INR', _count: { _all: 1 }, _sum: { totalCost: '6000' } }]),
    },
    maintenanceRecord: {
      groupBy: async (args) =>
        record('maintenance', args, [{ currency: 'INR', _count: { _all: 1 }, _sum: { cost: '3000' } }]),
    },
  };
  const svc = createCostReports(
    {
      $transaction: async (fn, opts) => {
        assert.equal(opts.isolationLevel, 'RepeatableRead');
        return fn(tx);
      },
    },
    () => now,
  );
  const list = await svc.list(
    org,
    validateFilters({ days: '7', page: '2', vehicleId, category: 'TOLL' }),
  );
  assert.equal(list.records, 2);
  assert.equal(list.ledger.length, 2);
  assert.equal(list.ledger[0].amount, '500.25');
  assert.equal(list.fuel[0].amount, '6000');
  assert.equal(list.maintenance[0].amount, '3000');
  assert.equal(calls[0].skip, 20);
  assert.equal(calls[0].take, 21);
  const expenseCalls = calls.filter((c) => c.table.startsWith('expense'));
  assert.ok(expenseCalls.every((c) => c.where.category === 'TOLL' && c.where.vehicleId === vehicleId));
  assert.equal(calls.find((c) => c.table === 'fuel').where.category, undefined);
  assert.deepEqual(calls.find((c) => c.table === 'maintenance').where.cost, { not: null });
  assert.equal(calls.find((c) => c.table === 'maintenance').where.status, 'COMPLETED');
  calls.length = 0;
  const all = await svc.list(org, validateFilters({ vehicleId: 'UNASSIGNED' }));
  assert.equal(all.fuel.length, 0);
  assert.equal(all.maintenance.length, 0);
  assert.ok(calls.every((c) => c.where.vehicleId === null));
});
test('serialization conflict retries bounded and vehicle search scoped', async () => {
  let tries = 0;
  const svc = createCostReports({
    $transaction: async () => {
      tries++;
      throw { code: 'P2034' };
    },
    vehicle: {
      findMany: async ({ where, take }) => {
        assert.equal(where.organizationId, org);
        assert.equal(take, 101);
        assert.equal(where.OR[0].registrationNumber.contains, 'TEST');
        return [];
      },
    },
  });
  await assert.rejects(svc.save(org, 'member', validateExpense(body, false, now)), {
    code: 'CONCURRENT_CHANGE',
  });
  assert.equal(tries, 3);
  assert.deepEqual(await svc.options(org, 'TEST'), { items: [], more: false });
});
