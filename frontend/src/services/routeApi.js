import { authSession } from './authSession.js';
export const listRouteShipments = () => authSession.authorizedRequest('/routes/shipments');
export const listRoutePlans = (page = 1) =>
  authSession.authorizedRequest('/routes?page=' + encodeURIComponent(page));
export const previewRoute = (body) =>
  authSession.authorizedRequest('/routes/preview', { method: 'POST', body });
export const saveRoute = (body) => authSession.authorizedRequest('/routes', { method: 'POST', body });
export const cancelRoute = (id) =>
  authSession.authorizedRequest('/routes/' + encodeURIComponent(id) + '/cancel', {
    method: 'PATCH',
    body: {},
  });
