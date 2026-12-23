import { AuthError } from '../utils/authError.js';
import { makePeriod } from './fleetAnalyticsService.js';
export const AUDIT_ROLES = ['OWNER', 'ADMIN', 'MANAGER'];
export const RESOURCES = [
  'VEHICLE',
  'DRIVER',
  'VEHICLE_ASSIGNMENT',
  'SHIPMENT',
  'ROUTE_PLAN',
  'AGENT_RUN',
  'WORKFLOW_RUN',
  'PREDICTION',
  'FUEL_RECORD',
  'MAINTENANCE_RECORD',
  'EXPENSE',
  'APPROVAL',
  'ORGANIZATION',
  'ORGANIZATION_SETTINGS',
  'USER',
  'NOTIFICATION',
  'REPORT',
];
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const scope = (organizationId) => {
  if (typeof organizationId !== 'string' || !organizationId) throw Error('Organization required');
  return { organizationId };
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const code = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
export function validateId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw bad('Invalid audit event ID.');
  return id;
}
export function validateFilters(q) {
  if (
    !q ||
    typeof q !== 'object' ||
    Array.isArray(q) ||
    Object.keys(q).some((k) => !['days', 'page', 'resource', 'actor', 'q'].includes(k))
  )
    throw bad('Invalid audit filters.');
  const days = q.days ?? '30',
    page = q.page ?? '1',
    resource = q.resource ?? 'ALL',
    actor = q.actor ?? 'ALL',
    search = q.q ?? '';
  if (
    !['7', '30', '90', 'ALL'].includes(days) ||
    typeof page !== 'string' ||
    !/^\d{1,4}$/.test(page) ||
    +page < 1 ||
    !['ALL', ...RESOURCES].includes(resource) ||
    typeof search !== 'string' ||
    search.length > 80
  )
    throw bad('Invalid audit filters.');
  if (!['ALL', 'SYSTEM'].includes(actor)) validateId(actor);
  return { days: days === 'ALL' ? days : +days, page: +page, resource, actor, search: search.trim() };
}
const knownFields = new Set([
  'name',
  'registrationNumber',
  'vehicleType',
  'status',
  'capacityKg',
  'passengerSeats',
  'odometerKm',
  'phone',
  'licenseNumber',
  'licenseExpiresAt',
  'customerName',
  'cargoDescription',
  'description',
  'origin',
  'destination',
  'weightKg',
  'passengerCount',
  'scheduledDeliveryAt',
  'deliveredAt',
  'vehicleId',
  'driverId',
  'amount',
  'currency',
  'category',
  'litres',
  'totalCost',
  'recordedAt',
  'incurredAt',
  'scheduledAt',
  'completedAt',
  'cost',
  'timezone',
  'fuelPrice',
  'fuelEconomy',
  'averageSpeed',
]);
const enums = {
  status: new Set([
    'AVAILABLE',
    'IN_TRANSIT',
    'MAINTENANCE',
    'INACTIVE',
    'ON_DUTY',
    'ON_LEAVE',
    'PENDING',
    'ASSIGNED',
    'DELIVERED',
    'DELAYED',
    'CANCELLED',
    'DRAFT',
    'PLANNED',
    'ACTIVE',
    'COMPLETED',
    'SCHEDULED',
    'IN_PROGRESS',
    'QUEUED',
    'RUNNING',
    'AWAITING_APPROVAL',
    'SUCCEEDED',
    'FAILED',
    'APPROVED',
    'REJECTED',
  ]),
  source: new Set([
    'MAPBOX_DRIVING',
    'STRAIGHT_LINE_ESTIMATE',
    'WAYPOINT_ESTIMATE',
    'UNKNOWN',
    'LOCAL',
    'GEMINI',
  ]),
  mode: new Set(['LOCAL', 'GEMINI']),
  agent: new Set([
    'orchestrator',
    'monitor',
    'route',
    'cost',
    'maintenance',
    'report',
    'gemini-summary',
  ]),
  template: new Set(['fleet', 'delay', 'route', 'maintenance', 'daily']),
  kind: new Set(['DELIVERY_DELAY', 'FUEL_CONSUMPTION', 'MAINTENANCE_RISK', 'ROUTE_OPTIMIZATION']),
  method: new Set([
    'FORMULA',
    'RULE_BASED',
    'LOCAL_MODEL',
    'ML',
    'HISTORICAL_MODEL',
    'NOT_APPLICABLE',
    'UNAVAILABLE',
    'RECORDED_DATA',
    'RECORDED_DATA_SCREENING',
  ]),
  category: new Set(['FUEL', 'MAINTENANCE', 'TOLL', 'SALARY', 'INSURANCE', 'OTHER']),
};
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function safeDecimal(v) {
  const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : v;
  return typeof s === 'string' && /^-?\d{1,15}(?:\.\d{1,4})?$/.test(s) ? s : undefined;
}
function safeDate(v) {
  if (typeof v !== 'string' || v.length > 30) return undefined;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) && d.toISOString() === v ? v : undefined;
}
function safeUuid(v) {
  return typeof v === 'string' && uuid.test(v) ? v : undefined;
}
function safeScalar(v, kind) {
  if (kind === 'currency') return typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : undefined;
  if (['vehicleId', 'driverId', 'assignmentId', 'shipmentId', 'approvalId'].includes(kind))
    return safeUuid(v);
  if (['incurredAt', 'recordedAt', 'scheduledAt', 'completedAt'].includes(kind)) return safeDate(v);
  if (['amount', 'litres', 'totalCost', 'cost', 'odometerKm'].includes(kind)) return safeDecimal(v);
  if (['from', 'to', 'previousStatus'].includes(kind)) return enums.status.has(v) ? v : undefined;
  return enums[kind]?.has(v) ? v : undefined;
}
function pick(o, keys) {
  const out = {};
  if (!isObject(o)) return out;
  for (const k of keys) {
    if (!Object.hasOwn(o, k)) continue;
    if (o[k] === null) {
      out[k] = null;
      continue;
    }
    const value = safeScalar(o[k], k);
    if (value !== undefined) out[k] = value;
  }
  return out;
}
// Never expose raw JSON, error text, personal identifiers such as licence numbers,
// passwords, credentials, free-text descriptions or arbitrary unknown metadata.
export function safeMetadata(metadata) {
  if (!isObject(metadata)) return {};
  const out = pick(metadata, [
    'from',
    'to',
    'previousStatus',
    'status',
    'agent',
    'template',
    'mode',
    'kind',
    'method',
    'source',
    'vehicleId',
    'driverId',
    'assignmentId',
    'shipmentId',
    'approvalId',
  ]);
  if (Array.isArray(metadata.fields))
    out.fields = [
      ...new Set(metadata.fields.filter((x) => typeof x === 'string' && knownFields.has(x))),
    ].slice(0, 40);
  for (const key of ['before', 'after']) {
    if (metadata[key] === null && Object.hasOwn(metadata, key)) {
      out[key] = null;
      continue;
    }
    if (isObject(metadata[key])) {
      const result = pick(metadata[key], [
        'vehicleId',
        'status',
        'category',
        'amount',
        'currency',
        'incurredAt',
        'litres',
        'totalCost',
        'recordedAt',
        'odometerKm',
        'scheduledAt',
        'completedAt',
        'cost',
      ]);
      if (Object.keys(result).length) out[key] = result;
    }
  }
  if (Object.hasOwn(metadata, 'error') && metadata.error != null) out.errorRecorded = true;
  return out;
}
const selected = {
  id: true,
  actorId: true,
  action: true,
  resourceType: true,
  resourceId: true,
  occurredAt: true,
  actor: { select: { id: true, organizationId: true, role: true, user: { select: { name: true } } } },
};
const safeCode = (v) => (typeof v === 'string' && code.test(v) ? v : 'UNKNOWN');
export function serialize(row, org) {
  const actor =
    row.actor?.organizationId === org
      ? { id: row.actor.id, name: row.actor.user?.name ?? null, role: row.actor.role }
      : null;
  return {
    id: row.id,
    action: safeCode(row.action),
    resourceType: safeCode(row.resourceType).toUpperCase(),
    resourceId: safeUuid(row.resourceId) ?? null,
    actor,
    hasActor: row.actorId != null,
    occurredAt: new Date(row.occurredAt).toISOString(),
  };
}
function whereFor(org, f, now) {
  const where = {
    ...scope(org),
    occurredAt: { lte: now, ...(f.days === 'ALL' ? {} : { gte: makePeriod(f.days, now).start }) },
  };
  if (f.resource !== 'ALL') where.resourceType = { equals: f.resource, mode: 'insensitive' };
  if (f.actor !== 'ALL') where.actorId = f.actor === 'SYSTEM' ? null : f.actor;
  if (f.search) {
    // Treat wildcard characters literally in Prisma's PostgreSQL contains filter.
    const literal = f.search.replace(/[\\%_]/g, '\\$&');
    const contains = { contains: literal, mode: 'insensitive' };
    where.OR = [
      { action: contains },
      { resourceType: contains },
      { resourceId: contains },
      { actor: { is: { organizationId: org, user: { is: { name: contains } } } } },
    ];
  }
  return where;
}
export function createAuditHistory(db, clock = () => new Date()) {
  return {
    async list(org, f) {
      const now = clock(),
        where = whereFor(org, f, now);
      return db.$transaction(
        async (tx) => {
          const [rows, matching, system, latest, actors] = await Promise.all([
            tx.auditLog.findMany({
              where,
              select: selected,
              orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
              skip: (f.page - 1) * 20,
              take: 21,
            }),
            tx.auditLog.count({ where }),
            f.actor !== 'ALL' && f.actor !== 'SYSTEM'
              ? 0
              : tx.auditLog.count({ where: { ...where, actorId: null } }),
            tx.auditLog.findFirst({
              where,
              select: { occurredAt: true },
              orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
            }),
            tx.organizationMember.findMany({
              where: scope(org),
              select: { id: true, role: true, user: { select: { name: true } } },
              orderBy: { id: 'asc' },
              take: 101,
            }),
          ]);
          return {
            capturedAt: now.toISOString(),
            page: f.page,
            hasNext: rows.length > 20,
            matching,
            system,
            memberActions: matching - system,
            latestAt: latest?.occurredAt ?? null,
            items: rows.slice(0, 20).map((row) => serialize(row, org)),
            actors: actors.slice(0, 100).map((a) => ({ id: a.id, name: a.user.name, role: a.role })),
            moreActors: actors.length > 100,
          };
        },
        { isolationLevel: 'RepeatableRead', timeout: 12000 },
      );
    },
    async detail(org, id) {
      const row = await db.auditLog.findFirst({
        where: { ...scope(org), id },
        select: { ...selected, metadata: true },
      });
      if (!row) throw new AuthError(404, 'Audit event not found.', 'NOT_FOUND');
      return { ...serialize(row, org), details: safeMetadata(row.metadata) };
    },
  };
}
