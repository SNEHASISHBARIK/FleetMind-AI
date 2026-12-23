import { ACTIVE_SHIPMENT_STATUSES } from '../validators/shipmentValidator.js';
const scope = (org) => {
  if (typeof org !== 'string' || !org) throw new Error('Organization scope required.');
  return org;
};
const key = (org, id) => ({ organizationId_id: { organizationId: scope(org), id } });
const escape = (q) => q.replace(/[\\%_]/g, '\\$&');
const vehicleSelect = {
  id: true,
  registrationNumber: true,
  name: true,
  status: true,
  capacityKg: true,
  passengerSeats: true,
};
const driverSelect = { id: true, name: true, status: true, licenseExpiresAt: true };
const shipmentSelect = {
  id: true,
  reference: true,
  cargoDescription: true,
  customerName: true,
  origin: true,
  destination: true,
  vehicleId: true,
  driverId: true,
  status: true,
  weightKg: true,
  passengerCount: true,
  scheduledDeliveryAt: true,
  deliveredAt: true,
  createdAt: true,
  updatedAt: true,
  vehicle: { select: vehicleSelect },
  driver: { select: driverSelect },
};
const pairSelect = {
  id: true,
  vehicleId: true,
  driverId: true,
  endedAt: true,
  vehicle: { select: vehicleSelect },
  driver: { select: driverSelect },
};
export function shipmentWhere(org, { q, status } = {}) {
  const where = { organizationId: scope(org) };
  if (status) where.status = status;
  if (q)
    where.OR = ['reference', 'cargoDescription', 'customerName', 'origin', 'destination'].map((f) => ({
      [f]: { contains: escape(q), mode: 'insensitive' },
    }));
  return where;
}
export function optionsWhere(org, { weightKg, passengerCount }, q, now = new Date()) {
  const today = new Date(now.toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const free = { none: { status: { in: ACTIVE_SHIPMENT_STATUSES } } };
  const where = {
    organizationId: scope(org),
    endedAt: null,
    vehicle: {
      status: 'AVAILABLE',
      shipments: free,
      ...(passengerCount != null
        ? { passengerSeats: { gte: passengerCount } }
        : { capacityKg: { gte: weightKg } }),
    },
    driver: {
      status: 'ON_DUTY',
      shipments: free,
      OR: [{ licenseExpiresAt: null }, { licenseExpiresAt: { gte: today } }],
    },
  };
  if (q)
    where.OR = [
      { vehicle: { registrationNumber: { contains: escape(q), mode: 'insensitive' } } },
      { vehicle: { name: { contains: escape(q), mode: 'insensitive' } } },
      { driver: { name: { contains: escape(q), mode: 'insensitive' } } },
    ];
  return where;
}
export function shipmentRepository(db) {
  return {
    list(org, query) {
      const where = shipmentWhere(org, query);
      return db.$transaction(
        [
          db.shipment.findMany({
            where,
            select: shipmentSelect,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          db.shipment.count({ where }),
          db.shipment.groupBy({
            by: ['status'],
            where: { organizationId: org },
            _count: { _all: true },
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    },
    options(org, shipment, query) {
      const where = optionsWhere(org, shipment, query.q);
      return db.$transaction(
        [
          db.vehicleAssignment.findMany({
            where,
            select: pairSelect,
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          db.vehicleAssignment.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    },
    get(org, id) {
      return db.shipment.findUnique({ where: key(org, id), select: shipmentSelect });
    },
    events(org, id) {
      return db.shipmentEvent.findMany({
        where: { organizationId: scope(org), shipmentId: id },
        select: { id: true, status: true, description: true, occurredAt: true },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: 50,
      });
    },
    create(org, data) {
      return db.shipment.create({
        data: { ...data, organizationId: scope(org) },
        select: shipmentSelect,
      });
    },
    update(org, id, data) {
      return db.shipment.update({ where: key(org, id), data, select: shipmentSelect });
    },
    pair(org, id) {
      return db.vehicleAssignment.findUnique({ where: key(org, id), select: pairSelect });
    },
    activePair(org, vehicleId, driverId) {
      return db.vehicleAssignment.findFirst({
        where: { organizationId: scope(org), vehicleId, driverId, endedAt: null },
        select: pairSelect,
      });
    },
    activeShipment(org, vehicleId, driverId) {
      return db.shipment.findFirst({
        where: {
          organizationId: scope(org),
          status: { in: ACTIVE_SHIPMENT_STATUSES },
          OR: [{ vehicleId }, { driverId }],
        },
        select: { id: true },
      });
    },
    vehicleStatus(org, id, status) {
      return db.vehicle.update({ where: key(org, id), data: { status }, select: { id: true } });
    },
    event(org, id, status, description) {
      return db.shipmentEvent.create({
        data: { organizationId: scope(org), shipmentId: id, status, description },
      });
    },
    audit(org, actorId, action, id, metadata) {
      return db.auditLog.create({
        data: {
          organizationId: scope(org),
          actorId,
          action,
          resourceType: 'SHIPMENT',
          resourceId: id,
          metadata,
        },
      });
    },
  };
}
