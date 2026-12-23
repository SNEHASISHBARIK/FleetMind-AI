import { createHash } from 'node:crypto';
import { AuthError } from '../utils/authError.js';
import { validateId, validateVersion, validateSearch } from './fuelAnalyticsService.js';
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const conflict = (m, c) => new AuthError(409, m, c);
const missing = () => new AuthError(404, 'Maintenance record or vehicle not found.', 'NOT_FOUND');
export const STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
export const OPEN = ['SCHEDULED', 'IN_PROGRESS'];
const NEXT = {
  SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
const scope = (organizationId) => {
  if (!organizationId) throw Error('Organization required');
  return { organizationId };
};
function exact(obj, keys) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !keys.includes(k))
  )
    throw bad('Invalid maintenance request fields.');
}
const d = (v) => (v == null ? null : new Date(v).toISOString());
const str = (x) => (x == null ? null : String(x));
function parseDate(value) {
  const dt = new Date(typeof value === 'string' ? value : '');
  if (
    !Number.isFinite(dt.getTime()) ||
    dt.toISOString() !== value ||
    dt.getUTCFullYear() < 2000 ||
    dt.getUTCFullYear() > 2100
  )
    throw bad('Enter a valid scheduled date and time.');
  return dt;
}
function cost(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value))
    throw bad('Enter a valid non-negative cost in INR.');
  return value;
}
export function validateRecord(body, edit = false) {
  exact(
    body,
    edit
      ? ['description', 'scheduledAt', 'cost', 'version']
      : ['description', 'scheduledAt', 'vehicleId', 'cost'],
  );
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length < 3 || description.length > 500)
    throw bad('Enter a service description of 3–500 characters.');
  const fields = {
    description,
    scheduledAt: edit && body.scheduledAt === null ? null : parseDate(body.scheduledAt),
    cost: cost(body.cost ?? null),
  };
  return edit
    ? { ...fields, version: validateVersion(body.version) }
    : { ...fields, vehicleId: validateId(body.vehicleId) };
}
export function validateTransition(body) {
  exact(body, ['status', 'version']);
  if (!['IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(body.status))
    throw bad('Invalid maintenance status.');
  return { status: body.status, version: validateVersion(body.version) };
}
export function validateFilters(query) {
  exact(query, ['page', 'vehicleId', 'status']);
  const page = query.page ?? '1',
    status = query.status ?? 'ALL';
  if (
    typeof page !== 'string' ||
    !/^\d{1,4}$/.test(page) ||
    +page < 1 ||
    !['ALL', 'OVERDUE', ...STATUSES].includes(status)
  )
    throw bad('Invalid maintenance filters.');
  return {
    page: +page,
    status,
    vehicleId: query.vehicleId === undefined ? null : validateId(query.vehicleId),
  };
}
const vehicleSelect = { id: true, registrationNumber: true, name: true, status: true };
const select = {
  id: true,
  vehicleId: true,
  description: true,
  status: true,
  scheduledAt: true,
  completedAt: true,
  createdAt: true,
  cost: true,
  currency: true,
  vehicle: { select: vehicleSelect },
};
function fields(r) {
  return {
    vehicleId: r.vehicleId,
    description: r.description,
    status: r.status,
    scheduledAt: d(r.scheduledAt),
    completedAt: d(r.completedAt),
    cost: str(r.cost),
    currency: r.currency,
  };
}
export function version(r) {
  return createHash('sha256')
    .update(JSON.stringify([r.id, fields(r)]))
    .digest('hex');
}
export function serialize(r) {
  return { id: r.id, ...fields(r), vehicle: r.vehicle, createdAt: d(r.createdAt), version: version(r) };
}
async function mutate(db, fn) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 12000 });
    } catch (e) {
      if (e.code === 'P2034') {
        if (retry < 2) continue;
        throw conflict('Concurrent record change. Refresh and try again.', 'CONCURRENT_CHANGE');
      }
      if (e.code === 'P2025') throw missing();
      if (e.code === 'P2003')
        throw conflict('Referenced vehicle changed. Refresh and retry.', 'REFERENCE_CONFLICT');
      throw e;
    }
  }
}
export function createMaintenance(db, clock = () => new Date()) {
  async function audit(tx, org, actorId, action, row, before) {
    await tx.auditLog.create({
      data: {
        organizationId: org,
        actorId,
        action,
        resourceType: 'maintenance_record',
        resourceId: row.id,
        metadata: { before: before ? fields(before) : null, after: fields(row) },
      },
    });
  }
  async function current(tx, org, id, expected) {
    const row = await tx.maintenanceRecord.findFirst({ where: { ...scope(org), id }, select });
    if (!row) throw missing();
    if (row.currency !== 'INR')
      throw conflict('Non-INR records are read-only here.', 'CURRENCY_READ_ONLY');
    if (version(row) !== expected)
      throw conflict('Record changed. Refresh before modifying.', 'STALE_RECORD');
    return row;
  }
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
    async list(org, filter) {
      const now = clock(),
        base = { ...scope(org), ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}) },
        open = { ...base, status: { in: OPEN } },
        overdue = { ...open, scheduledAt: { lt: now } },
        upcoming = { ...open, scheduledAt: { gte: now, lte: new Date(now.getTime() + 7 * 86400000) } };
      const where =
        filter.status === 'OVERDUE'
          ? overdue
          : filter.status === 'ALL'
            ? base
            : { ...base, status: filter.status };
      return db.$transaction(
        async (tx) => {
          const [rows, total, groups, late, soon, spend] = await Promise.all([
            tx.maintenanceRecord.findMany({
              where,
              select,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              skip: (filter.page - 1) * 20,
              take: 21,
            }),
            tx.maintenanceRecord.count({ where }),
            tx.maintenanceRecord.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
            tx.maintenanceRecord.count({ where: overdue }),
            tx.maintenanceRecord.count({ where: upcoming }),
            tx.maintenanceRecord.groupBy({
              by: ['currency'],
              where: { ...base, status: 'COMPLETED', cost: { not: null } },
              _count: { _all: true },
              _sum: { cost: true },
              orderBy: { currency: 'asc' },
            }),
          ]);
          return {
            capturedAt: now.toISOString(),
            items: rows.slice(0, 20).map(serialize),
            total,
            page: filter.page,
            hasNext: rows.length > 20,
            counts: Object.fromEntries(
              STATUSES.map((s) => [s, groups.find((g) => g.status === s)?._count._all ?? 0]),
            ),
            overdue: late,
            upcoming: soon,
            costs: spend.map((g) => ({
              currency: g.currency,
              records: g._count._all,
              totalCost: str(g._sum.cost),
            })),
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
    async create(org, actorId, data) {
      if (!actorId) throw new AuthError(401, 'Membership required.', 'UNAUTHENTICATED');
      return mutate(db, async (tx) => {
        if (
          !(await tx.vehicle.findFirst({
            where: { ...scope(org), id: data.vehicleId },
            select: { id: true },
          }))
        )
          throw missing();
        if (
          await tx.maintenanceRecord.findFirst({
            where: {
              ...scope(org),
              vehicleId: data.vehicleId,
              description: data.description,
              scheduledAt: data.scheduledAt,
              status: { in: OPEN },
            },
            select: { id: true },
          })
        )
          throw conflict('An identical open service record exists.', 'DUPLICATE_MAINTENANCE');
        const row = await tx.maintenanceRecord.create({
          data: { ...scope(org), ...data, status: 'SCHEDULED', currency: 'INR' },
          select,
        });
        await audit(tx, org, actorId, 'CREATE_MAINTENANCE_RECORD', row, null);
        return serialize(row);
      });
    },
    async update(org, actorId, id, data) {
      if (!actorId) throw new AuthError(401, 'Membership required.', 'UNAUTHENTICATED');
      const { version: expected, ...changes } = data;
      return mutate(db, async (tx) => {
        const before = await current(tx, org, id, expected);
        if (before.status === 'CANCELLED')
          throw conflict('Cancelled records cannot be edited.', 'INVALID_STATUS');
        if (OPEN.includes(before.status) && !changes.scheduledAt)
          throw bad('Enter a scheduled date and time.');
        if (before.status === 'COMPLETED' && d(before.scheduledAt) !== d(changes.scheduledAt))
          throw conflict('The completed service schedule is locked.', 'INVALID_STATUS');
        if (
          OPEN.includes(before.status) &&
          (await tx.maintenanceRecord.findFirst({
            where: {
              ...scope(org),
              id: { not: id },
              vehicleId: before.vehicleId,
              description: changes.description,
              scheduledAt: changes.scheduledAt,
              status: { in: OPEN },
            },
            select: { id: true },
          }))
        )
          throw conflict('An identical open service record exists.', 'DUPLICATE_MAINTENANCE');
        const row = await tx.maintenanceRecord.update({
          where: { organizationId_id: { organizationId: org, id } },
          data: changes,
          select,
        });
        await audit(tx, org, actorId, 'UPDATE_MAINTENANCE_RECORD', row, before);
        return serialize(row);
      });
    },
    async transition(org, actorId, id, { status, version: expected }) {
      if (!actorId) throw new AuthError(401, 'Membership required.', 'UNAUTHENTICATED');
      return mutate(db, async (tx) => {
        const before = await current(tx, org, id, expected);
        if (!NEXT[before.status]?.includes(status))
          throw conflict('This service status change is not allowed.', 'INVALID_STATUS');
        const row = await tx.maintenanceRecord.update({
          where: { organizationId_id: { organizationId: org, id } },
          data: { status, ...(status === 'COMPLETED' ? { completedAt: clock() } : {}) },
          select,
        });
        await audit(tx, org, actorId, 'CHANGE_MAINTENANCE_STATUS', row, before);
        return serialize(row);
      });
    },
  };
}
export { validateId, validateSearch };
