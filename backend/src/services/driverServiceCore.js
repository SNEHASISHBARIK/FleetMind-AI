import { AuthError } from '../utils/authError.js';
import { driverRepository } from '../repositories/driverRepository.js';
import { DRIVER_STATUSES } from '../validators/driverValidator.js';
const notFound = () => new AuthError(404, 'Driver not found.', 'DRIVER_NOT_FOUND');
const conflict = (message, code) => new AuthError(409, message, code);

function serialize(row) {
  const { vehicleAssignments, ...rest } = row;
  return { ...rest, currentAssignment: vehicleAssignments?.[0] || null };
}
export function licenseExpired(expiresAt, now = new Date()) {
  return (
    expiresAt != null && new Date(expiresAt).toISOString().slice(0, 10) < now.toISOString().slice(0, 10)
  );
}
export function assertAssignable(driver, vehicle, activeVehicle, now = new Date()) {
  if (!driver) throw notFound();
  if (!vehicle) throw new AuthError(404, 'Vehicle not found.', 'VEHICLE_NOT_FOUND');
  if (driver.vehicleAssignments?.length)
    throw conflict('Driver already has an active assignment.', 'DRIVER_ASSIGNED');
  if (driver.status !== 'AVAILABLE')
    throw conflict('Only available drivers can be assigned.', 'DRIVER_UNAVAILABLE');
  if (licenseExpired(driver.licenseExpiresAt, now))
    throw conflict('Driver license has expired.', 'LICENSE_EXPIRED');
  if (activeVehicle) throw conflict('Vehicle already has an active driver.', 'VEHICLE_ASSIGNED');
  if (vehicle.status !== 'AVAILABLE')
    throw conflict('Only available vehicles can be assigned.', 'VEHICLE_UNAVAILABLE');
}
export function driverError(error, assignment = false) {
  if (error instanceof AuthError) return error;
  if (error?.code === 'P2002')
    return assignment
      ? conflict('Driver or vehicle already has an active assignment.', 'ASSIGNMENT_CONFLICT')
      : conflict('License number already exists in this organization.', 'DUPLICATE_LICENSE');
  if (error?.code === 'P2025') return notFound();
  if (['P2003', 'P2014'].includes(error?.code))
    return conflict(
      'Driver has related records and cannot be removed. Set status to Inactive instead.',
      'DRIVER_IN_USE',
    );
  if (error?.code === 'P2034')
    return conflict('Concurrent change detected. Refresh and try again.', 'CONCURRENT_CHANGE');
  return error;
}

export function createDriverService(db) {
  const repo = driverRepository(db);
  async function mutation(org, actor, work, assignment = false) {
    if (!org || !actor) throw new AuthError(401, 'Organization membership required.', 'UNAUTHENTICATED');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await db.$transaction((tx) => work(driverRepository(tx)), {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        if (error?.code === 'P2034' && attempt < 2) continue;
        throw driverError(error, assignment);
      }
    }
  }
  async function requireDriver(tx, org, id) {
    const row = await tx.get(org, id);
    if (!row) throw notFound();
    return row;
  }
  return {
    async list(org, query) {
      const [rows, total, grouped] = await repo.list(org, query);
      const summary = Object.fromEntries(DRIVER_STATUSES.map((s) => [s, 0]));
      for (const row of grouped) summary[row.status] = row._count._all;
      summary.total = DRIVER_STATUSES.reduce((n, s) => n + summary[s], 0);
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
      const row = await requireDriver(repo, org, id);
      return { ...serialize(row), assignmentHistory: await repo.history(org, id) };
    },
    async availableVehicles(org, query) {
      const [items, total] = await repo.availableVehicles(org, query);
      return {
        items,
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      };
    },
    create(org, actor, data) {
      return mutation(org, actor, async (tx) => {
        const row = await tx.create(org, data);
        await tx.audit(org, actor, 'CREATE_DRIVER', 'DRIVER', row.id, {
          licenseNumber: row.licenseNumber,
        });
        return serialize(row);
      });
    },
    update(org, actor, id, data) {
      return mutation(org, actor, async (tx) => {
        const existing = await requireDriver(tx, org, id);
        if (Object.hasOwn(data, 'status') && existing.vehicleAssignments?.length)
          throw conflict('Unassign the vehicle before changing driver status.', 'DRIVER_ASSIGNED');
        const row = await tx.update(org, id, data);
        await tx.audit(org, actor, 'UPDATE_DRIVER', 'DRIVER', id, { fields: Object.keys(data) });
        return serialize(row);
      });
    },
    remove(org, actor, id) {
      return mutation(org, actor, async (tx) => {
        const row = await tx.remove(org, id);
        await tx.audit(org, actor, 'DELETE_DRIVER', 'DRIVER', id, { licenseNumber: row.licenseNumber });
        return { id };
      });
    },
    assign(org, actor, id, vehicleId) {
      return mutation(
        org,
        actor,
        async (tx) => {
          const driver = await requireDriver(tx, org, id);
          const vehicle = await tx.vehicle(org, vehicleId);
          const taken = await tx.activeVehicle(org, vehicleId);
          assertAssignable(driver, vehicle, taken);
          const assignment = await tx.assign(org, id, vehicleId);
          const row = await tx.update(org, id, { status: 'ON_DUTY' });
          await tx.audit(org, actor, 'ASSIGN_VEHICLE', 'VEHICLE_ASSIGNMENT', assignment.id, {
            driverId: id,
            vehicleId,
          });
          return serialize(row);
        },
        true,
      );
    },
    release(org, actor, id) {
      return mutation(
        org,
        actor,
        async (tx) => {
          const driver = await requireDriver(tx, org, id);
          const assignment = driver.vehicleAssignments?.[0];
          if (!assignment) throw conflict('Driver has no active assignment.', 'NO_ASSIGNMENT');
          if (
            assignment.vehicle.status === 'IN_TRANSIT' ||
            (await tx.activeShipment(org, id, assignment.vehicleId))
          )
            throw conflict(
              'The vehicle or driver is on an active shipment. Complete or cancel it first.',
              'ACTIVE_SHIPMENT',
            );
          const result = await tx.end(org, assignment.id, new Date());
          if (result.count !== 1)
            throw conflict('Assignment has already ended. Refresh first.', 'ASSIGNMENT_CONFLICT');
          const row = await tx.update(org, id, { status: 'AVAILABLE' });
          await tx.audit(org, actor, 'RELEASE_VEHICLE', 'VEHICLE_ASSIGNMENT', assignment.id, {
            driverId: id,
            vehicleId: assignment.vehicleId,
          });
          return serialize(row);
        },
        true,
      );
    },
  };
}
