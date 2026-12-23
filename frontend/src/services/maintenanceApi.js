import { authSession } from './authSession.js';
const base = '/maintenance-live';
export const options = (q) =>
  authSession.authorizedRequest(base + '/options?' + new URLSearchParams({ q }));
export const records = (page, status, vehicleId) =>
  authSession.authorizedRequest(
    base + '/records?' + new URLSearchParams({ page, status, ...(vehicleId ? { vehicleId } : {}) }),
  );
export const save = (id, body) =>
  authSession.authorizedRequest(base + '/records' + (id ? '/' + id : ''), {
    method: id ? 'PATCH' : 'POST',
    body,
  });
export const transition = (id, status, version) =>
  authSession.authorizedRequest(base + '/records/' + id + '/status', {
    method: 'PATCH',
    body: { status, version },
  });
