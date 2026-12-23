import { randomBytes } from 'node:crypto';
import { AuthError } from '../utils/authError.js';
import { shipmentRepository } from '../repositories/shipmentRepository.js';
import { SHIPMENT_STATUSES, TRANSITIONS, assertDistinctRoute } from '../validators/shipmentValidator.js';
const conflict = (message, code) => new AuthError(409, message, code);
const notFound = () => new AuthError(404, 'Shipment not found.', 'SHIPMENT_NOT_FOUND');
const reference = (passenger) =>
  (passenger ? 'TRIP-' : 'SHP-') +
  new Date().toISOString().slice(0, 10).replaceAll('-', '') +
  '-' +
  randomBytes(5).toString('hex').toUpperCase();
export function assertTransition(from, to) {
  if (!TRANSITIONS[from]?.includes(to))
    throw conflict('Shipment cannot move from ' + from + ' to ' + to + '.', 'INVALID_TRANSITION');
}
function licenseExpired(value, now = new Date()) {
  return value != null && new Date(value).toISOString().slice(0, 10) < now.toISOString().slice(0, 10);
}
function assertWeight(weight) {
  if (weight == null || Number(weight) <= 0)
    throw conflict('Set the shipment weight before dispatch.', 'MISSING_WEIGHT');
}
function assertCapacity(shipment, vehicle) {
  if (shipment.passengerCount != null) {
    if (vehicle.passengerSeats == null || vehicle.passengerSeats < shipment.passengerCount)
      throw conflict('Vehicle has too few recorded passenger seats.', 'CAPACITY_EXCEEDED');
    return;
  }
  assertWeight(shipment.weightKg);
  if (vehicle.capacityKg == null || Number(vehicle.capacityKg) < Number(shipment.weightKg))
    throw conflict('Vehicle capacity is not recorded or is below shipment weight.', 'CAPACITY_EXCEEDED');
}
export function assertDispatchable(shipment, pair, occupied, now = new Date()) {
  if (shipment.status !== 'PENDING')
    throw conflict('Only pending shipments can be dispatched.', 'INVALID_TRANSITION');
  if (!pair || pair.endedAt)
    throw new AuthError(404, 'Active driver–vehicle assignment not found.', 'ASSIGNMENT_NOT_FOUND');
  if (pair.vehicle.status !== 'AVAILABLE' || pair.driver.status !== 'ON_DUTY')
    throw conflict('Vehicle and driver are not available for dispatch.', 'FLEET_UNAVAILABLE');
  if (licenseExpired(pair.driver.licenseExpiresAt, now))
    throw conflict('Recorded driver license has expired.', 'LICENSE_EXPIRED');
  if (occupied) throw conflict('Driver or vehicle already has an active shipment.', 'SHIPMENT_CONFLICT');
  assertCapacity(shipment, pair.vehicle);
}
function serialize(row) {
  return {
    ...row,
    weightKg: row.weightKg == null ? null : String(row.weightKg),
    vehicle: row.vehicle
      ? {
          ...row.vehicle,
          capacityKg: row.vehicle.capacityKg == null ? null : String(row.vehicle.capacityKg),
        }
      : null,
  };
}
export function shipmentError(error) {
  if (error instanceof AuthError) return error;
  if (error?.code === 'P2025') return notFound();
  if (error?.code === 'P2002')
    return conflict(
      'Shipment reference or active fleet assignment conflicts. Refresh and try again.',
      'SHIPMENT_CONFLICT',
    );
  if (error?.code === 'P2034')
    return conflict('Concurrent change detected. Refresh and try again.', 'CONCURRENT_CHANGE');
  return error;
}
export function createShipmentService(db) {
  const repo = shipmentRepository(db);
  async function requireShipment(tx, org, id) {
    const row = await tx.get(org, id);
    if (!row) throw notFound();
    return row;
  }
  async function mutation(org, actor, work) {
    if (!org || !actor) throw new AuthError(401, 'Organization membership required.', 'UNAUTHENTICATED');
    for (let i = 0; i < 3; i++) {
      try {
        return await db.$transaction((tx) => work(shipmentRepository(tx)), {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        if (error?.code === 'P2034' && i < 2) continue;
        throw shipmentError(error);
      }
    }
  }
  return {
    async list(org, query) {
      const [rows, total, grouped] = await repo.list(org, query);
      const summary = Object.fromEntries(SHIPMENT_STATUSES.map((s) => [s, 0]));
      for (const row of grouped) summary[row.status] = row._count._all;
      summary.total = SHIPMENT_STATUSES.reduce((n, s) => n + summary[s], 0);
      return {
        items: rows.map(serialize),
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
        summary,
      };
    },
    async get(org, id) {
      return { ...serialize(await requireShipment(repo, org, id)), events: await repo.events(org, id) };
    },
    async options(org, id, query) {
      const row = await requireShipment(repo, org, id);
      if (row.status !== 'PENDING')
        throw conflict('Only pending shipments can be dispatched.', 'INVALID_TRANSITION');
      if (row.passengerCount == null) assertWeight(row.weightKg);
      const [items, total] = await repo.options(org, row, query);
      return {
        items: items.map((x) => ({
          ...x,
          vehicle: { ...x.vehicle, capacityKg: x.vehicle.capacityKg?.toString() ?? null },
        })),
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      };
    },
    create(org, actor, data) {
      return mutation(org, actor, async (tx) => {
        const passenger = data.passengerCount != null;
        const row = await tx.create(org, {
          ...data,
          reference: reference(passenger),
          status: 'PENDING',
        });
        await tx.event(
          org,
          row.id,
          'PENDING',
          passenger ? 'Passenger trip created.' : 'Shipment created.',
        );
        await tx.audit(org, actor, 'CREATE_SHIPMENT', row.id, { reference: row.reference });
        return serialize(row);
      });
    },
    update(org, actor, id, data) {
      return mutation(org, actor, async (tx) => {
        const existing = await requireShipment(tx, org, id);
        if (existing.status !== 'PENDING')
          throw conflict('Only pending shipment details can be edited.', 'INVALID_TRANSITION');
        const passenger = existing.passengerCount != null;
        if (passenger ? 'cargoDescription' in data || 'weightKg' in data : 'passengerCount' in data)
          throw new AuthError(
            400,
            'Shipment type cannot be changed after creation.',
            'VALIDATION_ERROR',
          );
        assertDistinctRoute(data.origin ?? existing.origin, data.destination ?? existing.destination);
        const row = await tx.update(org, id, data);
        await tx.audit(org, actor, 'UPDATE_SHIPMENT', id, { fields: Object.keys(data) });
        return serialize(row);
      });
    },
    dispatch(org, actor, id, assignmentId) {
      return mutation(org, actor, async (tx) => {
        const shipment = await requireShipment(tx, org, id);
        const pair = await tx.pair(org, assignmentId);
        const occupied = pair ? await tx.activeShipment(org, pair.vehicleId, pair.driverId) : null;
        assertDispatchable(shipment, pair, occupied);
        const row = await tx.update(org, id, {
          vehicleId: pair.vehicleId,
          driverId: pair.driverId,
          status: 'ASSIGNED',
        });
        await tx.event(org, id, 'ASSIGNED', 'Vehicle and driver assigned for dispatch.');
        await tx.audit(org, actor, 'DISPATCH_SHIPMENT', id, {
          vehicleId: pair.vehicleId,
          driverId: pair.driverId,
          assignmentId,
        });
        return serialize(row);
      });
    },
    transition(org, actor, id, { status, note }) {
      return mutation(org, actor, async (tx) => {
        const existing = await requireShipment(tx, org, id);
        assertTransition(existing.status, status);
        if (status === 'IN_TRANSIT') {
          if (!existing.vehicleId || !existing.driverId)
            throw conflict('Shipment has no assigned fleet.', 'FLEET_UNAVAILABLE');
          const pair = await tx.activePair(org, existing.vehicleId, existing.driverId);
          if (!pair || pair.driver.status !== 'ON_DUTY' || licenseExpired(pair.driver.licenseExpiresAt))
            throw conflict(
              'Active driver assignment is unavailable or license has expired.',
              'FLEET_UNAVAILABLE',
            );
          const required = existing.status === 'ASSIGNED' ? 'AVAILABLE' : 'IN_TRANSIT';
          if (pair.vehicle.status !== required)
            throw conflict('Vehicle status is not ready for this transition.', 'FLEET_UNAVAILABLE');
          assertCapacity(existing, pair.vehicle);
          if (required === 'AVAILABLE') await tx.vehicleStatus(org, existing.vehicleId, 'IN_TRANSIT');
        }
        if (
          ['DELIVERED', 'CANCELLED'].includes(status) &&
          ['IN_TRANSIT', 'DELAYED'].includes(existing.status) &&
          existing.vehicle?.status === 'IN_TRANSIT'
        ) {
          await tx.vehicleStatus(org, existing.vehicleId, 'AVAILABLE');
        }
        const row = await tx.update(org, id, {
          status,
          ...(status === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
        });
        const passenger = existing.passengerCount != null;
        const subject = passenger ? 'Passenger trip' : 'Shipment';
        const description =
          passenger && status === 'DELIVERED'
            ? 'Passenger trip completed.'
            : subject + ' marked ' + status.toLowerCase().replaceAll('_', ' ') + '.';
        await tx.event(org, id, status, note || description);
        await tx.audit(org, actor, 'UPDATE_SHIPMENT_STATUS', id, { from: existing.status, to: status });
        return serialize(row);
      });
    },
  };
}
