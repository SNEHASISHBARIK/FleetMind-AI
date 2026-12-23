import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { AuthError, authHandler, authReply } from '../utils/authError.js';
import { READ_ROLES, WRITE_ROLES } from '../validators/aiValidator.js';
import {
  createFuelAnalytics,
  validateFilters,
  validateSearch,
  validateFuel,
  validateId,
  validateDelete,
} from '../services/fuelAnalyticsService.js';
const router = Router(),
  service = createFuelAnalytics(prisma),
  write = requireRoles(...WRITE_ROLES);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware, requireRoles(...READ_ROLES));
router.use(
  rateLimit({
    windowMs: 60000,
    limit: 120,
    keyGenerator: (req) => req.organizationId,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many fuel requests. Wait a minute.',
        code: 'FUEL_RATE_LIMIT',
      }),
  }),
);
const json = (req) => {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
};
router.get(
  '/options',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Vehicles.',
      await service.options(req.organizationId, validateSearch(req.query)),
    ),
  ),
);
router.get(
  '/records',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Fuel purchases.',
      await service.list(req.organizationId, validateFilters(req.query)),
    ),
  ),
);
router.post(
  '/records',
  write,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      201,
      'Fuel purchase recorded.',
      await service.save(req.organizationId, req.auth.memberId, validateFuel(req.body)),
    );
  }),
);
router.patch(
  '/records/:id',
  write,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Fuel purchase updated.',
      await service.save(
        req.organizationId,
        req.auth.memberId,
        validateFuel(req.body, true),
        validateId(req.params.id),
      ),
    );
  }),
);
router.delete(
  '/records/:id',
  write,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Fuel purchase deleted.',
      await service.remove(
        req.organizationId,
        req.auth.memberId,
        validateId(req.params.id),
        validateDelete(req.body),
      ),
    );
  }),
);
export default router;
