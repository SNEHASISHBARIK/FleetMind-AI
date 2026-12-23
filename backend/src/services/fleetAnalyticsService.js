import { AuthError } from '../utils/authError.js';
export const STATUSES = {
  vehicles: ['AVAILABLE', 'IN_TRANSIT', 'MAINTENANCE', 'INACTIVE'],
  drivers: ['AVAILABLE', 'ON_DUTY', 'ON_LEAVE', 'INACTIVE'],
  shipments: ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED', 'DELIVERED', 'CANCELLED'],
  routes: ['DRAFT', 'PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED'],
};
const OPEN = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
const OPEN_MAINT = ['SCHEDULED', 'IN_PROGRESS'];
const DAY = 86400000;
const bad = () => new AuthError(400, 'Invalid analytics filters.', 'VALIDATION_ERROR');
const scope = (org) => {
  if (typeof org !== 'string' || !org) throw Error('Organization required');
  return { organizationId: org };
};
const n = (x) => Number(x ?? 0);
const nullable = (x) => (x == null ? null : Number(x));
const total = (map) => Object.values(map).reduce((a, b) => a + b, 0);
export function validateFilters(q, table = false) {
  const allowed = table ? ['days', 'page', 'status'] : ['days'];
  if (Object.keys(q).some((k) => !allowed.includes(k))) throw bad();
  const days = q.days ?? '30';
  if (!['7', '30', '90'].includes(days)) throw bad();
  if (table && q.status !== undefined && !['ALL', ...STATUSES.vehicles].includes(q.status)) throw bad();
  const page = q.page ?? '1';
  if (typeof page !== 'string' || !/^\d{1,4}$/.test(page) || Number(page) < 1) throw bad();
  return { days: Number(days), page: Number(page), status: table ? (q.status ?? 'ALL') : 'ALL' };
}
export function makePeriod(days, now) {
  if (![7, 30, 90].includes(days) || !(now instanceof Date) || !Number.isFinite(now.getTime()))
    throw bad();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = new Date(midnight - (days - 1) * DAY);
  return {
    start,
    end: now,
    days,
    dayKeys: Array.from({ length: days }, (_, i) =>
      new Date(start.getTime() + i * DAY).toISOString().slice(0, 10),
    ),
  };
}
export function statusMap(rows, keys) {
  return Object.fromEntries(keys.map((k) => [k, n(rows.find((r) => r.status === k)?._count?._all)]));
}
export function summarizeDays(period, rows) {
  const keyed = new Map(rows.map((r) => [r.day, r]));
  const days = period.dayKeys.map((day) => {
    const r = keyed.get(day) || {};
    return {
      day,
      created: n(r.created),
      delivered: n(r.delivered),
      eligible: n(r.eligible),
      onTime: n(r.onTime),
    };
  });
  const sumKey = (k) => days.reduce((a, b) => a + b[k], 0);
  const delivered = sumKey('delivered'),
    eligible = sumKey('eligible'),
    onTime = sumKey('onTime');
  return {
    days,
    created: sumKey('created'),
    delivered,
    eligible,
    onTime,
    late: eligible - onTime,
    missingDeadline: delivered - eligible,
    onTimeRate: eligible ? Math.round((onTime / eligible) * 1000) / 10 : null,
  };
}
export function routeEstimate(row) {
  if (!row) return null;
  const p = row.geometry?.properties;
  const nonnegative = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
  const valid = p?.planner === 'fleetmind-v1';
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    createdAt: row.createdAt,
    distanceKm: nullable(row.distanceKm),
    durationMinutes: row.durationMinutes,
    source: valid && typeof p.source === 'string' ? p.source : 'UNKNOWN',
    fuelLitres: valid ? nonnegative(p.fuelLitres) : null,
    fuelCostInr: valid && p.currency === 'INR' ? nonnegative(p.fuelCost) : null,
  };
}
export function createFleetAnalytics(db, clock = () => new Date()) {
  return {
    async summary(org, filter) {
      const where = scope(org),
        now = clock(),
        period = makePeriod(filter.days, now),
        range = { gte: period.start, lte: now },
        open = { ...where, status: { in: OPEN } };
      return db.$transaction(
        async (tx) => {
          const group = (model, kind) =>
            model
              .groupBy({ by: ['status'], where, _count: { _all: true } })
              .then((rows) => statusMap(rows, STATUSES[kind]));
          const [
            vehicles,
            drivers,
            shipments,
            routes,
            activeAssignments,
            overdue,
            unassigned,
            overdueMaintenance,
            maintenanceRecords,
            deliveredMissingDate,
            fuel,
            expenses,
            plan,
            alerts,
            activity,
          ] = await Promise.all([
            group(tx.vehicle, 'vehicles'),
            group(tx.driver, 'drivers'),
            group(tx.shipment, 'shipments'),
            group(tx.routePlan, 'routes'),
            tx.vehicleAssignment.count({ where: { ...where, endedAt: null } }),
            tx.shipment.count({ where: { ...open, scheduledDeliveryAt: { lt: now } } }),
            tx.shipment.count({ where: { ...open, OR: [{ vehicleId: null }, { driverId: null }] } }),
            tx.maintenanceRecord.count({
              where: { ...where, status: { in: OPEN_MAINT }, scheduledAt: { lt: now } },
            }),
            tx.maintenanceRecord.count({ where }),
            tx.shipment.count({ where: { ...where, status: 'DELIVERED', deliveredAt: null } }),
            tx.fuelRecord.aggregate({
              where: { ...where, recordedAt: range },
              _count: { _all: true },
              _sum: { litres: true },
            }),
            tx.expense.groupBy({
              by: ['currency'],
              where: { ...where, incurredAt: range },
              _count: { _all: true },
              _sum: { amount: true },
              orderBy: { currency: 'asc' },
            }),
            tx.routePlan.findFirst({
              where: { ...where, status: { in: ['PLANNED', 'ACTIVE', 'COMPLETED'] } },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: {
                id: true,
                name: true,
                status: true,
                createdAt: true,
                distanceKm: true,
                durationMinutes: true,
                geometry: true,
              },
            }),
            tx.shipment.findMany({
              where: { ...open, scheduledDeliveryAt: { lt: now } },
              select: { id: true, reference: true, status: true, scheduledDeliveryAt: true },
              orderBy: [{ scheduledDeliveryAt: 'asc' }, { id: 'asc' }],
              take: 10,
            }),
            // Only bound values are interpolated. PostgreSQL's Prisma timestamp columns hold UTC.
            tx.$queryRaw`WITH activity AS (
       SELECT to_char("createdAt",'YYYY-MM-DD') AS day, 1 AS created, 0 AS delivered, 0 AS eligible, 0 AS "onTime"
       FROM "shipments" WHERE "organizationId"=${org}::uuid AND "createdAt">=${period.start} AND "createdAt"<=${now}
       UNION ALL
       SELECT to_char("deliveredAt",'YYYY-MM-DD') AS day, 0, 1,
         CASE WHEN "scheduledDeliveryAt">="createdAt" AND "deliveredAt">="createdAt" THEN 1 ELSE 0 END,
         CASE WHEN "scheduledDeliveryAt">="createdAt" AND "deliveredAt">="createdAt" AND "deliveredAt"<="scheduledDeliveryAt" THEN 1 ELSE 0 END
       FROM "shipments" WHERE "organizationId"=${org}::uuid AND status='DELIVERED'
         AND "deliveredAt">=${period.start} AND "deliveredAt"<=${now}
     ) SELECT day,sum(created) AS created,sum(delivered) AS delivered,sum(eligible) AS eligible,sum("onTime") AS "onTime" FROM activity GROUP BY day ORDER BY day`,
          ]);
          return {
            capturedAt: now.toISOString(),
            period: {
              days: period.days,
              start: period.start.toISOString(),
              end: now.toISOString(),
              timezone: 'UTC',
            },
            current: {
              vehicles,
              drivers,
              shipments,
              routes,
              totalVehicles: total(vehicles),
              totalDrivers: total(drivers),
              totalShipments: total(shipments),
              totalRoutes: total(routes),
              activeAssignments,
              overdue,
              unassigned,
              overdueMaintenance,
              maintenanceRecords,
              deliveredMissingDate,
            },
            delivery: summarizeDays(period, activity),
            fuel: { records: fuel._count._all, litres: nullable(fuel._sum.litres) },
            expenses: expenses.map((r) => ({
              currency: r.currency,
              records: r._count._all,
              amount: nullable(r._sum.amount),
            })),
            latestRoute: routeEstimate(plan),
            overdueShipments: alerts,
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
    async vehicles(org, filter) {
      const where = scope(org),
        now = clock(),
        period = makePeriod(filter.days, now),
        range = { gte: period.start, lte: now };
      const filtered = { ...where, ...(filter.status === 'ALL' ? {} : { status: filter.status }) };
      return db.$transaction(
        async (tx) => {
          const rows = await tx.vehicle.findMany({
            where: filtered,
            select: {
              id: true,
              registrationNumber: true,
              name: true,
              vehicleType: true,
              status: true,
              odometerKm: true,
              vehicleAssignments: {
                where: { ...where, endedAt: null },
                orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
                take: 1,
                select: { driver: { select: { name: true } } },
              },
            },
            orderBy: [{ registrationNumber: 'asc' }, { id: 'asc' }],
            skip: (filter.page - 1) * 20,
            take: 21,
          });
          const page = rows.slice(0, 20),
            ids = page.map((r) => r.id);
          if (!ids.length) return { items: [], page: filter.page, hasNext: false };
          const selected = { ...where, vehicleId: { in: ids } };
          const [open, delivered, fuel, maintenance] = await Promise.all([
            tx.shipment.groupBy({
              by: ['vehicleId'],
              where: { ...selected, status: { in: OPEN } },
              _count: { _all: true },
            }),
            tx.shipment.groupBy({
              by: ['vehicleId'],
              where: { ...selected, status: 'DELIVERED', deliveredAt: range },
              _count: { _all: true },
            }),
            tx.fuelRecord.groupBy({
              by: ['vehicleId'],
              where: { ...selected, recordedAt: range },
              _count: { _all: true },
              _sum: { litres: true },
            }),
            tx.maintenanceRecord.groupBy({
              by: ['vehicleId'],
              where: { ...selected, status: { in: OPEN_MAINT }, scheduledAt: { lt: now } },
              _count: { _all: true },
            }),
          ]);
          const lookup = (arr, id) => arr.find((r) => r.vehicleId === id);
          return {
            page: filter.page,
            hasNext: rows.length > 20,
            items: page.map((r) => {
              const f = lookup(fuel, r.id);
              return {
                id: r.id,
                registrationNumber: r.registrationNumber,
                name: r.name,
                vehicleType: r.vehicleType,
                status: r.status,
                odometerKm: nullable(r.odometerKm),
                assignedDriver: r.vehicleAssignments[0]?.driver?.name ?? null,
                openShipments: n(lookup(open, r.id)?._count._all),
                delivered: n(lookup(delivered, r.id)?._count._all),
                fuelRecords: n(f?._count._all),
                fuelLitres: nullable(f?._sum.litres),
                overdueMaintenance: n(lookup(maintenance, r.id)?._count._all),
              };
            }),
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
  };
}
