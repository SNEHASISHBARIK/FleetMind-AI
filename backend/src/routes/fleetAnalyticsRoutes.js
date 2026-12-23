import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { authHandler, authReply } from '../utils/authError.js';
import { READ_ROLES } from '../validators/aiValidator.js';
import { createFleetAnalytics, validateFilters } from '../services/fleetAnalyticsService.js';
const router = Router(),
  service = createFleetAnalytics(prisma);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware, requireRoles(...READ_ROLES));
router.use(
  rateLimit({
    windowMs: 60000,
    limit: 60,
    keyGenerator: (req) => req.organizationId,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many analytics requests. Wait a minute.',
        code: 'ANALYTICS_RATE_LIMIT',
      }),
  }),
);
router.get(
  '/summary',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Organization analytics.',
      await service.summary(req.organizationId, validateFilters(req.query)),
    ),
  ),
);
router.get(
  '/vehicles',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Fleet performance.',
      await service.vehicles(req.organizationId, validateFilters(req.query, true)),
    ),
  ),
);
export default router;
