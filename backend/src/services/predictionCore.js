import { AuthError } from '../utils/authError.js';
export const KINDS = ['DELIVERY_DELAY', 'FUEL_CONSUMPTION', 'MAINTENANCE_RISK'];
const OPEN = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
const ROUTES = ['PLANNED', 'ACTIVE'];
const LIVE_MAINT = ['SCHEDULED', 'IN_PROGRESS'];
const PREFIX = 'prediction:v1:';
const hour = 3600000;
const scope = (org) => {
  if (typeof org !== 'string' || !org) throw Error('Missing organization scope');
  return { organizationId: org };
};
const bad = (message) => new AuthError(400, message, 'VALIDATION_ERROR');
const missing = () =>
  new AuthError(
    404,
    'Selected organization record was not found or is no longer eligible.',
    'NOT_FOUND',
  );
const validId = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
const num = (v) => (v == null ? null : Number(v));
const date = (v) => (v == null ? null : new Date(v).getTime());
const iso = (v) => (v == null ? null : new Date(v).toISOString());
const round = (v) => Math.round(v * 100) / 100;
const shipSelect = {
  passengerCount: true,
  id: true,
  reference: true,
  status: true,
  createdAt: true,
  scheduledDeliveryAt: true,
  vehicleId: true,
  driverId: true,
};
const vehicleSelect = { id: true, registrationNumber: true, name: true, status: true };
const routeSelect = {
  id: true,
  name: true,
  status: true,
  shipmentId: true,
  vehicleId: true,
  distanceKm: true,
  geometry: true,
};
const historySelect = {
  id: true,
  kind: true,
  createdAt: true,
  payload: true,
  confidence: true,
  shipmentId: true,
  vehicleId: true,
};
const order = [{ createdAt: 'desc' }, { id: 'desc' }];
const eligibleHistory = (now) => ({
  status: 'DELIVERED',
  scheduledDeliveryAt: { not: null },
  deliveredAt: { not: null, lte: now },
});

