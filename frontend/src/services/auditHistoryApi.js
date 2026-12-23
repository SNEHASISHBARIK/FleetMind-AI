import { authSession } from './authSession.js';
const base = '/audit-history';
export const records = (days, page, resource, actor, q) =>
  authSession.authorizedRequest(
    base + '/records?' + new URLSearchParams({ days, page, resource, actor, q }),
  );
export const detail = (id) => authSession.authorizedRequest(base + '/records/' + encodeURIComponent(id));
