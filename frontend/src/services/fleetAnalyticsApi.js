import { authSession } from './authSession.js';
const base = '/fleet-analytics';
export const summary = (days) =>
  authSession.authorizedRequest(base + '/summary?days=' + encodeURIComponent(days));
export const vehicles = (days, page, status) =>
  authSession.authorizedRequest(
    base +
      '/vehicles?days=' +
      encodeURIComponent(days) +
      '&page=' +
      encodeURIComponent(page) +
      '&status=' +
      encodeURIComponent(status),
  );
