import { AuthError } from '../utils/authError.js';

export const VEHICLE_STATUSES = Object.freeze(['AVAILABLE', 'IN_TRANSIT', 'MAINTENANCE', 'INACTIVE']);
export const VEHICLE_TYPES = Object.freeze(['TRUCK', 'VAN', 'TRAILER', 'PICKUP', 'CAR', 'OTHER']);
const fields = [
  'registrationNumber',
  'name',
  'vehicleType',
  'status',
  'capacityKg',
  'passengerSeats',
  'odometerKm',
];
function invalid(message) {
  throw new AuthError(400, message, 'VALIDATION_ERROR');
}
function text(value, field, min, max) {
  if (typeof value !== 'string') invalid(field + ' is required.');
  const result = value.trim();
  if (result.length < min || result.length > max)
    invalid(field + ' must have ' + min + '–' + max + ' characters.');
  return result;
}
function option(value, field, values) {
  if (typeof value !== 'string' || !values.includes(value)) invalid('Invalid ' + field + '.');
  return value;
}
function decimal(value, field, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== 'number' && typeof value !== 'string') invalid(field + ' must be a number.');
  const string = String(value);
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(string) || !Number.isFinite(Number(string))) {
    invalid(field + ' must be non-negative with up to 10 whole digits and 2 decimal places.');
  }
  return string;
}

export function vehicleId(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  ) {
    invalid('Invalid vehicle ID.');
  }
  return value;
}

export function validateVehicle(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    invalid('Request body must be a JSON object.');
  for (const field of Object.keys(body)) {
    if (!fields.includes(field)) invalid('Unexpected vehicle field: ' + field);
  }
  if (partial && !Object.keys(body).length) invalid('Provide at least one vehicle field.');
  const result = {};
  const has = (field) => Object.hasOwn(body, field);
  if (!partial || has('registrationNumber')) {
    const registration = text(body.registrationNumber, 'Registration number', 2, 40)
      .toUpperCase()
      .replace(/\s+/g, ' ');
    if (!/^[A-Z0-9][A-Z0-9 -]*[A-Z0-9]$/.test(registration))
      invalid('Registration number must use letters, digits, spaces or hyphens.');
    result.registrationNumber = registration;
  }
  if (!partial || has('name')) result.name = text(body.name, 'Vehicle name', 2, 150);
  if (!partial || has('vehicleType'))
    result.vehicleType = option(body.vehicleType, 'vehicle type', VEHICLE_TYPES);
  if (has('status')) result.status = option(body.status, 'vehicle status', VEHICLE_STATUSES);
  else if (!partial) result.status = 'AVAILABLE';
  if (has('capacityKg')) result.capacityKg = decimal(body.capacityKg, 'Capacity (kg)', true);
  if (has('passengerSeats')) {
    const seats = body.passengerSeats;
    if (seats !== null && (!Number.isInteger(seats) || seats < 1 || seats > 32767))
      invalid('Enter a positive whole number of passenger seats or leave it blank.');
    result.passengerSeats = seats;
  }
  if (has('odometerKm')) result.odometerKm = decimal(body.odometerKm, 'Odometer (km)');
  else if (!partial) result.odometerKm = '0';
  return result;
}

export function validateVehicleQuery(query = {}) {
  for (const field of Object.keys(query)) {
    if (!['q', 'status', 'page', 'limit'].includes(field)) invalid('Unexpected query field: ' + field);
  }
  function integer(raw, fallback, max, field) {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || Number(raw) > max)
      invalid(field + ' must be between 1 and ' + max + '.');
    return Number(raw);
  }
  const result = {
    page: integer(query.page, 1, 10000, 'Page'),
    limit: integer(query.limit, 10, 100, 'Limit'),
  };
  if (query.q !== undefined) {
    if (typeof query.q !== 'string' || query.q.trim().length > 100)
      invalid('Search must be at most 100 characters.');
    if (query.q.trim()) result.q = query.q.trim();
  }
  if (query.status !== undefined)
    result.status = option(query.status, 'vehicle status', VEHICLE_STATUSES);
  return result;
}
