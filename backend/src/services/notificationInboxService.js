import { createHash } from 'node:crypto';
import { AuthError } from '../utils/authError.js';
const DAY = 86400000;
const OPEN = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
const SERVICE_OPEN = ['SCHEDULED', 'IN_PROGRESS'];
const SEVERITIES = ['INFO', 'SUCCESS', 'WARNING', 'ERROR'];
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const missing = () => new AuthError(404, 'Notification not found.', 'NOT_FOUND');
const scope = (organizationId, recipientId) => {
  if (
    typeof organizationId !== 'string' ||
    !organizationId ||
    typeof recipientId !== 'string' ||
    !recipientId
  )
    throw Error('Tenant and recipient required');
  return { organizationId, recipientId };
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function validateId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw bad('Invalid notification ID.');
  return id;
}
function exact(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !keys.includes(k)))
    throw bad('Invalid notification request fields.');
}
export function validateEmpty(body) {
  exact(body, []);
}
export function validateFilters(q) {
  exact(q, ['page', 'status', 'severity']);
  const page = q.page ?? '1',
    status = q.status ?? 'ALL',
    severity = q.severity ?? 'ALL';
  if (
    typeof page !== 'string' ||
    !/^\d{1,4}$/.test(page) ||
    +page < 1 ||
    !['ALL', 'UNREAD', 'READ'].includes(status) ||
    !['ALL', ...SEVERITIES].includes(severity)
  )
    throw bad('Invalid notification filters.');
  return { page: +page, status, severity };
}
// Stable per-tenant, per-recipient, per-day UUID. A primary key conflict
// prevents repeated scans or different tabs from creating duplicate digests.
export function digestId(org, member, day, kind) {
  const raw = createHash('sha256')
    .update(JSON.stringify(['fleetmind-alert-v1', org, member, day, kind]))
    .digest('hex')
    .slice(0, 32);
  const h = raw.slice(0, 12) + '8' + raw.slice(13, 16) + 'a' + raw.slice(17);
  return (
    h.slice(0, 8) +
    '-' +
    h.slice(8, 12) +
    '-' +
    h.slice(12, 16) +
    '-' +
    h.slice(16, 20) +
    '-' +
    h.slice(20)
  );
}
export const ALERTS = [
  [
    'overdueShipments',
    'Overdue shipments',
    'WARNING',
    'open shipment(s) with a recorded delivery deadline already passed.',
  ],
  ['markedDelayed', 'Marked-delayed shipments', 'WARNING', 'shipment(s) currently marked delayed.'],
  [
    'overdueMaintenance',
    'Overdue maintenance',
    'WARNING',
    'scheduled or in-progress service record(s) past their scheduled time.',
  ],
  [
    'upcomingMaintenance',
    'Upcoming maintenance',
    'INFO',
    'scheduled or in-progress service record(s) due in the next seven days.',
  ],
  [
    'expiredLicenses',
    'Expired driver licences',
    'WARNING',
    'non-inactive driver record(s) with an expired recorded licence.',
  ],
  [
    'expiringLicenses',
    'Driver licences expiring soon',
    'WARNING',
    'non-inactive driver record(s) with a recorded licence expiry in the next 30 days.',
  ],
  [
    'pendingApprovals',
    'Pending workflow reviews',
    'INFO',
    'workflow review request(s) awaiting a decision.',
  ],
  [
    'failedWorkflows',
    'Failed workflows',
    'ERROR',
    'workflow run(s) recorded failed during the last 24 hours.',
  ],
];
const select = { id: true, title: true, message: true, severity: true, createdAt: true, readAt: true };
export async function currentCounts(db, org, now) {
  const tenant = { organizationId: org },
    service = { ...tenant, status: { in: SERVICE_OPEN } },
    drivers = { ...tenant, status: { not: 'INACTIVE' } };
  const results = await Promise.all([
    db.shipment.count({ where: { ...tenant, status: { in: OPEN }, scheduledDeliveryAt: { lt: now } } }),
    db.shipment.count({ where: { ...tenant, status: 'DELAYED' } }),
    db.maintenanceRecord.count({ where: { ...service, scheduledAt: { lt: now } } }),
    db.maintenanceRecord.count({
      where: { ...service, scheduledAt: { gte: now, lte: new Date(now.getTime() + 7 * DAY) } },
    }),
    db.driver.count({ where: { ...drivers, licenseExpiresAt: { lt: now } } }),
    db.driver.count({
      where: { ...drivers, licenseExpiresAt: { gte: now, lte: new Date(now.getTime() + 30 * DAY) } },
    }),
    db.approval.count({ where: { ...tenant, status: 'PENDING' } }),
    db.workflowRun.count({
      where: {
        ...tenant,
        status: 'FAILED',
        finishedAt: { gte: new Date(now.getTime() - DAY), lte: now },
      },
    }),
  ]);
  return Object.fromEntries(ALERTS.map(([kind], i) => [kind, results[i]]));
}
async function snapshot(db, fn) {
  for (let i = 0; i < 3; i++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'RepeatableRead', timeout: 10000 });
    } catch (e) {
      if (e.code === 'P2034') {
        if (i < 2) continue;
        throw new AuthError(409, 'Concurrent alert scan. Try again shortly.', 'CONCURRENT_CHANGE');
      }
      throw e;
    }
  }
}
export function createNotificationInbox(db, clock = () => new Date()) {
  return {
    async list(org, member, f) {
      const tenant = scope(org, member);
      const where = {
        ...tenant,
        ...(f.status === 'UNREAD'
          ? { readAt: null }
          : f.status === 'READ'
            ? { readAt: { not: null } }
            : {}),
        ...(f.severity === 'ALL' ? {} : { severity: f.severity }),
      };
      return snapshot(db, async (tx) => {
        const [rows, matching, unread, total] = await Promise.all([
          tx.notification.findMany({
            where,
            select,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (f.page - 1) * 20,
            take: 21,
          }),
          tx.notification.count({ where }),
          tx.notification.count({ where: { ...tenant, readAt: null } }),
          tx.notification.count({ where: tenant }),
        ]);
        return {
          items: rows.slice(0, 20),
          page: f.page,
          hasNext: rows.length > 20,
          matching,
          unread,
          total,
          capturedAt: clock().toISOString(),
        };
      });
    },
    async scan(org, member) {
      const tenant = scope(org, member),
        now = clock(),
        day = now.toISOString().slice(0, 10);
      return snapshot(db, async (tx) => {
        const counts = await currentCounts(tx, org, now);
        const data = ALERTS.filter(([kind]) => counts[kind] > 0).map(
          ([kind, title, severity, description]) => ({
            ...tenant,
            id: digestId(org, member, day, kind),
            title: 'Fleet alert · ' + title,
            message:
              counts[kind] +
              ' ' +
              description +
              ' Snapshot: ' +
              now.toISOString() +
              '. Review current records before acting.',
            severity,
            createdAt: now,
          }),
        );
        const inserted = data.length
          ? await tx.notification.createMany({ data, skipDuplicates: true })
          : { count: 0 };
        const unread = await tx.notification.count({ where: { ...tenant, readAt: null } });
        return { counts, created: inserted.count, unread, capturedAt: now.toISOString() };
      });
    },
    async markRead(org, member, id) {
      const tenant = scope(org, member),
        now = clock();
      const changed = await db.notification.updateMany({
        where: { ...tenant, id, readAt: null },
        data: { readAt: now },
      });
      if (
        !changed.count &&
        !(await db.notification.findFirst({ where: { ...tenant, id }, select: { id: true } }))
      )
        throw missing();
      return {
        id,
        changed: changed.count,
        unread: await db.notification.count({ where: { ...tenant, readAt: null } }),
      };
    },
    async markAllRead(org, member) {
      const tenant = scope(org, member),
        now = clock();
      const changed = await db.notification.updateMany({
        where: { ...tenant, readAt: null, createdAt: { lte: now } },
        data: { readAt: now },
      });
      return {
        changed: changed.count,
        unread: await db.notification.count({ where: { ...tenant, readAt: null } }),
      };
    },
  };
}
