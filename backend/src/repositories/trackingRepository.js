import { SOURCE } from '../validators/trackingValidator.js';
import { BINDING } from '../services/trackingPath.js';
const scope = (org) => {
  if (typeof org !== 'string' || !org) throw new Error('Organization scope required.');
  return org;
};
const key = (org, id) => ({ organizationId_id: { organizationId: scope(org), id } });
const eventFields = {
  id: true,
  vehicleId: true,
  shipmentId: true,
  latitude: true,
  longitude: true,
  speedKph: true,
  recordedAt: true,
  source: true,
};
const shipmentFields = {
  passengerCount: true,
  id: true,
  reference: true,
  origin: true,
  destination: true,
  status: true,
  vehicleId: true,
  driverId: true,
  scheduledDeliveryAt: true,
  vehicle: { select: { id: true, registrationNumber: true, name: true, status: true } },
  driver: { select: { id: true, name: true, status: true } },
};
const orderBy = [{ recordedAt: 'desc' }, { id: 'desc' }];
const filters = (org, id) => ({ organizationId: scope(org), shipmentId: id, source: SOURCE });
const binding = { path: ['properties', 'trackingBinding'], equals: BINDING };
const planFields = {
  id: true,
  name: true,
  status: true,
  shipmentId: true,
  vehicleId: true,
  distanceKm: true,
  durationMinutes: true,
  geometry: true,
  createdAt: true,
};
const active = ['IN_TRANSIT', 'DELAYED'];
export function trackingRepository(db) {
  return {
    async list(org) {
      const base = { organizationId: scope(org) },
        select = {
          ...shipmentFields,
          trackingEvents: { where: { source: SOURCE }, select: eventFields, orderBy, take: 1 },
          routePlans: { where: { geometry: binding }, select: { id: true }, take: 2 },
          _count: { select: { trackingEvents: { where: { source: SOURCE } } } },
        };
      const rows = await db.shipment.findMany({
        where: { ...base, status: { in: active } },
        select,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      if (rows.length < 100)
        rows.push(
          ...(await db.shipment.findMany({
            where: { ...base, status: { notIn: active }, trackingEvents: { some: { source: SOURCE } } },
            select,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: 100 - rows.length,
          })),
        );
      return rows;
    },
    async counts(org) {
      const where = { organizationId: scope(org) };
      const [inTransit, delayed, history] = await Promise.all([
        db.shipment.count({ where: { ...where, status: 'IN_TRANSIT' } }),
        db.shipment.count({ where: { ...where, status: 'DELAYED' } }),
        db.shipment.count({
          where: { ...where, status: { notIn: active }, trackingEvents: { some: { source: SOURCE } } },
        }),
      ]);
      return { active: inTransit + delayed, inTransit, delayed, history };
    },
    shipment(org, id) {
      return db.shipment.findUnique({ where: key(org, id), select: shipmentFields });
    },
    latest(org, id) {
      return db.trackingEvent.findFirst({ where: filters(org, id), orderBy, select: eventFields });
    },
    history(org, id, limit) {
      return db.trackingEvent.findMany({
        where: filters(org, id),
        orderBy,
        take: limit,
        select: eventFields,
      });
    },
    count(org, id) {
      return db.trackingEvent.count({ where: filters(org, id) });
    },
    pair(org, vehicleId, driverId) {
      return db.vehicleAssignment.findFirst({
        where: { organizationId: scope(org), vehicleId, driverId, endedAt: null },
        select: { id: true },
      });
    },
    insert(org, id, vehicleId, location) {
      const { latitude, longitude, speedKph } = location;
      return db.trackingEvent.create({
        data: {
          organizationId: scope(org),
          shipmentId: id,
          vehicleId,
          source: SOURCE,
          latitude,
          longitude,
          speedKph,
        },
        select: eventFields,
      });
    },
    bound(org, id) {
      return db.routePlan.findMany({
        where: { organizationId: scope(org), shipmentId: id, geometry: binding },
        select: planFields,
        take: 2,
      });
    },
    plans(org, id) {
      return db.routePlan.findMany({
        where: { organizationId: scope(org), shipmentId: id, status: { in: ['PLANNED', 'ACTIVE'] } },
        select: planFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 8,
      });
    },
    plan(org, id, planId) {
      return db.routePlan.findFirst({
        where: { organizationId: scope(org), shipmentId: id, id: planId },
        select: planFields,
      });
    },
    bind(org, id, plan) {
      return db.routePlan.updateMany({
        where: {
          organizationId: scope(org),
          shipmentId: id,
          id: plan.id,
          status: { in: ['PLANNED', 'ACTIVE'] },
        },
        data: {
          geometry: {
            ...plan.geometry,
            properties: { ...plan.geometry.properties, trackingBinding: BINDING },
          },
        },
      });
    },
  };
}
