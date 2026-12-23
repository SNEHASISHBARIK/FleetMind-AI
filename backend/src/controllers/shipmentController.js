import { AuthError, authReply, authFail } from '../utils/authError.js';
import {
  validateShipment,
  validateQuery,
  validateDispatch,
  validateStatus,
  uuid,
} from '../validators/shipmentValidator.js';
import { shipments } from '../services/shipmentService.js';
function handler(work) {
  return async (req, res, next) => {
    try {
      await work(req, res);
    } catch (error) {
      if (res.headersSent) return next(error);
      if (error instanceof AuthError) return authFail(res, error.status, error.message, error.code);
      console.error('FleetMind shipment request failed:', error?.code || error?.name || 'Error');
      return authFail(res, 500, 'Shipment service unavailable.', 'INTERNAL_ERROR');
    }
  };
}
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}
const id = (req) => uuid(req.params.id);
export const list = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Shipments loaded.',
    await shipments.list(req.organizationId, validateQuery(req.query)),
  ),
);
export const get = handler(async (req, res) =>
  authReply(res, 200, 'Shipment loaded.', await shipments.get(req.organizationId, id(req))),
);
export const options = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Dispatch options loaded.',
    await shipments.options(req.organizationId, id(req), validateQuery(req.query, true)),
  ),
);
export const create = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    201,
    'Shipment created.',
    await shipments.create(req.organizationId, req.auth.memberId, validateShipment(req.body)),
  );
});
export const update = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    200,
    'Shipment updated.',
    await shipments.update(
      req.organizationId,
      req.auth.memberId,
      id(req),
      validateShipment(req.body, { partial: true }),
    ),
  );
});
export const dispatch = handler(async (req, res) => {
  json(req);
  const { assignmentId } = validateDispatch(req.body);
  authReply(
    res,
    200,
    'Shipment dispatched.',
    await shipments.dispatch(req.organizationId, req.auth.memberId, id(req), assignmentId),
  );
});
export const transition = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    200,
    'Shipment status updated.',
    await shipments.transition(req.organizationId, req.auth.memberId, id(req), validateStatus(req.body)),
  );
});
