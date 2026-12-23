import { AuthError } from '../utils/authError.js';
import { shipmentId as uuid } from './trackingValidator.js';
export const READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const OPEN = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED'];
export const OBJECTIVES = ['FASTEST', 'SHORTEST', 'LOWEST_FUEL_COST'];
export const MODES = ['AUTO', 'ESTIMATE'];
const bad = (message) => new AuthError(400, message, 'VALIDATION_ERROR');
function numeric(v, min, max, label) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw bad(label + ' must be between ' + min + ' and ' + max + '.');
  return v;
}
export function validatePlan(body, save = false) {
  const keys = [
    'shipmentId',
    'economy',
    'fuelPrice',
    'speed',
    'objective',
    'mode',
    ...(save ? ['optionId'] : []),
  ];
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    throw bad('Invalid route planning fields.');
  if (!OBJECTIVES.includes(body.objective) || !MODES.includes(body.mode))
    throw bad('Select a routing mode and objective.');
  const input = {
    shipmentId: uuid(body.shipmentId),
    economy: numeric(body.economy, 0.5, 100, 'Fuel economy'),
    fuelPrice: numeric(body.fuelPrice, 1, 1000, 'Fuel price'),
    speed: numeric(body.speed, 5, 120, 'Reference speed'),
    objective: body.objective,
    mode: body.mode,
  };
  if (save) {
    if (typeof body.optionId !== 'string' || !/^[a-f0-9]{64}$/.test(body.optionId))
      throw bad('Choose a calculated route option.');
    input.optionId = body.optionId;
  }
  return input;
}
export function validatePage(query) {
  if (
    Object.keys(query).some((k) => k !== 'page') ||
    (query.page !== undefined &&
      (typeof query.page !== 'string' || !/^\d{1,5}$/.test(query.page) || +query.page < 1))
  )
    throw bad('Invalid page.');
  return Number(query.page || 1);
}
export { uuid };
