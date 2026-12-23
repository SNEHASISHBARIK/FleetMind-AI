import { AuthError, authReply, authFail } from '../utils/authError.js';
import {
  validateDriver,
  validateDriverQuery,
  validateAssignment,
  uuid,
} from '../validators/driverValidator.js';
import { drivers } from '../services/driverService.js';
function handler(work) {
  return async (req, res, next) => {
    try {
      await work(req, res);
    } catch (error) {
      if (res.headersSent) return next(error);
      if (error instanceof AuthError) return authFail(res, error.status, error.message, error.code);
      console.error('FleetMind driver request failed:', error?.code || error?.name || 'Error');
      return authFail(res, 500, 'Driver service unavailable.', 'INTERNAL_ERROR');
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
    'Drivers loaded.',
    await drivers.list(req.organizationId, validateDriverQuery(req.query)),
  ),
);
export const get = handler(async (req, res) =>
  authReply(res, 200, 'Driver loaded.', await drivers.get(req.organizationId, id(req))),
);
export const availableVehicles = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Available vehicles loaded.',
    await drivers.availableVehicles(req.organizationId, validateDriverQuery(req.query, true)),
  ),
);
export const create = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    201,
    'Driver created.',
    await drivers.create(req.organizationId, req.auth.memberId, validateDriver(req.body)),
  );
});
export const update = handler(async (req, res) => {
  json(req);
  authReply(
    res,
    200,
    'Driver updated.',
    await drivers.update(
      req.organizationId,
      req.auth.memberId,
      id(req),
      validateDriver(req.body, { partial: true }),
    ),
  );
});
export const remove = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Driver deleted.',
    await drivers.remove(req.organizationId, req.auth.memberId, id(req)),
  ),
);
export const assign = handler(async (req, res) => {
  json(req);
  const { vehicleId } = validateAssignment(req.body);
  authReply(
    res,
    201,
    'Vehicle assigned.',
    await drivers.assign(req.organizationId, req.auth.memberId, id(req), vehicleId),
  );
});
export const release = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Vehicle assignment ended.',
    await drivers.release(req.organizationId, req.auth.memberId, id(req)),
  ),
);
