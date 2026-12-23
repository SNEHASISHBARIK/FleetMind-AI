import { AuthError } from '../utils/authError.js';
export const TRACK_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const SIMULATE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const SOURCE = 'SIMULATED';
export const SOCKET_PATH = '/fleetmind-tracking/socket.io';
const cities = Object.freeze({
  bhubaneswar: [85.8245, 20.2961],
  bbsr: [85.8245, 20.2961],
  cuttack: [85.883, 20.4625],
  ctc: [85.883, 20.4625],
  angul: [85.101, 20.84],
  sambalpur: [83.97, 21.47],
  jharsuguda: [84.03, 21.855],
  rourkela: [84.8536, 22.2604],
  puri: [85.8315, 19.8135],
  // Approximate city centre from bhadrak.odisha.gov.in/en/about-district/about-us.
  bhadrak: [86.5, 21.0667],
});
export const CITY_NAMES = [
  'Bhubaneswar',
  'Cuttack',
  'Angul',
  'Sambalpur',
  'Jharsuguda',
  'Rourkela',
  'Puri',
  'Bhadrak',
];
const aliases = Object.freeze({
  bbsr: 'bhubaneswar',
  ctc: 'cuttack',
  bhubenswer: 'bhubaneswar',
  bhubaneswer: 'bhubaneswar',
  bhubaneshwar: 'bhubaneswar',
  bhubneswar: 'bhubaneswar',
  jharasuguda: 'jharsuguda',
  jharsaguda: 'jharsuguda',
});
export function resolveCity(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  const key = Object.hasOwn(aliases, normalized) ? aliases[normalized] : normalized;
  if (!Object.hasOwn(cities, key)) return null;
  return { name: CITY_NAMES.find((n) => n.toLowerCase() === key), coordinates: [...cities[key]] };
}
const city = (value) => resolveCity(value)?.coordinates || null;
export function routeFor(origin, destination) {
  const start = city(origin),
    end = city(destination);
  return start && end && (start[0] !== end[0] || start[1] !== end[1]) ? { start, end } : null;
}
export function shipmentId(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  )
    throw new AuthError(400, 'Invalid shipment ID.', 'VALIDATION_ERROR');
  return value;
}
export function noBody(body) {
  if (body === undefined) return;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
    throw new AuthError(400, 'This action does not accept fields.', 'VALIDATION_ERROR');
}
export function historyLimit(query) {
  if (
    Object.keys(query).some((k) => k !== 'limit') ||
    (query.limit !== undefined &&
      (typeof query.limit !== 'string' || !/^[1-9]\d*$/.test(query.limit) || Number(query.limit) > 100))
  )
    throw new AuthError(400, 'Limit must be an integer from 1 to 100.', 'VALIDATION_ERROR');
  return Number(query.limit || 50);
}
export function progressAt(route, point) {
  if (!point) return 0;
  const [a, b] = [route.start, route.end],
    dx = b[0] - a[0],
    dy = b[1] - a[1],
    n = dx * dx + dy * dy;
  const raw = ((Number(point.longitude) - a[0]) * dx + (Number(point.latitude) - a[1]) * dy) / n;
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
}
export function nextLocation(route, previous) {
  const old = progressAt(route, previous);
  const progress = previous ? Math.min(1, Math.round((old + 0.05) * 20) / 20) : 0;
  const longitude = (route.start[0] + (route.end[0] - route.start[0]) * progress).toFixed(6);
  const latitude = (route.start[1] + (route.end[1] - route.start[1]) * progress).toFixed(6);
  return { longitude, latitude, speedKph: progress >= 1 ? '0.00' : '45.00', complete: progress >= 1 };
}
