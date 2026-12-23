function scope(organizationId) {
  if (typeof organizationId !== 'string' || !organizationId)
    throw new Error('Organization scope required.');
  return organizationId;
}
const key = (organizationId, id) => ({
  organizationId_id: { organizationId: scope(organizationId), id },
});
const vehicleSelect = {
  id: true,
  registrationNumber: true,
  name: true,
  vehicleType: true,
  capacityKg: true,
  passengerSeats: true,
  status: true,
};
const assignmentSelect = {
  id: true,
  startedAt: true,
  endedAt: true,
  vehicleId: true,
  vehicle: { select: vehicleSelect },
};
const driverSelect = {
  id: true,
  name: true,
  phone: true,
  licenseNumber: true,
  licenseExpiresAt: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  vehicleAssignments: {
    where: { endedAt: null },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: assignmentSelect,
  },
};
const escape = (q) => q.replace(/[\\%_]/g, '\\$&');
export function driverWhere(organizationId, { q, status } = {}) {
  const where = { organizationId: scope(organizationId) };
  if (status) where.status = status;
  if (q)
    where.OR = ['name', 'phone', 'licenseNumber'].map((field) => ({
      [field]: { contains: escape(q), mode: 'insensitive' },
    }));
  return where;
}
export function availableVehicleWhere(organizationId, q, purpose) {
  const where = {
    organizationId: scope(organizationId),
    status: 'AVAILABLE',
    vehicleAssignments: { none: { endedAt: null } },
  };
  if (purpose === 'CARGO' || purpose === 'BOTH') where.capacityKg = { gt: 0 };
  if (purpose === 'PASSENGER' || purpose === 'BOTH') where.passengerSeats = { gt: 0 };
  if (q)
    where.OR = ['registrationNumber', 'name', 'vehicleType'].map((field) => ({
      [field]: { contains: escape(q), mode: 'insensitive' },
    }));
  return where;
}
export function driverRepository(db) {
  return {
    list(organizationId, query) {
      const where = driverWhere(organizationId, query);
      return db.$transaction(
        [
          db.driver.findMany({
            where,
            select: driverSelect,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          db.driver.count({ where }),
          db.driver.groupBy({ by: ['status'], where: { organizationId }, _count: { _all: true } }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    },
    availableVehicles(organizationId, query) {
      const where = availableVehicleWhere(organizationId, query.q, query.purpose);
      return db.$transaction(
        [
          db.vehicle.findMany({
            where,
            select: vehicleSelect,
            orderBy: [{ registrationNumber: 'asc' }, { id: 'asc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          db.vehicle.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    },
    get(organizationId, id) {
      return db.driver.findUnique({ where: key(organizationId, id), select: driverSelect });
    },
    history(organizationId, id) {
      return db.vehicleAssignment.findMany({
        where: { organizationId: scope(organizationId), driverId: id },
        select: assignmentSelect,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 10,
      });
    },
    create(organizationId, data) {
      return db.driver.create({
        data: { ...data, organizationId: scope(organizationId) },
        select: driverSelect,
      });
    },
    update(organizationId, id, data) {
      return db.driver.update({ where: key(organizationId, id), data, select: driverSelect });
    },
    remove(organizationId, id) {
      return db.driver.delete({
        where: key(organizationId, id),
        select: { id: true, licenseNumber: true },
      });
    },
    vehicle(organizationId, id) {
      return db.vehicle.findUnique({ where: key(organizationId, id), select: vehicleSelect });
    },
    activeVehicle(organizationId, vehicleId) {
      return db.vehicleAssignment.findFirst({
        where: { organizationId: scope(organizationId), vehicleId, endedAt: null },
        select: { id: true },
      });
    },
    assign(organizationId, driverId, vehicleId) {
      return db.vehicleAssignment.create({
        data: { organizationId: scope(organizationId), driverId, vehicleId },
        select: assignmentSelect,
      });
    },
    end(organizationId, id, endedAt) {
      return db.vehicleAssignment.updateMany({
        where: { organizationId: scope(organizationId), id, endedAt: null },
        data: { endedAt },
      });
    },
    activeShipment(organizationId, driverId, vehicleId) {
      return db.shipment.findFirst({
        where: {
          organizationId: scope(organizationId),
          status: { in: ['ASSIGNED', 'IN_TRANSIT', 'DELAYED'] },
          OR: [{ driverId }, { vehicleId }],
        },
        select: { id: true },
      });
    },
    audit(organizationId, actorId, action, resourceType, resourceId, metadata) {
      return db.auditLog.create({
        data: {
          organizationId: scope(organizationId),
          actorId,
          action,
          resourceType,
          resourceId,
          metadata,
        },
      });
    },
  };
}
