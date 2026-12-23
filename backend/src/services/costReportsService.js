import { createHash } from 'node:crypto';
import { AuthError } from '../utils/authError.js';
import { makePeriod } from './fleetAnalyticsService.js';
export const CATEGORIES = ['FUEL', 'MAINTENANCE', 'TOLL', 'SALARY', 'INSURANCE', 'OTHER'];
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const conflict = (m, c) => new AuthError(409, m, c);
const missing = () => new AuthError(404, 'Expense or vehicle not found.', 'NOT_FOUND');
const scope = (organizationId) => {
  if (typeof organizationId !== 'string' || !organizationId) throw Error('Organization required');
  return { organizationId };
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function validateId(v) {
  if (typeof v !== 'string' || !uuid.test(v)) throw bad('Invalid record or vehicle ID.');
  return v;
}
function exact(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !keys.includes(k)))
    throw bad('Invalid expense request fields.');
}
function validateVersion(v) {
  if (typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v))
    throw bad('Reload the record before modifying it.');
  return v;
}
export function validateExpense(body, edit = false, now = new Date()) {
  exact(body, [
    'vehicleId',
    'category',
    'description',
    'amount',
    'incurredAt',
    ...(edit ? ['version'] : []),
  ]);
  if (!CATEGORIES.includes(body.category)) throw bad('Select an expense category.');
  if (
    typeof body.amount !== 'string' ||
    !/^\d{1,12}(?:\.\d{1,2})?$/.test(body.amount) ||
    Number(body.amount) <= 0
  )
    throw bad('Enter a positive INR amount with at most 2 decimal places.');
  if (
    body.description != null &&
    (typeof body.description !== 'string' || body.description.length > 500)
  )
    throw bad('Enter a description of up to 500 characters.');
  const incurredAt = new Date(typeof body.incurredAt === 'string' ? body.incurredAt : '');
  if (
    !Number.isFinite(incurredAt.getTime()) ||
    incurredAt.toISOString() !== body.incurredAt ||
    incurredAt.getUTCFullYear() < 2000 ||
    incurredAt > now
  )
    throw bad('Enter a valid expense date, not in the future.');
  return {
    vehicleId: body.vehicleId == null ? null : validateId(body.vehicleId),
    category: body.category,
    description: body.description?.trim() || null,
    amount: body.amount,
    incurredAt,
    ...(edit ? { version: validateVersion(body.version) } : {}),
  };
}
export function validateDelete(body) {
  exact(body, ['version']);
  return validateVersion(body.version);
}
export function validateFilters(q) {
  exact(q, ['days', 'page', 'vehicleId', 'category']);
  const days = q.days ?? '30',
    page = q.page ?? '1',
    category = q.category ?? 'ALL';
  if (
    !['7', '30', '90'].includes(days) ||
    typeof page !== 'string' ||
    !/^\d{1,4}$/.test(page) ||
    +page < 1 ||
    !['ALL', ...CATEGORIES].includes(category)
  )
    throw bad('Invalid cost report filters.');
  return {
    days: +days,
    page: +page,
    category,
    vehicleId:
      q.vehicleId === undefined
        ? null
        : q.vehicleId === 'UNASSIGNED'
          ? 'UNASSIGNED'
          : validateId(q.vehicleId),
  };
}
export function validateSearch(q) {
  exact(q, ['q']);
  const term = q.q ?? '';
  if (typeof term !== 'string' || term.length > 80) throw bad('Search up to 80 characters.');
  return term.trim();
}
const vehicleSelect = { id: true, registrationNumber: true, name: true, status: true };
const select = {
  id: true,
  vehicleId: true,
  category: true,
  description: true,
  amount: true,
  currency: true,
  incurredAt: true,
  vehicle: { select: vehicleSelect },
};
const str = (x) => (x == null ? null : String(x));
const fields = (r) => ({
  vehicleId: r.vehicleId,
  category: r.category,
  description: r.description,
  amount: str(r.amount),
  currency: r.currency,
  incurredAt: new Date(r.incurredAt).toISOString(),
});
export function version(r) {
  return createHash('sha256')
    .update(JSON.stringify([r.id, fields(r)]))
    .digest('hex');
}
const serialize = (r) => ({ id: r.id, vehicle: r.vehicle, ...fields(r), version: version(r) });
const totals = (rows, field) =>
  rows.map((r) => ({ currency: r.currency, records: r._count._all, amount: str(r._sum[field]) }));
