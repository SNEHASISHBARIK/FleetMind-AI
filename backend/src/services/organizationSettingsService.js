import { AuthError } from '../utils/authError.js';
export const ADMIN_ROLES = ['OWNER', 'ADMIN'];
export const MEMBER_ROLES = ['ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER', 'VIEWER'];
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'AUD', 'CAD'];
export const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
];
const bad = (m) => new AuthError(400, m, 'VALIDATION_ERROR');
const forbidden = () => new AuthError(403, 'Insufficient permissions.', 'FORBIDDEN');
const missing = () => new AuthError(404, 'Organization member not found.', 'NOT_FOUND');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const object = (b, keys) => {
  if (
    !b ||
    typeof b !== 'object' ||
    Array.isArray(b) ||
    Object.keys(b).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(b, k))
  )
    throw bad('Invalid settings fields.');
  return b;
};
const name = (v, label) => {
  if (
    typeof v !== 'string' ||
    v.trim().length < 2 ||
    v.trim().length > 150 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(v)
  )
    throw bad(label + ' must contain 2–150 characters without control characters.');
  return v.trim();
};
export function validateProfile(b) {
  object(b, ['name']);
  return { name: name(b.name, 'Name') };
}
export function validateOrganization(b) {
  object(b, ['name', 'timezone', 'currency']);
  if (
    typeof b.timezone !== 'string' ||
    b.timezone.length > 100 ||
    !/^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(b.timezone) ||
    typeof b.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(b.currency) ||
    !Intl.supportedValuesOf('currency').includes(b.currency)
  )
    throw bad('Select a supported time zone and currency.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: b.timezone });
  } catch {
    throw bad('Select a valid time zone.');
  }
  return { name: name(b.name, 'Organization name'), timezone: b.timezone, currency: b.currency };
}
export function validateMemberId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw bad('Invalid member ID.');
  return id;
}
export function validateMember(b) {
  object(b, ['role', 'isActive']);
  if (!MEMBER_ROLES.includes(b.role) || typeof b.isActive !== 'boolean')
    throw bad('Select an eligible role and active status.');
  return { role: b.role, isActive: b.isActive };
}
export function validatePage(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some((k) => k !== 'page'))
    throw bad('Invalid member filters.');
  const page = q.page ?? '1';
  if (typeof page !== 'string' || !/^\d{1,4}$/.test(page) || +page < 1) throw bad('Invalid page.');
  return +page;
}
const orgSelect = { id: true, name: true, slug: true, createdAt: true, updatedAt: true };
const settingsSelect = { timezone: true, currency: true, updatedAt: true };
const userSelect = { id: true, name: true, email: true };
const memberSelect = {
  id: true,
  role: true,
  isActive: true,
  joinedAt: true,
  user: { select: { name: true, isActive: true } },
};
function scope(auth) {
  if (!auth?.organization?.id || !auth?.memberId || !auth?.user?.id)
    throw new AuthError(401, 'Authentication required.', 'UNAUTHENTICATED');
  return auth.organization.id;
}
async function actor(tx, auth, roles = null) {
  const organizationId = scope(auth);
  const row = await tx.organizationMember.findFirst({
    where: {
      id: auth.memberId,
      organizationId,
      userId: auth.user.id,
      isActive: true,
      user: { isActive: true },
    },
    select: { id: true, role: true },
  });
  if (!row || (roles && !roles.includes(row.role))) throw forbidden();
  return row;
}
function publicMember(r) {
  return {
    id: r.id,
    name: r.user.name,
    role: r.role,
    isActive: r.isActive,
    userActive: r.user.isActive,
    joinedAt: r.joinedAt,
  };
}
const settingsFor = (row) => row ?? { timezone: 'Asia/Kolkata', currency: 'INR', updatedAt: null };
async function audit(tx, auth, action, resourceType, resourceId, metadata) {
  await tx.auditLog.create({
    data: {
      organizationId: scope(auth),
      actorId: auth.memberId,
      action,
      resourceType,
      resourceId,
      metadata,
    },
  });
}
async function write(db, fn) {
  try {
    return await db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 10000 });
  } catch (e) {
    if (e?.code === 'P2034' || e?.code === 'P2002')
      throw new AuthError(
        409,
        'Settings changed concurrently. Refresh and try again.',
        'SETTINGS_CONFLICT',
      );
    throw e;
  }
}
export function createOrganizationSettings(db) {
  return {
    async get(auth) {
      const organizationId = scope(auth);
      return db.$transaction(
        async (tx) => {
          const member = await actor(tx, auth);
          const user = await tx.user.findUniqueOrThrow({
            where: { id: auth.user.id },
            select: userSelect,
          });
          const organization = await tx.organization.findUniqueOrThrow({
            where: { id: organizationId },
            select: orgSelect,
          });
          const settings = await tx.organizationSettings.findUnique({
            where: { organizationId },
            select: settingsSelect,
          });
          return {
            user,
            organization,
            settings: settingsFor(settings),
            memberId: member.id,
            role: member.role,
            canManageOrganization: ADMIN_ROLES.includes(member.role),
            canManageMembers: member.role === 'OWNER',
          };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async profile(auth, input) {
      return write(db, async (tx) => {
        await actor(tx, auth);
        const current = await tx.user.findUniqueOrThrow({
          where: { id: auth.user.id },
          select: userSelect,
        });
        if (current.name === input.name) return current;
        const updated = await tx.user.update({
          where: { id: auth.user.id },
          data: { name: input.name },
          select: userSelect,
        });
        // Do not store profile names/emails/passwords in the audit payload.
        await audit(tx, auth, 'UPDATE_PROFILE', 'USER', auth.user.id, { fields: ['name'] });
        return updated;
      });
    },
    async organization(auth, input) {
      const organizationId = scope(auth);
      return write(db, async (tx) => {
        await actor(tx, auth, ADMIN_ROLES);
        const current = await tx.organization.findUniqueOrThrow({
          where: { id: organizationId },
          select: orgSelect,
        });
        const settings = await tx.organizationSettings.findUnique({
          where: { organizationId },
          select: settingsSelect,
        });
        const changes = [];
        if (current.name !== input.name) changes.push('name');
        if (!settings || settings.timezone !== input.timezone) changes.push('timezone');
        if (!settings || settings.currency !== input.currency) changes.push('currency');
        if (!changes.length) return { organization: current, settings };
        const organization = changes.includes('name')
          ? await tx.organization.update({
              where: { id: organizationId },
              data: { name: input.name },
              select: orgSelect,
            })
          : current;
        // Preserve all existing preferences. No arbitrary JSON supplied by client.
        const updated = changes.some((x) => x !== 'name')
          ? await tx.organizationSettings.upsert({
              where: { organizationId },
              create: { organizationId, timezone: input.timezone, currency: input.currency },
              update: { timezone: input.timezone, currency: input.currency },
              select: settingsSelect,
            })
          : settings;
        await audit(tx, auth, 'UPDATE_ORGANIZATION_SETTINGS', 'ORGANIZATION_SETTINGS', organizationId, {
          fields: changes,
        });
        return { organization, settings: updated };
      });
    },
    async members(auth, page) {
      const organizationId = scope(auth);
      return db.$transaction(
        async (tx) => {
          const caller = await actor(tx, auth, ADMIN_ROLES);
          const rows = await tx.organizationMember.findMany({
            where: { organizationId },
            select: memberSelect,
            orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
            skip: (page - 1) * 20,
            take: 21,
          });
          const total = await tx.organizationMember.count({ where: { organizationId } });
          return {
            items: rows.slice(0, 20).map(publicMember),
            total,
            page,
            hasNext: rows.length > 20,
            canManageMembers: caller.role === 'OWNER',
          };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async member(auth, id, input) {
      const organizationId = scope(auth);
      return write(db, async (tx) => {
        await actor(tx, auth, ['OWNER']);
        if (id === auth.memberId) throw forbidden();
        const row = await tx.organizationMember.findFirst({
          where: { id, organizationId },
          select: memberSelect,
        });
        if (!row) throw missing();
        if (row.role === 'OWNER') throw forbidden();
        if (row.role === input.role && row.isActive === input.isActive) return publicMember(row);
        // Never update the user's global account or other memberships.
        const changed = await tx.organizationMember.updateMany({
          where: { id, organizationId, role: { not: 'OWNER' } },
          data: { role: input.role, isActive: input.isActive },
        });
        if (changed.count !== 1)
          throw new AuthError(409, 'Membership changed. Refresh and try again.', 'SETTINGS_CONFLICT');
        await audit(tx, auth, 'UPDATE_ORGANIZATION_MEMBER', 'ORGANIZATION_MEMBER', id, {
          fields: [
            ...(row.role !== input.role ? ['role'] : []),
            ...(row.isActive !== input.isActive ? ['isActive'] : []),
          ],
        });
        return publicMember({ ...row, role: input.role, isActive: input.isActive });
      });
    },
  };
}
