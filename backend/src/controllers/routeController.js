import { AuthError, authReply, authFail } from '../utils/authError.js';
import { validatePlan, validatePage, uuid } from '../validators/routeValidator.js';
import { noBody } from '../validators/trackingValidator.js';
import { routes } from '../services/routeService.js';
function handler(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return next(e);
      if (e instanceof AuthError) return authFail(res, e.status, e.message, e.code);
      console.error('FleetMind route request failed:', e?.code || e?.name || 'Error');
      return authFail(res, 500, 'Route planning unavailable.', 'INTERNAL_ERROR');
    }
  };
}
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}
export const shipments = handler(async (req, res) =>
  authReply(res, 200, 'Open shipments.', await routes.shipments(req.organizationId)),
);
export const list = handler(async (req, res) =>
  authReply(res, 200, 'Route plans.', await routes.list(req.organizationId, validatePage(req.query))),
);
export const preview = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    200,
    'Route calculated.',
    await routes.preview(req.organizationId, validatePlan(req.body)),
  );
});
export const create = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    201,
    'Route plan saved.',
    await routes.save(req.organizationId, req.auth.memberId, validatePlan(req.body, true)),
  );
});
export const cancel = handler(async (req, res) => {
  noBody(req.body);
  authReply(
    res,
    200,
    'Route plan cancelled.',
    await routes.cancel(req.organizationId, req.auth.memberId, uuid(req.params.id)),
  );
});
