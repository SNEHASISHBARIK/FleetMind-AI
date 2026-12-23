import { AuthError, authReply, authFail } from '../utils/authError.js';
import { validateChat, validateAgent, validateHistory } from '../validators/aiValidator.js';
import { ai } from '../services/aiService.js';
function handler(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return next(e);
      if (e instanceof AuthError) return authFail(res, e.status, e.message, e.code);
      console.error('FleetMind AI request failed:', e?.code || e?.name || 'Error');
      return authFail(res, 500, 'Unable to process the AI request.', 'INTERNAL_ERROR');
    }
  };
}
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}
export const overview = handler(async (req, res) =>
  authReply(res, 200, 'Fleet intelligence overview.', await ai.overview(req.organizationId)),
);
export const runs = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Agent history.',
    await ai.history(req.organizationId, validateHistory(req.query)),
  ),
);
export const chat = handler(async (req, res) => {
  json(req);
  authReply(res, 200, 'Copilot response.', await ai.chat(req.organizationId, validateChat(req.body)));
});
export const run = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    201,
    'Analysis run recorded.',
    await ai.run(req.organizationId, req.auth.memberId, validateAgent(req.body)),
  );
});
