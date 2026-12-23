import { AuthError } from '../utils/authError.js';
import { vehicleRepository } from '../repositories/vehicleRepository.js';
import { VEHICLE_STATUSES } from '../validators/vehicleValidator.js';

const notFound = () => new AuthError(404, 'Vehicle not found.', 'VEHICLE_NOT_FOUND');

function serialize(row) {
  return {
    id: row.id,
    registrationNumber: row.registrationNumber,
    name: row.name,
    vehicleType: row.vehicleType,
    status: row.status,
    capacityKg: row.capacityKg == null ? null : String(row.capacityKg),
    passengerSeats: row.passengerSeats,
    odometerKm: String(row.odometerKm),
    assignedDriver: row.vehicleAssignments?.[0]?.driver || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function vehicleError(error) {
  if (error instanceof AuthError) return error;
  if (error?.code === 'P2002')
    return new AuthError(
      409,
      'Registration number already exists in this organization.',
      'DUPLICATE_REGISTRATION',
    );
  if (error?.code === 'P2025') return notFound();
  if (error?.code === 'P2034')
    return new AuthError(409, 'Concurrent change detected. Refresh and try again.', 'CONCURRENT_CHANGE');
  if (['P2003', 'P2014'].includes(error?.code)) {
    return new AuthError(
      409,
      'Vehicle has related records and cannot be removed. Set it to Inactive instead.',
      'VEHICLE_IN_USE',
    );
  }
  return error;
}

export function createVehicleService(db) {
  const repo = vehicleRepository(db);
  async function mutation(organizationId, actorId, work) {
    if (!organizationId || !actorId)
      throw new AuthError(401, 'Organization membership required.', 'UNAUTHENTICATED');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await db.$transaction(async (tx) => work(vehicleRepository(tx)), {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        if (error?.code === 'P2034' && attempt < 2) continue;
        throw vehicleError(error);
      }
    }
  }

  return {
    async list(organizationId, query) {
      const [rows, total, grouped] = await repo.list(organizationId, query);
      const summary = Object.fromEntries(VEHICLE_STATUSES.map((status) => [status, 0]));
      for (const row of grouped) summary[row.status] = row._count._all;
      summary.total = VEHICLE_STATUSES.reduce((sum, status) => sum + summary[status], 0);
      return {
        items: rows.map(serialize),
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
        summary,
      };
    },
    async get(organizationId, id) {
      const row = await repo.get(organizationId, id);
      if (!row) throw notFound();
      return serialize(row);
    },
    create(organizationId, actorId, data) {
      return mutation(organizationId, actorId, async (tx) => {
        const row = await tx.create(organizationId, data);
        await tx.audit(organizationId, actorId, 'CREATE_VEHICLE', row.id, {
          registrationNumber: row.registrationNumber,
        });
        return serialize(row);
      });
    },
    update(organizationId, actorId, id, data) {
      return mutation(organizationId, actorId, async (tx) => {
        const current = await tx.get(organizationId, id);
        if (!current) throw notFound();
        const statusChanged = Object.hasOwn(data, 'status') && current.status !== data.status;
        const capacityChanged =
          Object.hasOwn(data, 'capacityKg') &&
          (data.capacityKg === null
            ? current.capacityKg !== null
            : current.capacityKg === null || Number(current.capacityKg) !== Number(data.capacityKg));
        const seatsChanged =
          Object.hasOwn(data, 'passengerSeats') && data.passengerSeats !== current.passengerSeats;
        if (
          (statusChanged || capacityChanged || seatsChanged) &&
          (await tx.activeShipment(organizationId, id))
        ) {
          throw new AuthError(
            409,
            'Use the active shipment workflow before changing vehicle status or capacity.',
            'ACTIVE_SHIPMENT',
          );
        }
        const row = await tx.update(organizationId, id, data);
        await tx.audit(organizationId, actorId, 'UPDATE_VEHICLE', id, { fields: Object.keys(data) });
        return serialize(row);
      });
    },
    remove(organizationId, actorId, id) {
      return mutation(organizationId, actorId, async (tx) => {
        const row = await tx.remove(organizationId, id);
        await tx.audit(organizationId, actorId, 'DELETE_VEHICLE', id, {
          registrationNumber: row.registrationNumber,
        });
        return { id };
      });
    },
  };
}
