import { authSession } from './authSession.js';
const base = '/tracking';
const path = (id) => base + '/' + encodeURIComponent(id);
export const listTracking = () => authSession.authorizedRequest(base);
export const trackingOverview = () => authSession.authorizedRequest(base + '/overview');
export const getTracking = (id) => authSession.authorizedRequest(path(id));
export const trackingOptions = (id) => authSession.authorizedRequest(path(id) + '/options');
export const trackingHistory = (id) => authSession.authorizedRequest(path(id) + '/history?limit=50');
export const startTracking = (id, routePlanId) =>
  authSession.authorizedRequest(path(id) + '/start', {
    method: 'POST',
    body: routePlanId ? { routePlanId } : {},
  });
export const pauseTracking = (id) =>
  authSession.authorizedRequest(path(id) + '/pause', { method: 'POST', body: {} });
export const trackingTicket = () =>
  authSession.authorizedRequest(base + '/socket-ticket', { method: 'POST', body: {} });
const api =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? '/api/v1' : 'http://localhost:5000/api/v1');
export const socketOrigin = new URL(api, window.location.origin).origin;
export const socketPath = '/fleetmind-tracking/socket.io';
export const TRACK_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const SIMULATE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
