import { AuthError } from '../utils/authError.js';
import { routeFor, resolveCity, shipmentId } from '../validators/trackingValidator.js';
export const BINDING = 'fleetmind-tracking-v1';
export const STEPS = 20;
const sources = ['MAPBOX_DRIVING', 'STRAIGHT_LINE_ESTIMATE', 'WAYPOINT_ESTIMATE'];
const invalid = () =>
  new AuthError(
    409,
    'Saved route geometry does not match this shipment. Calculate a new route plan.',
    'INVALID_TRACKING_ROUTE',
  );
export function startFields(body) {
  if (body === undefined) return {};
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => k !== 'routePlanId')
  )
    throw new AuthError(400, 'Invalid simulation start fields.', 'VALIDATION_ERROR');
  return Object.hasOwn(body, 'routePlanId') ? { routePlanId: shipmentId(body.routePlanId) } : {};
}
export function km(a, b) {
  const rad = (x) => (x * Math.PI) / 180,
    h =
      Math.sin(rad(b[1] - a[1]) / 2) ** 2 +
      Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
const valid = (p) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 85;
export function measure(coordinates) {
  if (
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    coordinates.length > 20000 ||
    !coordinates.every(valid)
  )
    throw invalid();
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i++)
    cumulative.push(cumulative[i - 1] + km(coordinates[i - 1], coordinates[i]));
  const length = cumulative.at(-1);
  if (!Number.isFinite(length) || length < 0.01) throw invalid();
  return { coordinates, cumulative, length };
}
export function pointAt(path, fraction) {
  const { coordinates, cumulative, length } = path,
    t = Math.max(0, Math.min(1, fraction));
  if (t === 0) return coordinates[0];
  if (t === 1) return coordinates.at(-1);
  const target = t * length;
  let lo = 1,
    hi = cumulative.length - 1;
  while (lo < hi) {
    const m = Math.floor((lo + hi) / 2);
    if (cumulative[m] < target) lo = m + 1;
    else hi = m;
  }
  const a = coordinates[lo - 1],
    b = coordinates[lo],
    segment = cumulative[lo] - cumulative[lo - 1],
    f = segment ? (target - cumulative[lo - 1]) / segment : 0;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
export function directPath(row) {
  const base = routeFor(row.origin, row.destination);
  if (!base) return null;
  const coordinates = [base.start, base.end],
    m = measure(coordinates);
  return {
    ...base,
    coordinates,
    source: 'STRAIGHT_LINE_ESTIMATE',
    stops: [resolveCity(row.origin).name, resolveCity(row.destination).name],
    distanceKm: Math.round(m.length * 100) / 100,
    durationMinutes: null,
    planId: null,
    planStatus: null,
  };
}
export function savedPath(row, plan) {
  const base = routeFor(row.origin, row.destination),
    g = plan?.geometry,
    p = g?.properties;
  if (
    !base ||
    !plan ||
    g?.type !== 'LineString' ||
    p?.planner !== 'fleetmind-v1' ||
    !sources.includes(p.source) ||
    plan.shipmentId !== row.id
  )
    throw invalid();
  if (plan.vehicleId && plan.vehicleId !== row.vehicleId) throw invalid();
  const m = measure(g.coordinates),
    start = m.coordinates[0],
    end = m.coordinates.at(-1);
  // Provider endpoints may be snapped to a nearby road. Never accept unrelated paths.
  if (km(start, base.start) > 10 || km(end, base.end) > 10) throw invalid();
  const stops = Array.isArray(p.stops)
    ? p.stops
        .filter((s) => typeof s === 'string' && resolveCity(s))
        .slice(0, 10)
        .map((s) => resolveCity(s).name)
    : [];
  return {
    start,
    end,
    coordinates: m.coordinates,
    source: p.source,
    stops: stops.length >= 2 ? stops : [resolveCity(row.origin).name, resolveCity(row.destination).name],
    distanceKm: Number(plan.distanceKm) > 0 ? Number(plan.distanceKm) : Math.round(m.length * 100) / 100,
    durationMinutes:
      Number.isFinite(plan.durationMinutes) && plan.durationMinutes > 0 ? plan.durationMinutes : null,
    planId: plan.id,
    planStatus: plan.status,
  };
}
export function routeProgress(count) {
  return Math.max(0, Math.min(1, (count - 1) / STEPS));
}
export function savedLocation(path, count) {
  const progressed = Math.max(0, Math.min(1, count / STEPS));
  const [longitude, latitude] = pointAt(measure(path.coordinates), progressed);
  return {
    longitude: longitude.toFixed(6),
    latitude: latitude.toFixed(6),
    speedKph: progressed === 1 ? '0.00' : '45.00',
    complete: progressed === 1,
  };
}
