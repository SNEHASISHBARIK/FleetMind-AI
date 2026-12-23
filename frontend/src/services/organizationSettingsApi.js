import { authSession } from './authSession.js';
const base = '/organization-settings';
export const get = () => authSession.authorizedRequest(base);
export const profile = (body) =>
  authSession.authorizedRequest(base + '/profile', { method: 'PATCH', body });
export const organization = (body) =>
  authSession.authorizedRequest(base + '/organization', { method: 'PATCH', body });
export const members = (page) =>
  authSession.authorizedRequest(base + '/members?' + new URLSearchParams({ page }));
export const member = (id, body) =>
  authSession.authorizedRequest(base + '/members/' + encodeURIComponent(id), { method: 'PATCH', body });
