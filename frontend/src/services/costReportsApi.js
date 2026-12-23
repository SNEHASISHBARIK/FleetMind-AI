import { authSession } from './authSession.js';
const base = '/cost-reports';
export const options = (q) =>
  authSession.authorizedRequest(base + '/options?' + new URLSearchParams({ q }));
export const records = (days, page, vehicleId, category) =>
  authSession.authorizedRequest(
    base +
      '/records?' +
      new URLSearchParams({ days, page, category, ...(vehicleId ? { vehicleId } : {}) }),
  );
export const save = (id, body) =>
  authSession.authorizedRequest(base + '/records' + (id ? '/' + id : ''), {
    method: id ? 'PATCH' : 'POST',
    body,
  });
export const remove = (id, version) =>
  authSession.authorizedRequest(base + '/records/' + id, { method: 'DELETE', body: { version } });
