import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { AuthError, authHandler, authReply } from '../utils/authError.js';
import { READ_ROLES } from '../validators/aiValidator.js';
import {
  createNotificationInbox,
  validateFilters,
  validateEmpty,
  validateId,
} from '../services/notificationInboxService.js';
const router = Router(),
  service = createNotificationInbox(prisma);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware, requireRoles(...READ_ROLES));
const limiter = (limit) =>
  rateLimit({
    windowMs: 60000,
    limit,
    keyGenerator: (req) => req.organizationId + ':' + req.auth.memberId,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many notification requests. Wait a minute.',
        code: 'NOTIFICATION_RATE_LIMIT',
      }),
  });
router.use(limiter(120));
const scanLimit = limiter(12);
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
  validateEmpty(req.body);
}
router.get(
  '/records',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Notifications.',
      await service.list(req.organizationId, req.auth.memberId, validateFilters(req.query)),
    ),
  ),
);
router.post(
  '/scan',
  scanLimit,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Fleet alerts checked.',
      await service.scan(req.organizationId, req.auth.memberId),
    );
  }),
);
router.post(
  '/read-all',
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Notifications marked read.',
      await service.markAllRead(req.organizationId, req.auth.memberId),
    );
  }),
);
router.patch(
  '/records/:id/read',
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Notification marked read.',
      await service.markRead(req.organizationId, req.auth.memberId, validateId(req.params.id)),
    );
  }),
);
export default router;