async function mutate(db, fn) {
  for (let i = 0; i < 3; i++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 12000 });
    } catch (e) {
      if (e.code === 'P2034') {
        if (i < 2) continue;
        throw conflict('Concurrent change. Refresh and retry.', 'CONCURRENT_CHANGE');
      }
      if (e.code === 'P2025') throw missing();
      if (e.code === 'P2003')
        throw conflict('Referenced record changed. Refresh and retry.', 'REFERENCE_CONFLICT');
      throw e;
    }
  }
}
export function createCostReports(db, clock = () => new Date()) {
  return {
    async options(org, q) {
      const rows = await db.vehicle.findMany({
        where: {
          ...scope(org),
          ...(q
            ? {
                OR: [
                  { registrationNumber: { contains: q, mode: 'insensitive' } },
                  { name: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        select: vehicleSelect,
        orderBy: [{ registrationNumber: 'asc' }, { id: 'asc' }],
        take: 101,
      });
      return { items: rows.slice(0, 100), more: rows.length > 100 };
    },
    async list(org, f) {
      const now = clock(),
        period = makePeriod(f.days, now),
        range = { gte: period.start, lte: now };
      const selected = {
        ...scope(org),
        ...(f.vehicleId ? { vehicleId: f.vehicleId === 'UNASSIGNED' ? null : f.vehicleId } : {}),
      };
      const where = {
        ...selected,
        incurredAt: range,
        ...(f.category === 'ALL' ? {} : { category: f.category }),
      };
      const sourceWhere = {
        ...scope(org),
        ...(f.vehicleId && f.vehicleId !== 'UNASSIGNED' ? { vehicleId: f.vehicleId } : {}),
      };
      return db.$transaction(
        async (tx) => {
          const grouped = (model, by, where, field) =>
            model.groupBy({
              by,
              where,
              _count: { _all: true },
              _sum: { [field]: true },
              orderBy: by.map((k) => ({ [k]: 'asc' })),
            });
          const [items, records, ledger, categories, fuel, maintenance] = await Promise.all([
            tx.expense.findMany({
              where,
              select,
              orderBy: [{ incurredAt: 'desc' }, { id: 'desc' }],
              skip: (f.page - 1) * 20,
              take: 21,
            }),
            tx.expense.count({ where }),
            grouped(tx.expense, ['currency'], where, 'amount'),
            grouped(tx.expense, ['currency', 'category'], where, 'amount'),
            f.vehicleId === 'UNASSIGNED'
              ? []
              : grouped(tx.fuelRecord, ['currency'], { ...sourceWhere, recordedAt: range }, 'totalCost'),
            f.vehicleId === 'UNASSIGNED'
              ? []
              : grouped(
                  tx.maintenanceRecord,
                  ['currency'],
                  { ...sourceWhere, status: 'COMPLETED', completedAt: range, cost: { not: null } },
                  'cost',
                ),
          ]);
          return {
            capturedAt: now.toISOString(),
            page: f.page,
            hasNext: items.length > 20,
            records,
            items: items.slice(0, 20).map(serialize),
            ledger: totals(ledger, 'amount'),
            categories: categories.map((r) => ({
              currency: r.currency,
              category: r.category,
              records: r._count._all,
              amount: str(r._sum.amount),
            })),
            fuel: totals(fuel, 'totalCost'),
            maintenance: totals(maintenance, 'cost'),
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
    async save(org, actorId, data, id = null) {
      const tenant = scope(org),
        { version: expected, ...values } = data;
      return mutate(db, async (tx) => {
        const before = id ? await tx.expense.findFirst({ where: { ...tenant, id }, select }) : null;
        if (id && !before) throw missing();
        if (before && before.currency !== 'INR')
          throw conflict('Non-INR records are read-only here.', 'CURRENCY_READ_ONLY');
        if (before && version(before) !== expected)
          throw conflict('Record changed. Refresh before editing.', 'STALE_RECORD');
        if (
          values.vehicleId &&
          !(await tx.vehicle.findFirst({
            where: { ...tenant, id: values.vehicleId },
            select: { id: true },
          }))
        )
          throw missing();
        const fieldsToSave = { ...values, currency: 'INR' };
        if (
          await tx.expense.findFirst({
            where: { ...tenant, ...fieldsToSave, ...(id ? { id: { not: id } } : {}) },
            select: { id: true },
          })
        )
          throw conflict('An identical expense already exists.', 'DUPLICATE_EXPENSE');
        const row = id
          ? await tx.expense.update({
              where: { organizationId_id: { organizationId: org, id } },
              data: fieldsToSave,
              select,
            })
          : await tx.expense.create({ data: { ...tenant, ...fieldsToSave }, select });
        await tx.auditLog.create({
          data: {
            ...tenant,
            actorId,
            action: id ? 'EXPENSE_UPDATED' : 'EXPENSE_CREATED',
            resourceType: 'expense',
            resourceId: row.id,
            metadata: { before: before ? fields(before) : null, after: fields(row) },
          },
        });
        return serialize(row);
      });
    },
    async remove(org, actorId, id, expected) {
      return mutate(db, async (tx) => {
        const tenant = scope(org),
          row = await tx.expense.findFirst({ where: { ...tenant, id }, select });
        if (!row) throw missing();
        if (row.currency !== 'INR')
          throw conflict('Non-INR records are read-only here.', 'CURRENCY_READ_ONLY');
        if (version(row) !== expected)
          throw conflict('Record changed. Refresh before deleting.', 'STALE_RECORD');
        await tx.expense.delete({ where: { organizationId_id: { organizationId: org, id } } });
        await tx.auditLog.create({
          data: {
            ...tenant,
            actorId,
            action: 'EXPENSE_DELETED',
            resourceType: 'expense',
            resourceId: id,
            metadata: { before: fields(row) },
          },
        });
        return { id };
      });
    },
  };
}
