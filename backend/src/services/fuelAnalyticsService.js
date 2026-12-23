import { createHash } from 'node:crypto';
import { AuthError } from '../utils/authError.js';
import { makePeriod } from './fleetAnalyticsService.js';
const bad = (message) => new AuthError(400, message, 'VALIDATION_ERROR');
const conflict = (message, code) => new AuthError(409, message, code);
const missing = () => new AuthError(404, 'Fuel record or vehicle not found.', 'NOT_FOUND');
const scope = (organizationId) => {
  if (!organizationId) throw Error('Organization required');
  return { organizationId };
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw bad('Invalid record or vehicle ID.');
  return value;
}
function exact(obj, keys) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !keys.includes(k))
  )
    throw bad('Invalid fuel request fields.');
}
function decimal(value, whole, fraction, label, positive = false) {
  if (
    typeof value !== 'string' ||
    !new RegExp('^\\d{1,' + whole + '}(?:\\.\\d{1,' + fraction + '})?$').test(value) ||
    !Number.isFinite(Number(value)) ||
    (positive && Number(value) <= 0)
  )
    throw bad('Enter a valid ' + label + '.');
  return value;
}
export function validateVersion(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    throw bad('Reload the record before modifying it.');
  return value;
}
export function validateFuel(body, edit = false, now = new Date()) {
  exact(body, [
    'vehicleId',
    'litres',
    'totalCost',
    'odometerKm',
    'recordedAt',
    ...(edit ? ['version'] : []),
  ]);
  const date = new Date(typeof body.recordedAt === 'string' ? body.recordedAt : '');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString() !== body.recordedAt ||
    date.getUTCFullYear() < 2000 ||
    date > now
  )
    throw bad('Enter a valid purchase date and time, not in the future.');
  return {
    vehicleId: validateId(body.vehicleId),
    litres: decimal(body.litres, 9, 3, 'fuel quantity (positive litres)', true),
    totalCost: decimal(body.totalCost, 12, 2, 'total cost (INR)'),
    odometerKm: body.odometerKm == null ? null : decimal(body.odometerKm, 10, 2, 'odometer'),
    recordedAt: date,
    ...(edit ? { version: validateVersion(body.version) } : {}),
  };
}
export function validateDelete(body) {
  exact(body, ['version']);
  return validateVersion(body.version);
}
export function validateFilters(query) {
  exact(query, ['days', 'page', 'vehicleId']);
  const days = query.days ?? '30',
    page = query.page ?? '1';
  if (
    !['7', '30', '90'].includes(days) ||
    typeof page !== 'string' ||
    !/^\d{1,4}$/.test(page) ||
    +page < 1
  )
    throw bad('Invalid period or page.');
  return { days: +days, page: +page, vehicleId: query.vehicleId ? validateId(query.vehicleId) : null };
}
export function validateSearch(query) {
  exact(query, ['q']);
  const q = query.q ?? '';
  if (typeof q !== 'string' || q.length > 80) throw bad('Search up to 80 characters.');
  return q.trim();
}
const vehicleSelect = { id: true, registrationNumber: true, name: true, status: true };
const select = {
  id: true,
  vehicleId: true,
  litres: true,
  totalCost: true,
  currency: true,
  odometerKm: true,
  recordedAt: true,
  vehicle: { select: vehicleSelect },
};
const str = (x) => (x == null ? null : String(x));
export function version(r) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        r.id,
        r.vehicleId,
        str(r.litres),
        str(r.totalCost),
        r.currency,
        str(r.odometerKm),
        new Date(r.recordedAt).toISOString(),
      ]),
    )
    .digest('hex');
}
export function serialize(r) {
  return {
    id: r.id,
    vehicleId: r.vehicleId,
    vehicle: r.vehicle,
    litres: str(r.litres),
    totalCost: str(r.totalCost),
    currency: r.currency,
    odometerKm: str(r.odometerKm),
    recordedAt: new Date(r.recordedAt).toISOString(),
    version: version(r),
  };
}
const auditFields = (r) => ({
  vehicleId: r.vehicleId,
  litres: str(r.litres),
  totalCost: str(r.totalCost),
  currency: r.currency,
  odometerKm: str(r.odometerKm),
  recordedAt: new Date(r.recordedAt).toISOString(),
});
async function mutate(db, fn) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 12000 });
    } catch (e) {
      if (e.code === 'P2034') {
        if (retry < 2) continue;
        throw conflict('Concurrent change. Refresh and try again.', 'CONCURRENT_CHANGE');
      }
      if (e.code === 'P2025') throw missing();
      if (e.code === 'P2003')
        throw conflict('Referenced record changed. Refresh and try again.', 'REFERENCE_CONFLICT');
      throw e;
    }
  }
}
export function createFuelAnalytics(db, clock = () => new Date()) {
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
        period = makePeriod(filter.days, now),
        where = {
          ...scope(org),
          recordedAt: { gte: period.start, lte: now },
          ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}),
        };
      return db.$transaction(
        async (tx) => {
          const [items, summary, groups, activity] = await Promise.all([
            tx.fuelRecord.findMany({
              where,
              select,
              orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
              skip: (filter.page - 1) * 20,
              take: 21,
            }),
            tx.fuelRecord.aggregate({ where, _count: { _all: true }, _sum: { litres: true } }),
            tx.fuelRecord.groupBy({
              by: ['currency'],
              where,
              _count: { _all: true },
              _sum: { litres: true, totalCost: true },
              orderBy: { currency: 'asc' },
            }),
            tx.$queryRaw`SELECT to_char("recordedAt",'YYYY-MM-DD') AS day, sum(litres) AS litres FROM "fuel_records"
      WHERE "organizationId"=${org}::uuid AND "recordedAt">=${period.start} AND "recordedAt"<=${now}
      AND (${filter.vehicleId}::uuid IS NULL OR "vehicleId"=${filter.vehicleId}::uuid) GROUP BY day ORDER BY day`,
          ]);
          const byDay = new Map(activity.map((r) => [r.day, Number(r.litres)]));
          return {
            capturedAt: now.toISOString(),
            page: filter.page,
            hasNext: items.length > 20,
            items: items.slice(0, 20).map(serialize),
            records: summary._count._all,
            litres: str(summary._sum.litres),
            currencies: groups.map((g) => ({
              currency: g.currency,
              records: g._count._all,
              litres: str(g._sum.litres),
              totalCost: str(g._sum.totalCost),
            })),
            daily: period.dayKeys.map((day) => ({ day, litres: byDay.get(day) ?? 0 })),
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
    async save(org, actorId, data, id = null) {
      const where = scope(org),
        { version: expected, ...fields } = data;
      return mutate(db, async (tx) => {
        const before = id ? await tx.fuelRecord.findFirst({ where: { ...where, id }, select }) : null;
        if (id && !before) throw missing();
        if (before && before.currency !== 'INR')
          throw conflict('Non-INR records are read-only here.', 'CURRENCY_READ_ONLY');
        if (before && version(before) !== expected)
          throw conflict('Record changed. Refresh before editing.', 'STALE_RECORD');
        if (
          !(await tx.vehicle.findFirst({
            where: { ...where, id: fields.vehicleId },
            select: { id: true },
          }))
        )
          throw missing();
        const values = { ...fields, currency: 'INR' };
        if (
          await tx.fuelRecord.findFirst({
            where: { ...where, ...values, ...(id ? { id: { not: id } } : {}) },
            select: { id: true },
          })
        )
          throw conflict('An identical fuel purchase already exists.', 'DUPLICATE_FUEL_RECORD');
        const row = id
          ? await tx.fuelRecord.update({
              where: { organizationId_id: { organizationId: org, id } },
              data: values,
              select,
            })
          : await tx.fuelRecord.create({ data: { ...where, ...values }, select });
        await tx.auditLog.create({
          data: {
            ...where,
            actorId,
            action: id ? 'FUEL_RECORD_UPDATED' : 'FUEL_RECORD_CREATED',
            resourceType: 'fuel_record',
            resourceId: row.id,
            metadata: { before: before ? auditFields(before) : null, after: auditFields(row) },
          },
        });
        return serialize(row);
      });
    },
    async remove(org, actorId, id, expected) {
      const where = scope(org);
      return mutate(db, async (tx) => {
        const row = await tx.fuelRecord.findFirst({ where: { ...where, id }, select });
        if (!row) throw missing();
        if (row.currency !== 'INR')
          throw conflict('Non-INR records are read-only here.', 'CURRENCY_READ_ONLY');
        if (version(row) !== expected)
          throw conflict('Record changed. Refresh before deleting.', 'STALE_RECORD');
        await tx.fuelRecord.delete({ where: { organizationId_id: { organizationId: org, id } } });
        await tx.auditLog.create({
          data: {
            ...where,
            actorId,
            action: 'FUEL_RECORD_DELETED',
            resourceType: 'fuel_record',
            resourceId: id,
            metadata: { before: auditFields(row) },
          },
        });
        return { id };
      });
    },
  };
}
