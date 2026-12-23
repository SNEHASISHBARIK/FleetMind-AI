import { AuthError } from '../utils/authError.js';
import { OPEN } from '../validators/routeValidator.js';
import { CITY_NAMES, resolveCity } from '../validators/trackingValidator.js';
import { calculateOptions } from './routePlanner.js';
import { routeRepository } from '../repositories/routeRepository.js';
const notFound = () => new AuthError(404, 'Route plan or shipment not found.', 'NOT_FOUND');
const conflict = (message) => new AuthError(409, message, 'ROUTE_CONFLICT');
function eligible(row) {
  if (!row) throw notFound();
  if (!OPEN.includes(row.status)) throw conflict('Only open shipments can be planned.');
  return row;
}
function serialize(row) {
  const { geometry, ...rest } = row;
  const metadata = geometry?.properties?.planner === 'fleetmind-v1' ? geometry.properties : null;
  return {
    ...rest,
    distanceKm: row.distanceKm == null ? null : Number(row.distanceKm),
    estimate: metadata,
  };
}
export function createRouteService(db, planner = calculateOptions) {
  const repo = routeRepository(db);
  async function transact(work) {
    for (let i = 0; i < 3; i++) {
      try {
        return await db.$transaction((tx) => work(routeRepository(tx)), {
          isolationLevel: 'Serializable',
        });
      } catch (e) {
        if (e?.code !== 'P2034') throw e;
        if (i === 2) throw conflict('Concurrent update; retry.');
      }
    }
  }
  return {
    async shipments(org) {
      const rows = await repo.shipments(org);
      return rows.map((row) => {
        const start = resolveCity(row.origin);
        const end = resolveCity(row.destination);
        return {
          ...row,
          endpoints: start && end && start.name !== end.name ? [start, end] : [],
        };
      });
    },
    async list(org, page) {
      const rows = await repo.list(org, page);
      return {
        items: rows.slice(0, 20).map(serialize),
        page,
        hasNext: rows.length > 20,
        cities: CITY_NAMES.map(resolveCity),
      };
    },
    async preview(org, input) {
      return planner(eligible(await repo.shipment(org, input.shipmentId)), input);
    },
    async save(org, actor, input) {
      const row = eligible(await repo.shipment(org, input.shipmentId));
      const result = await planner(row, input);
      const option = result.options.find((o) => o.id === input.optionId);
      if (!option) throw conflict('The route changed. Calculate again and select a current option.');
      return transact(async (tx) => {
        const current = eligible(await tx.shipment(org, row.id));
        if (['origin', 'destination', 'vehicleId', 'status'].some((k) => current[k] !== row[k]))
          throw conflict('Shipment changed. Calculate again.');
        const { shipmentId, ...assumptions } = result.assumptions;
        const properties = {
          planner: 'fleetmind-v1',
          source: option.source,
          fuelLitres: option.fuelLitres,
          fuelCost: option.fuelCost,
          currency: 'INR',
          stops: option.stops.map((s) => s.name),
          ...assumptions,
        };
        const saved = await tx.create({
          organizationId: org,
          shipmentId: row.id,
          vehicleId: row.vehicleId,
          name: option.stops.map((s) => s.name).join(' → '),
          status: 'PLANNED',
          distanceKm: option.distanceKm,
          durationMinutes: option.durationMinutes,
          geometry: { type: 'LineString', coordinates: option.coordinates, properties },
        });
        await tx.stops(
          option.stops.map(({ name, coordinates: [longitude, latitude] }, i) => ({
            organizationId: org,
            routePlanId: saved.id,
            position: i + 1,
            address: name,
            longitude,
            latitude,
          })),
        );
        await tx.audit(org, actor, 'CREATE_ROUTE_PLAN', saved.id, {
          shipmentId: row.id,
          source: option.source,
        });
        return serialize(await tx.get(org, saved.id));
      });
    },
    async cancel(org, actor, id) {
      return transact(async (tx) => {
        const row = await tx.get(org, id);
        if (!row) throw notFound();
        if ((await tx.cancel(org, id)).count !== 1)
          throw conflict('Only draft or planned routes can be cancelled.');
        await tx.audit(org, actor, 'CANCEL_ROUTE_PLAN', id, { previousStatus: row.status });
        return serialize(await tx.get(org, id));
      });
    },
  };
}
