import { authSession } from './authSession.js';
export const aiOverview = () => authSession.authorizedRequest('/ai/overview');
export const aiRuns = (page = 1) =>
  authSession.authorizedRequest('/ai/runs?page=' + encodeURIComponent(page));
export const askAI = (body) =>
  authSession.authorizedRequest('/ai/chat', { method: 'POST', body, timeoutMs: 50000 });
export const runAI = (agent) =>
  authSession.authorizedRequest('/ai/runs', { method: 'POST', body: { agent }, timeoutMs: 50000 });
