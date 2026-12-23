import { authSession } from './authSession.js';
const base = '/workflow-review';
export const templates = () => authSession.authorizedRequest(base + '/templates');
export const runs = (page) => authSession.authorizedRequest(base + '/runs?page=' + page);
export const reviews = (page) => authSession.authorizedRequest(base + '/reviews?page=' + page);
export const startWorkflow = (body) =>
  authSession.authorizedRequest(base + '/runs', { method: 'POST', body });
export const cancelWorkflow = (id) =>
  authSession.authorizedRequest(base + '/runs/' + encodeURIComponent(id) + '/cancel', {
    method: 'POST',
    body: {},
  });
export const decideReview = (id, body) =>
  authSession.authorizedRequest(base + '/reviews/' + encodeURIComponent(id) + '/decision', {
    method: 'POST',
    body,
  });
