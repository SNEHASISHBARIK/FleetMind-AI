import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { AuthError, authHandler, authReply } from '../utils/authError.js';
import { READ_ROLES, WRITE_ROLES } from '../validators/aiValidator.js';
import { predictionGateway } from '../services/predictionGateway.js';
import {
  createPredictionService,
  validatePrediction,
  validatePage,
} from '../services/predictionCore.js';
const router = Router(),
  service = createPredictionService(prisma, predictionGateway);
const read = requireRoles(...READ_ROLES),
  write = requireRoles(...WRITE_ROLES);
const limit = rateLimit({
  windowMs: 60000,
  limit: 12,
  keyGenerator: (req) => req.organizationId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      message: 'Too many analysis requests. Wait a minute.',
      code: 'PREDICTION_RATE_LIMIT',
    }),
});
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
router.get(
  '/options',
  read,
  authHandler(async (req, res) =>
    authReply(res, 200, 'Organization analysis inputs.', await service.options(req.organizationId)),
  ),
);
router.get(
  '/history',
  read,
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Analysis history.',
      await service.history(req.organizationId, validatePage(req.query)),
    ),
  ),
);
router.post(
  '/runs',
  write,
  limit,
  authHandler(async (req, res) => {
    if (!req.is('application/json'))
      throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
    authReply(
      res,
      201,
      'Analysis saved.',
      await service.run(req.organizationId, req.auth.memberId, validatePrediction(req.body)),
    );
  }),
);
export default router;
