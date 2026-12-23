import { AuthError, authReply, authFail } from '../utils/authError.js';
import { verifyAccessToken } from '../utils/jwtUtils.js';
import { tracking } from '../services/trackingService.js';
import { createTrackingTicket } from '../services/trackingTicketService.js';
import { shipmentId, noBody, historyLimit } from '../validators/trackingValidator.js';
import { startFields } from '../services/trackingPath.js';
function claims(req) {
  try {
    return verifyAccessToken(req.headers.authorization.split(' ')[1]);
  } catch {
    throw new AuthError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
}
function handler(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (res.headersSent) return next(e);
      if (e instanceof AuthError) return authFail(res, e.status, e.message, e.code);
      console.error('FleetMind tracking request failed:', e?.code || e?.name || 'Error');
      return authFail(res, 500, 'Tracking service unavailable.', 'INTERNAL_ERROR');
    }
  };
}
const id = (req) => shipmentId(req.params.id);
export const list = handler(async (req, res) =>
  authReply(res, 200, 'Trackable shipments.', await tracking.list(req.organizationId)),
);
export const overview = handler(async (req, res) =>
  authReply(res, 200, 'Fleet tracking overview.', await tracking.overview(req.organizationId)),
);
export const options = handler(async (req, res) =>
  authReply(res, 200, 'Tracking route options.', await tracking.options(req.organizationId, id(req))),
);
export const state = handler(async (req, res) =>
  authReply(res, 200, 'Tracking state.', await tracking.state(req.organizationId, id(req))),
);
export const history = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Simulated location history.',
    await tracking.history(req.organizationId, id(req), historyLimit(req.query)),
  ),
);
export const ticket = handler(async (req, res) => {
  noBody(req.body);
  authReply(res, 201, 'One-time tracking ticket.', await createTrackingTicket(claims(req)));
});
export const start = handler(async (req, res) => {
  authReply(
    res,
    200,
    'Simulation started.',
    await tracking.start(req.organizationId, id(req), claims(req), startFields(req.body)),
  );
});
export const pause = handler(async (req, res) => {
  noBody(req.body);
  authReply(res, 200, 'Simulation paused.', await tracking.pause(req.organizationId, id(req)));
});
