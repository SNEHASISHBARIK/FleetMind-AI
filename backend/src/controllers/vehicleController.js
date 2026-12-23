import { AuthError, authReply, authFail } from '../utils/authError.js';
import { validateVehicle, validateVehicleQuery, vehicleId } from '../validators/vehicleValidator.js';
import { vehicles } from '../services/vehicleService.js';

function handler(work) {
  return async (req, res, next) => {
    try {
      await work(req, res);
    } catch (error) {
      if (res.headersSent) return next(error);
      if (error instanceof AuthError) return authFail(res, error.status, error.message, error.code);
      console.error('FleetMind vehicle request failed:', error?.code || error?.name || 'Error');
      return authFail(res, 500, 'Vehicle service unavailable.', 'INTERNAL_ERROR');
    }
  };
}
function requireJson(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}

export const list = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Vehicles loaded.',
    await vehicles.list(req.organizationId, validateVehicleQuery(req.query)),
  ),
);

export const get = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Vehicle loaded.',
    await vehicles.get(req.organizationId, vehicleId(req.params.id)),
  ),
);

export const create = handler(async (req, res) => {
  requireJson(req);
  authReply(
    res,
    201,
    'Vehicle created.',
    await vehicles.create(req.organizationId, req.auth.memberId, validateVehicle(req.body)),
  );
});

export const update = handler(async (req, res) => {
  requireJson(req);
  authReply(
    res,
    200,
    'Vehicle updated.',
    await vehicles.update(
      req.organizationId,
      req.auth.memberId,
      vehicleId(req.params.id),
      validateVehicle(req.body, { partial: true }),
    ),
  );
});

export const remove = handler(async (req, res) =>
  authReply(
    res,
    200,
    'Vehicle deleted.',
    await vehicles.remove(req.organizationId, req.auth.memberId, vehicleId(req.params.id)),
  ),
);
