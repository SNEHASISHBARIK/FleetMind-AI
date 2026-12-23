import { authSession } from './authSession.js';
const base = '/notification-inbox';
export const list = (page, status, severity) =>
  authSession.authorizedRequest(base + '/records?' + new URLSearchParams({ page, status, severity }));
export const scan = () => authSession.authorizedRequest(base + '/scan', { method: 'POST', body: {} });
export const markRead = (id) =>
  authSession.authorizedRequest(base + '/records/' + id + '/read', { method: 'PATCH', body: {} });
export const markAllRead = () =>
  authSession.authorizedRequest(base + '/read-all', { method: 'POST', body: {} });