export function validatePrediction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !KINDS.includes(body.kind))
    throw bad('Select a supported prediction.');
  const keys = body.kind === 'FUEL_CONSUMPTION' ? ['kind', 'entityId', 'economy'] : ['kind', 'entityId'];
  if (Object.keys(body).some((k) => !keys.includes(k)) || !validId(body.entityId))
    throw bad('Invalid prediction request fields.');
  if (
    body.kind === 'FUEL_CONSUMPTION' &&
    (typeof body.economy !== 'number' ||
      !Number.isFinite(body.economy) ||
      body.economy < 0.5 ||
      body.economy > 100)
  )
    throw bad('Enter a fuel economy between 0.5 and 100 km/L.');
  return {
    kind: body.kind,
    entityId: body.entityId,
    ...(body.kind === 'FUEL_CONSUMPTION' ? { economy: body.economy } : {}),
  };
}
export function validatePage(q) {
  if (
    Object.keys(q).some((k) => k !== 'page') ||
    (q.page !== undefined &&
      (typeof q.page !== 'string' || !/^\d{1,5}$/.test(q.page) || Number(q.page) < 1))
  )
    throw bad('Invalid history page.');
  return Number(q.page || 1);
}
export function fuelAnalysis(route, economy) {
  const distance = num(route.distanceKm);
  if (!Number.isFinite(distance) || distance <= 0)
    throw bad('The saved route does not have a valid distance.');
  const estimate =
    route.geometry?.properties?.planner === 'fleetmind-v1' ? route.geometry.properties : null;
  return {
    method: 'FORMULA',
    headline: 'Estimated fuel required',
    estimateLitres: round(distance / economy),
    distanceKm: distance,
    economy,
    routePlanId: route.id,
    routeSource: typeof estimate?.source === 'string' ? estimate.source : 'UNKNOWN',
    reasons: [
      'Calculated as saved route distance divided by the supplied fuel economy.',
      'This is a planning estimate, not actual measured consumption or a trained fuel model.',
    ],
  };
}
export function maintenanceAnalysis(vehicle, { total, overdue, upcoming, inProgress, completed }, now) {
  const reasons = [];
  if (vehicle.status === 'MAINTENANCE') reasons.push('Vehicle is currently marked as in maintenance.');
  if (overdue > 0) reasons.push(overdue + ' open maintenance record(s) are overdue.');
  if (upcoming > 0)
    reasons.push(upcoming + ' open maintenance record(s) are scheduled within the next 7 days.');
  if (inProgress > 0) reasons.push(inProgress + ' maintenance record(s) are in progress.');
  const flagged = reasons.length > 0;
  if (!total) reasons.push('No maintenance records are stored for this vehicle.');
  if (!flagged && total)
    reasons.push(
      'No overdue, in-progress or upcoming maintenance records were found in the checked window.',
    );
  reasons.push(
    'Recorded status is not a failure probability, inspection result or vehicle safety clearance.',
  );
  return {
    method: 'RULE_BASED',
    headline: flagged
      ? 'Maintenance review needed'
      : total
        ? 'No recorded alert in the checked window'
        : 'Insufficient maintenance history',
    flagged,
    counts: { total, overdue, upcoming, inProgress, completed },
    reasons,
    capturedAt: now.toISOString(),
  };
}
export function delayFlags(s, now) {
  const due = date(s.scheduledDeliveryAt),
    remainingHours = due == null ? null : round((due - now.getTime()) / hour),
    reasons = [];
  if (s.status === 'DELAYED') reasons.push('Shipment is already marked delayed.');
  if (due !== null && due < now.getTime()) reasons.push('Recorded delivery deadline has passed.');
  if (!s.vehicleId || !s.driverId) reasons.push('Driver or vehicle assignment is missing.');
  if (due === null) reasons.push('Recorded delivery deadline is missing.');
  else if (due >= now.getTime() && remainingHours <= 24)
    reasons.push('Delivery deadline is within 24 hours.');
  if (!reasons.length) reasons.push('No deadline or assignment alert detected in the recorded fields.');
  return {
    method: 'RULE_BASED',
    headline:
      s.status === 'DELAYED' || (due !== null && due < now.getTime())
        ? 'Recorded delay / overdue'
        : due === null
          ? 'Missing delivery deadline'
          : 'Delivery screening',
    remainingHours,
    deadline: iso(s.scheduledDeliveryAt),
    shipmentStatus: s.status,
    reasons,
  };
}
function trainingRow(row) {
  return {
    created: date(row.createdAt),
    scheduled: date(row.scheduledDeliveryAt),
    delivered: date(row.deliveredAt),
  };
}
const routeOption = (r) => ({
  id: r.id,
  label: r.name,
  distanceKm: num(r.distanceKm),
  economy:
    r.geometry?.properties?.planner === 'fleetmind-v1' && Number.isFinite(r.geometry.properties.economy)
      ? r.geometry.properties.economy
      : null,
  source: r.geometry?.properties?.source || 'UNKNOWN',
});
export function createPredictionService(db, gateway, clock = () => new Date()) {
  return {
    async options(org) {
      const where = scope(org),
        now = clock();
      const [shipments, vehicles, routes, delivered, fuelRecords, maintenanceRecords, modelConnected] =
        await Promise.all([
          db.shipment.findMany({
            where: { ...where, status: { in: OPEN } },
            select: shipSelect,
            orderBy: order,
            take: 100,
          }),
          db.vehicle.findMany({ where, select: vehicleSelect, orderBy: order, take: 100 }),
          db.routePlan.findMany({
            where: { ...where, status: { in: ROUTES }, distanceKm: { gt: 0 } },
            select: routeSelect,
            orderBy: order,
            take: 100,
          }),
          db.shipment.count({ where: { ...where, ...eligibleHistory(now) } }),
          db.fuelRecord.count({ where }),
          db.maintenanceRecord.count({ where }),
          gateway.health(),
        ]);
      return {
        shipments: shipments.map((s) => ({
          id: s.id,
          label: s.reference + (s.passengerCount != null ? ' · Passenger trip' : ' · Cargo'),
          status: s.status,
        })),
        vehicles: vehicles.map((v) => ({
          id: v.id,
          label: v.registrationNumber + ' · ' + v.name,
          status: v.status,
        })),
        routes: routes.map(routeOption),
        delivered,
        fuelRecords,
        maintenanceRecords,
        modelConnected,
      };
    },
    async history(org, page) {
      const items = await db.prediction.findMany({
        where: { ...scope(org), agentRun: { is: { agentName: { startsWith: PREFIX } } } },
        select: historySelect,
        orderBy: order,
        skip: (page - 1) * 20,
        take: 21,
      });
      return { items: items.slice(0, 20), page, hasNext: items.length > 20 };
    },
    async run(org, actor, input) {
      const where = scope(org),
        now = clock(),
        startedAt = now;
      let result,
        shipmentId = null,
        vehicleId = null,
        entityLabel;
      if (input.kind === 'DELIVERY_DELAY') {
        const s = await db.shipment.findFirst({
          where: { ...where, id: input.entityId, status: { in: OPEN } },
          select: shipSelect,
        });
        if (!s) throw missing();
        shipmentId = s.id;
        vehicleId = s.vehicleId;
        entityLabel = s.reference;
        result = delayFlags(s, now);
        const target = trainingRow(s),
          due = target.scheduled;
        // An observed delay is not a future prediction.
        if (s.status === 'DELAYED' || due === null || due <= now.getTime()) {
          result.model = { method: 'NOT_APPLICABLE', reason: 'ALREADY_DELAYED_OR_NO_FUTURE_DEADLINE' };
        } else {
          const rows = await db.shipment.findMany({
            where: { ...where, ...eligibleHistory(now) },
            select: { createdAt: true, scheduledDeliveryAt: true, deliveredAt: true },
            orderBy: order,
            take: 2000,
          });
          try {
            const model = await gateway.delay({
              history: rows.map(trainingRow),
              created: target.created,
              scheduled: due,
              captured: now.getTime(),
            });
            result.model = model;
            if (model.method === 'ML_LOGISTIC') {
              result.method = 'ML_LOGISTIC';
              result.headline = 'Model-estimated late-delivery probability';
              result.reasons.push(
                'Experimental logistic model uses recorded booking lead time only; it does not use GPS, traffic or weather.',
              );
            }
          } catch (e) {
            if (!(e instanceof AuthError)) throw e;
            result.model = { method: 'UNAVAILABLE', reason: 'MODEL_SERVICE_UNAVAILABLE' };
          }
        }
      } else if (input.kind === 'FUEL_CONSUMPTION') {
        const route = await db.routePlan.findFirst({
          where: { ...where, id: input.entityId, status: { in: ROUTES } },
          select: routeSelect,
        });
        if (!route) throw missing();
        shipmentId = route.shipmentId;
        vehicleId = route.vehicleId;
        entityLabel = route.name;
        result = fuelAnalysis(route, input.economy);
      } else if (input.kind === 'MAINTENANCE_RISK') {
        const v = await db.vehicle.findFirst({
          where: { ...where, id: input.entityId },
          select: vehicleSelect,
        });
        if (!v) throw missing();
        vehicleId = v.id;
        entityLabel = v.registrationNumber + ' · ' + v.name;
        const w = { ...where, vehicleId: v.id },
          open = { ...w, status: { in: LIVE_MAINT } };
        const counts = await Promise.all([
          db.maintenanceRecord.count({ where: w }),
          db.maintenanceRecord.count({ where: { ...open, scheduledAt: { lt: now } } }),
          db.maintenanceRecord.count({
            where: { ...open, scheduledAt: { gte: now, lte: new Date(now.getTime() + 7 * 24 * hour) } },
          }),
          db.maintenanceRecord.count({ where: { ...w, status: 'IN_PROGRESS' } }),
          db.maintenanceRecord.count({ where: { ...w, status: 'COMPLETED' } }),
        ]);
        result = maintenanceAnalysis(
          v,
          Object.fromEntries(
            ['total', 'overdue', 'upcoming', 'inProgress', 'completed'].map((k, i) => [k, counts[i]]),
          ),
          now,
        );
      } else throw bad('Unsupported analysis.');
      const payload = {
        ...result,
        entityLabel,
        entityId: input.entityId,
        capturedAt: now.toISOString(),
        version: 1,
      };
      return db.$transaction(async (tx) => {
        const run = await tx.agentRun.create({
          data: {
            ...where,
            agentName: PREFIX + input.kind,
            status: 'SUCCEEDED',
            startedAt,
            finishedAt: new Date(),
            input: { kind: input.kind, entityId: input.entityId, capturedAt: now.toISOString() },
            output: { method: payload.method, headline: payload.headline },
          },
        });
        const row = await tx.prediction.create({
          data: {
            ...where,
            agentRunId: run.id,
            shipmentId,
            vehicleId,
            kind: input.kind,
            confidence: null,
            payload,
          },
          select: historySelect,
        });
        await tx.auditLog.create({
          data: {
            ...where,
            actorId: actor,
            action: 'CREATE_PREDICTION_ANALYSIS',
            resourceType: 'PREDICTION',
            resourceId: row.id,
            metadata: { kind: input.kind, method: payload.method },
          },
        });
        return row;
      });
    },
  };
}
