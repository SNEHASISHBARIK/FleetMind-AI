import { AuthError } from '../utils/authError.js';
export const SHIPMENT_STATUSES = [
  'PENDING',
  'ASSIGNED',
  'IN_TRANSIT',
  'DELIVERED',
  'DELAYED',
  'CANCELLED',
];
export const ACTIVE_SHIPMENT_STATUSES = ['ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
export const TRANSITIONS = Object.freeze({
  PENDING: ['CANCELLED'],
  ASSIGNED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['DELAYED', 'DELIVERED', 'CANCELLED'],
  DELAYED: ['IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
});
const fields = [
  'cargoDescription',
  'customerName',
  'origin',
  'destination',
  'weightKg',
  'passengerCount',
  'scheduledDeliveryAt',
];
function invalid(message) {
  throw new AuthError(400, message, 'VALIDATION_ERROR');
}
function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('Request body must be a JSON object.');
  for (const field of Object.keys(value))
    if (!allowed.includes(field)) invalid('Unexpected field: ' + field);
}
function text(value, name, min, max) {
  if (typeof value !== 'string') invalid(name + ' is required.');
  const result = value.trim();
  if (result.length < min || result.length > max)
    invalid(name + ' must have ' + min + '–' + max + ' characters.');
  return result;
}
export function uuid(value, name = 'shipment ID') {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  )
    invalid('Invalid ' + name + '.');
  return value;
}
function weight(value) {
  if (
    !['string', 'number'].includes(typeof value) ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(value)) ||
    Number(value) <= 0
  )
    invalid('Weight must be positive with up to 10 whole digits and 2 decimal places.');
  return String(value);
}
function dateOnly(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    invalid(label + ' must use YYYY-MM-DD.');
  const result = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(result.getTime()) || result.toISOString().slice(0, 10) !== value)
    invalid('Invalid ' + label.toLowerCase() + '.');
  return result;
}
export function assertDistinctRoute(origin, destination) {
  if (origin.trim().toLowerCase() === destination.trim().toLowerCase())
    invalid('Pickup and destination must be different.');
}
export function validateShipment(body, { partial = false } = {}) {
  object(body, fields);
  if (partial && !Object.keys(body).length) invalid('Provide at least one shipment field.');
  const has = (f) => Object.hasOwn(body, f),
    result = {};
  const passenger = has('passengerCount');
  if (passenger) {
    if (has('weightKg') || has('cargoDescription'))
      invalid('Passenger trips cannot include cargo or weight.');
    if (!Number.isInteger(body.passengerCount) || body.passengerCount < 1 || body.passengerCount > 32767)
      invalid('Enter a whole passenger count between 1 and 32767.');
    result.passengerCount = body.passengerCount;
  } else {
    if (!partial || has('cargoDescription'))
      result.cargoDescription = text(body.cargoDescription, 'Cargo', 2, 200);
    if (!partial || has('weightKg')) result.weightKg = weight(body.weightKg);
  }
  for (const [field, label, max] of [
    ['customerName', passenger ? 'Lead passenger' : 'Customer', 150],
    ['origin', 'Pickup location', 250],
    ['destination', 'Destination', 250],
  ]) {
    if (!partial || has(field)) result[field] = text(body[field], label, 2, max);
  }
  if (!partial || has('scheduledDeliveryAt'))
    result.scheduledDeliveryAt = dateOnly(
      body.scheduledDeliveryAt,
      passenger ? 'Trip date' : 'Expected delivery date',
    );
  if (result.origin && result.destination) assertDistinctRoute(result.origin, result.destination);
  return result;
}
export function validateDispatch(body) {
  object(body, ['assignmentId']);
  return { assignmentId: uuid(body.assignmentId, 'assignment ID') };
}
export function validateStatus(body) {
  object(body, ['status', 'note']);
  if (!['IN_TRANSIT', 'DELAYED', 'DELIVERED', 'CANCELLED'].includes(body.status))
    invalid('Use a valid shipment status action.');
  const note = body.note === undefined ? '' : text(body.note, 'Note', 0, 500);
  if (['DELAYED', 'CANCELLED'].includes(body.status) && !note)
    invalid('A reason is required for delay or cancellation.');
  return { status: body.status, note };
}
export function validateQuery(query = {}, options = false) {
  const allowed = options ? ['q', 'page', 'limit'] : ['q', 'status', 'page', 'limit'];
  for (const f of Object.keys(query)) if (!allowed.includes(f)) invalid('Unexpected query field: ' + f);
  function integer(raw, def, max, name) {
    if (raw === undefined) return def;
    if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || Number(raw) > max)
      invalid(name + ' must be between 1 and ' + max + '.');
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
  if (query.status !== undefined) {
    if (!SHIPMENT_STATUSES.includes(query.status)) invalid('Invalid shipment status.');
    result.status = query.status;
  }
  return result;
}
