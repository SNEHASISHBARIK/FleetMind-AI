import { authSession } from './authSession.js';

export const VEHICLE_TYPES = Object.freeze(['TRUCK', 'VAN', 'TRAILER', 'PICKUP', 'CAR', 'OTHER']);
export const VEHICLE_STATUSES = Object.freeze(['AVAILABLE', 'IN_TRANSIT', 'MAINTENANCE', 'INACTIVE']);
export const VEHICLE_LABELS = Object.freeze({
  AVAILABLE: 'Available',
  IN_TRANSIT: 'In transit',
  MAINTENANCE: 'Maintenance',
  INACTIVE: 'Inactive',
  TRUCK: 'Truck',
  VAN: 'Van',
  TRAILER: 'Trailer',
  PICKUP: 'Pickup',
  CAR: 'Car',
  OTHER: 'Other',
});
export const VEHICLE_READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const VEHICLE_WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER'];
export const VEHICLE_DELETE_ROLES = ['OWNER', 'ADMIN'];
export const formatQuantity = (value, unit) =>
  value == null
    ? 'Not set'
    : Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' ' + unit;

export function isVehicleId(id) {
  return (
    typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)
  );
}

export function listVehicles({ q = '', status = '', page = 1, limit = 10 } = {}) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q.trim()) params.set('q', q.trim());
  if (status) params.set('status', status);
  return authSession.authorizedRequest('/vehicles?' + params.toString());
}

const path = (id) => '/vehicles/' + encodeURIComponent(id);
export const getVehicle = (id) => authSession.authorizedRequest(path(id));
export const createVehicle = (body) =>
  authSession.authorizedRequest('/vehicles', { method: 'POST', body });
export const updateVehicle = (id, body) =>
  authSession.authorizedRequest(path(id), { method: 'PATCH', body });
export const deleteVehicle = (id) => authSession.authorizedRequest(path(id), { method: 'DELETE' });
