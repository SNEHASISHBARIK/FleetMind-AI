import { OPEN } from '../validators/routeValidator.js';
const shipmentSelect = {
  passengerCount: true,
  id: true,
  organizationId: true,
  reference: true,
  origin: true,
  destination: true,
  vehicleId: true,
  status: true,
  vehicle: { select: { registrationNumber: true } },
};
const planSelect = {
  id: true,
  name: true,
  status: true,
  shipmentId: true,
  vehicleId: true,
  distanceKm: true,
  durationMinutes: true,
  geometry: true,
  createdAt: true,
  shipment: { select: { reference: true, passengerCount: true } },
  routeStops: {
    orderBy: { position: 'asc' },
    select: { position: true, address: true, latitude: true, longitude: true },
  },
};
export function routeRepository(db) {
  return {
    shipment: (org, id) =>
      db.shipment.findUnique({
        where: { organizationId_id: { organizationId: org, id } },
        select: shipmentSelect,
      }),
    shipments: (org) =>
      db.shipment.findMany({
        where: { organizationId: org, status: { in: OPEN } },
        select: shipmentSelect,
        take: 100,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    list: (org, page) =>
      db.routePlan.findMany({
        where: { organizationId: org },
        select: planSelect,
        skip: (page - 1) * 20,
        take: 21,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    get: (org, id) =>
      db.routePlan.findUnique({
        where: { organizationId_id: { organizationId: org, id } },
        select: planSelect,
      }),
    create: (data) => db.routePlan.create({ data, select: { id: true } }),
    stops: (data) => db.routeStop.createMany({ data }),
    cancel: (org, id) =>
      db.routePlan.updateMany({
        where: { organizationId: org, id, status: { in: ['DRAFT', 'PLANNED'] } },
        data: { status: 'CANCELLED' },
      }),
    audit: (org, actor, action, id, metadata) =>
      db.auditLog.create({
        data: {
          organizationId: org,
          actorId: actor,
          action,
          resourceType: 'ROUTE_PLAN',
          resourceId: id,
          metadata,
        },
      }),
  };
}
