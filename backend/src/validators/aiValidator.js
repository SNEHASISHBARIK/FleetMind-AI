import { AuthError } from '../utils/authError.js';
export const READ_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
export const WRITE_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];
export const AGENTS = ['orchestrator', 'route', 'monitor', 'cost', 'maintenance', 'report'];
export const AGENT_NAMES = {
  orchestrator: 'Orchestrator',
  route: 'Route Optimizer',
  monitor: 'Fleet Monitoring',
  cost: 'Cost Intelligence',
  maintenance: 'Maintenance Review',
  report: 'Reporting',
};
const bad = (message) => new AuthError(400, message, 'VALIDATION_ERROR');
function exact(body, keys) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    throw bad('Invalid AI request fields.');
}
export function validateChat(body) {
  exact(body, ['question', 'mode', 'allowExternal']);
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (question.length < 2 || question.length > 800) throw bad('Enter a question of 2–800 characters.');
  if (!['LOCAL', 'GEMINI'].includes(body.mode)) throw bad('Select local or Gemini mode.');
  if (body.mode === 'GEMINI' && body.allowExternal !== true)
    throw bad('Confirm external processing before using Gemini.');
  if (body.mode === 'LOCAL' && body.allowExternal !== undefined && body.allowExternal !== false)
    throw bad('Local mode does not send external requests.');
  return { question, mode: body.mode };
}
export function validateAgent(body) {
  exact(body, ['agent']);
  if (!AGENTS.includes(body.agent)) throw bad('Select a supported fleet agent.');
  return body.agent;
}
export function validateHistory(query) {
  if (
    Object.keys(query).some((k) => k !== 'page') ||
    (query.page !== undefined &&
      (typeof query.page !== 'string' || !/^\d{1,5}$/.test(query.page) || +query.page < 1))
  )
    throw bad('Invalid history page.');
  return Number(query.page || 1);
}
