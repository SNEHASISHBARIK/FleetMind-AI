// All record lookups and writes require the trusted organization ID.
const vehicleSelect = {
  id: true,
  registrationNumber: true,
  name: true,
  vehicleType: true,
  status: true,
  capacityKg: true,
  passengerSeats: true,
  odometerKm: true,
  createdAt: true,
  updatedAt: true,
  vehicleAssignments: {
    where: { endedAt: null },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { driver: { select: { id: true, name: true } } },
  },
};
function tenant(organizationId) {
  if (typeof organizationId !== 'string' || !organizationId)
    throw new Error('Organization scope required.');
  return organizationId;
}
const key = (organizationId, id) => ({
  organizationId_id: { organizationId: tenant(organizationId), id },
});

export function vehicleWhere(organizationId, { q, status } = {}) {
  const where = { organizationId: tenant(organizationId) };
  if (status) where.status = status;
  if (q) {
    // PostgreSQL LIKE treats %, _ and backslash as pattern syntax.
    const literal = q.replace(/[\\%_]/g, '\\$&');
    where.OR = ['registrationNumber', 'name', 'vehicleType'].map((field) => ({
      [field]: { contains: literal, mode: 'insensitive' },
    }));
  }
  return where;
}

export function vehicleRepository(db) {
  return {
    list(organizationId, query) {
      const where = vehicleWhere(organizationId, query);
      return db.$transaction(
        [
          db.vehicle.findMany({
            where,
            select: vehicleSelect,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          db.vehicle.count({ where }),
          db.vehicle.groupBy({ by: ['status'], where: { organizationId }, _count: { _all: true } }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    },
    get(organizationId, id) {
      return db.vehicle.findUnique({ where: key(organizationId, id), select: vehicleSelect });
    },
    create(organizationId, data) {
      return db.vehicle.create({
        data: { ...data, organizationId: tenant(organizationId) },
        select: vehicleSelect,
      });
    },
    update(organizationId, id, data) {
      return db.vehicle.update({ where: key(organizationId, id), data, select: vehicleSelect });
    },
    remove(organizationId, id) {
      return db.vehicle.delete({
        where: key(organizationId, id),
        select: { id: true, registrationNumber: true },
      });
    },
    activeShipment(organizationId, vehicleId) {
      return db.shipment.findFirst({
        where: {
          organizationId: tenant(organizationId),
          vehicleId,
          status: { in: ['ASSIGNED', 'IN_TRANSIT', 'DELAYED'] },
        },
        select: { id: true },
      });
    },
    audit(organizationId, actorId, action, resourceId, metadata) {
      return db.auditLog.create({
        data: {
          organizationId: tenant(organizationId),
          actorId,
          action,
          resourceType: 'VEHICLE',
          resourceId,
          metadata,
        },
      });
    },
  };
}
