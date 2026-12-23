import { createHash } from 'node:crypto';
import { resolveCity, CITY_NAMES } from '../validators/trackingValidator.js';
import { AuthError } from '../utils/authError.js';
const round = (n) => Math.round(n * 100) / 100;
export function haversine(a, b) {
  const rad = (x) => (x * Math.PI) / 180,
    lat1 = rad(a[1]),
    lat2 = rad(b[1]),
    h =
      Math.sin((lat2 - lat1) / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
const goodPoint = (p) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 90;
const length = (stops) =>
  stops.slice(1).reduce((sum, s, i) => sum + haversine(stops[i].coordinates, s.coordinates), 0);
export function cityScenarios(origin, destination) {
  const start = resolveCity(origin),
    end = resolveCity(destination);
  if (!start || !end || start.name === end.name)
    throw new AuthError(
      409,
      'Choose two different supported cities: ' + CITY_NAMES.join(', ') + '. Check shipment locations.',
      'UNSUPPORTED_ROUTE',
    );
  const direct = [start, end];
  // Choose two low-detour stop scenarios using geographic distances, not road-network claims.
  const alternatives = CITY_NAMES.filter((n) => n !== start.name && n !== end.name)
    .map((n) => [start, resolveCity(n), end])
    .sort((a, b) => length(a) - length(b) || a[1].name.localeCompare(b[1].name))
    .slice(0, 2);
  return [direct, ...alternatives];
}
export async function mapboxRoutes(
  route,
  { token = process.env.MAPBOX_ACCESS_TOKEN, fetcher = fetch } = {},
) {
  if (!token) return [];
  const points = route.stops?.map((s) => s.coordinates) || [route.start, route.end];
  const u = new URL(
    'https://api.mapbox.com/directions/v5/mapbox/driving/' + points.map((p) => p.join(',')).join(';'),
  );
  u.search = new URLSearchParams({
    access_token: token,
    alternatives: points.length === 2 ? 'true' : 'false',
    geometries: 'geojson',
    overview: 'full',
    steps: 'false',
  }).toString();
  try {
    const response = await fetcher(u, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) return [];
    const data = await response.json();
    if (data.code !== 'Ok' || !Array.isArray(data.routes)) return [];
    return data.routes
      .slice(0, 3)
      .filter(
        (r) =>
          Number.isFinite(r.distance) &&
          r.distance > 0 &&
          Number.isFinite(r.duration) &&
          r.duration > 0 &&
          r.geometry?.type === 'LineString' &&
          Array.isArray(r.geometry.coordinates) &&
          r.geometry.coordinates.length >= 2 &&
          r.geometry.coordinates.length <= 20000 &&
          r.geometry.coordinates.every(goodPoint),
      )
      .map((r) => ({
        source: 'MAPBOX_DRIVING',
        distanceKm: round(r.distance / 1000),
        durationMinutes: Math.max(1, Math.round(r.duration / 60)),
        coordinates: r.geometry.coordinates,
      }));
  } catch {
    return [];
  }
}
export async function calculateOptions(shipment, input, { provider = mapboxRoutes } = {}) {
  const scenarios = cityScenarios(shipment.origin, shipment.destination);
  const getRoads = async (stops) => {
    const results = await provider({
      start: stops[0].coordinates,
      end: stops.at(-1).coordinates,
      stops,
    });
    return results.map((r) => ({ ...r, stops }));
  };
  let routes = input.mode === 'AUTO' ? await getRoads(scenarios[0]) : [];
  const fallback = !routes.length;
  if (!fallback && routes.length < 3) {
    // Ask for actual provider routes through intermediate cities, not artificial road geometry.
    const via = await Promise.all(scenarios.slice(1).map(getRoads));
    routes = [...routes, ...via.flatMap((r) => r.slice(0, 1))];
  }
  if (fallback)
    routes = scenarios.map((stops) => {
      const km = length(stops);
      return {
        source: stops.length === 2 ? 'STRAIGHT_LINE_ESTIMATE' : 'WAYPOINT_ESTIMATE',
        distanceKm: round(km),
        durationMinutes: Math.max(1, Math.round((km / input.speed) * 60)),
        coordinates: stops.map((s) => s.coordinates),
        stops,
      };
    });
  // Distinct planned stop sequences or distinct provider geometries. A via route can share roads.
  const seen = new Set();
  routes = routes
    .filter((r) => {
      const key = JSON.stringify([r.stops.map((s) => s.name), r.coordinates]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
  const { optionId: ignored, ...assumptions } = input;
  const options = routes.map((r) => {
    const fuelLitres = round(r.distanceKm / input.economy),
      fuelCost = round((r.distanceKm / input.economy) * input.fuelPrice);
    const id = createHash('sha256')
      .update(
        JSON.stringify([
          shipment.id,
          shipment.organizationId,
          shipment.origin,
          shipment.destination,
          shipment.vehicleId,
          shipment.status,
          assumptions,
          r,
        ]),
      )
      .digest('hex');
    return { ...r, id, fuelLitres, fuelCost };
  });
  const field = { FASTEST: 'durationMinutes', SHORTEST: 'distanceKm', LOWEST_FUEL_COST: 'fuelCost' }[
    input.objective
  ];
  const recommendedId = [...options].sort(
    (a, b) =>
      a[field] - b[field] || a.distanceKm - b.distanceKm || a.durationMinutes - b.durationMinutes,
  )[0].id;
  return {
    options,
    recommendedId,
    notice: fallback
      ? 'Offline geographic comparison: a direct baseline and two possible city-stop sequences. Lines are not roads; distances and time are estimates only.'
      : 'Mapbox driving: ' +
        options.length +
        ' returned option(s). Via-city options can share roads. Not truck-specific or live traffic.',
    assumptions,
  };
}
