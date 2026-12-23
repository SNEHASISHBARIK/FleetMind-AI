import { authSession } from './authSession.js';
export const DRIVER_STATUSES = ['AVAILABLE', 'ON_DUTY', 'ON_LEAVE', 'INACTIVE'];
export const MANUAL_STATUSES = ['AVAILABLE', 'ON_LEAVE', 'INACTIVE'];
export const DRIVER_LABELS = {
  AVAILABLE: 'Available',
  ON_DUTY: 'On duty',
  ON_LEAVE: 'On leave',
  INACTIVE: 'Inactive',
};
export const READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER'];
export const ASSIGN_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const DELETE_ROLES = ['OWNER', 'ADMIN'];
export function isDriverId(id) {
  return (
    typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)
  );
}
function params({ q = '', status = '', purpose = '', page = 1, limit = 10 } = {}) {
  const result = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q.trim()) result.set('q', q.trim());
  if (status) result.set('status', status);
  if (purpose) result.set('purpose', purpose);
  return result.toString();
}
const path = (id) => '/drivers/' + encodeURIComponent(id);
export const listDrivers = (query) => authSession.authorizedRequest('/drivers?' + params(query));
export const getDriver = (id) => authSession.authorizedRequest(path(id));
export const createDriver = (body) =>
  authSession.authorizedRequest('/drivers', { method: 'POST', body });
export const updateDriver = (id, body) =>
  authSession.authorizedRequest(path(id), { method: 'PATCH', body });
export const deleteDriver = (id) => authSession.authorizedRequest(path(id), { method: 'DELETE' });
export const availableVehicles = (query) =>
  authSession.authorizedRequest('/drivers/available-vehicles?' + params(query));
export const assignVehicle = (id, vehicleId) =>
  authSession.authorizedRequest(path(id) + '/assignments', { method: 'POST', body: { vehicleId } });
export const releaseVehicle = (id) =>
  authSession.authorizedRequest(path(id) + '/assignments/current', { method: 'DELETE' });
