import { authSession } from './authSession.js';
export const STATUSES = ['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED', 'DELIVERED', 'CANCELLED'];
export const LABELS = {
  PENDING: 'Pending',
  ASSIGNED: 'Assigned',
  IN_TRANSIT: 'In transit',
  DELAYED: 'Delayed',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
export const READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const OPERATE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const TRANSITIONS = {
  PENDING: ['CANCELLED'],
  ASSIGNED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['DELAYED', 'DELIVERED', 'CANCELLED'],
  DELAYED: ['IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};
export const isShipmentId = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
function query({ q = '', status = '', page = 1, limit = 10 } = {}) {
  const p = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q.trim()) p.set('q', q.trim());
  if (status) p.set('status', status);
  return p.toString();
}
const path = (id) => '/shipments/' + encodeURIComponent(id);
export const listShipments = (q) => authSession.authorizedRequest('/shipments?' + query(q));
export const getShipment = (id) => authSession.authorizedRequest(path(id));
export const createShipment = (body) =>
  authSession.authorizedRequest('/shipments', { method: 'POST', body });
export const updateShipment = (id, body) =>
  authSession.authorizedRequest(path(id), { method: 'PATCH', body });
export const dispatchOptions = (id, q) =>
  authSession.authorizedRequest(path(id) + '/dispatch-options?' + query(q));
export const dispatchShipment = (id, assignmentId) =>
  authSession.authorizedRequest(path(id) + '/dispatch', { method: 'POST', body: { assignmentId } });
export const transitionShipment = (id, status, note) =>
  authSession.authorizedRequest(path(id) + '/status', { method: 'PATCH', body: { status, note } });
