import { AuthError } from '../utils/authError.js';
export const DRIVER_STATUSES = Object.freeze(['AVAILABLE', 'ON_DUTY', 'ON_LEAVE', 'INACTIVE']);
export const MANUAL_STATUSES = Object.freeze(['AVAILABLE', 'ON_LEAVE', 'INACTIVE']);
const fields = ['name', 'phone', 'licenseNumber', 'licenseExpiresAt', 'status'];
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
function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('Request body must be a JSON object.');
  for (const field of Object.keys(value))
    if (!allowed.includes(field)) invalid('Unexpected field: ' + field);
}
export function uuid(value, field = 'driver ID') {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
  )
    invalid('Invalid ' + field + '.');
  return value;
}
export function dateOnly(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    invalid('License expiry must use YYYY-MM-DD.');
  const result = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(result.getTime()) || result.toISOString().slice(0, 10) !== value)
    invalid('Invalid license expiry date.');
  return result;
}
export function validateDriver(body, { partial = false } = {}) {
  object(body, fields);
  if (partial && !Object.keys(body).length) invalid('Provide at least one driver field.');
  const has = (field) => Object.hasOwn(body, field);
  const result = {};
  if (!partial || has('name')) result.name = text(body.name, 'Driver name', 2, 150);
  if (!partial || has('licenseNumber')) {
    const license = text(body.licenseNumber, 'License number', 2, 80).toUpperCase().replace(/\s+/g, ' ');
    if (!/^[A-Z0-9][A-Z0-9 -]*[A-Z0-9]$/.test(license))
      invalid('License number must use letters, digits, spaces or hyphens.');
    result.licenseNumber = license;
  }
  if (has('phone')) {
    if (body.phone === null) result.phone = null;
    else {
      const phone = text(body.phone, 'Phone number', 7, 25);
      if (!/^[+0-9() -]+$/.test(phone) || phone.replace(/\D/g, '').length < 7)
        invalid('Invalid phone number.');
      result.phone = phone;
    }
  }
  if (has('licenseExpiresAt')) result.licenseExpiresAt = dateOnly(body.licenseExpiresAt);
  if (has('status')) {
    if (!MANUAL_STATUSES.includes(body.status))
      invalid('On duty is set automatically when a vehicle is assigned.');
    result.status = body.status;
  } else if (!partial) result.status = 'AVAILABLE';
  return result;
}
export function validateAssignment(body) {
  object(body, ['vehicleId']);
  return { vehicleId: uuid(body.vehicleId, 'vehicle ID') };
}
export function validateDriverQuery(query = {}, availableOnly = false) {
  const permitted = availableOnly ? ['q', 'page', 'limit', 'purpose'] : ['q', 'status', 'page', 'limit'];
  for (const key of Object.keys(query))
    if (!permitted.includes(key)) invalid('Unexpected query field: ' + key);
  function integer(raw, fallback, max, name) {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || Number(raw) > max)
      invalid(name + ' must be between 1 and ' + max + '.');
    return Number(raw);
  }
  const result = {
    page: integer(query.page, 1, 10000, 'Page'),
    limit: integer(query.limit, 10, 100, 'Limit'),
  };
  if (query.purpose !== undefined) {
    if (!['CARGO', 'PASSENGER', 'BOTH'].includes(query.purpose)) invalid('Invalid vehicle purpose.');
    result.purpose = query.purpose;
  }
  if (query.q !== undefined) {
    if (typeof query.q !== 'string' || query.q.trim().length > 100)
      invalid('Search must be at most 100 characters.');
    if (query.q.trim()) result.q = query.q.trim();
  }
  if (query.status !== undefined) {
    if (!DRIVER_STATUSES.includes(query.status)) invalid('Invalid driver status.');
    result.status = query.status;
  }
  return result;
}
