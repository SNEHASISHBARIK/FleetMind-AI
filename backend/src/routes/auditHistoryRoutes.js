import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { authHandler, authReply } from '../utils/authError.js';
import {
  AUDIT_ROLES,
  createAuditHistory,
  validateFilters,
  validateId,
} from '../services/auditHistoryService.js';
const router = Router(),
  service = createAuditHistory(prisma);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware, requireRoles(...AUDIT_ROLES));
router.use(
  rateLimit({
    windowMs: 60000,
    limit: 100,
    keyGenerator: (req) => req.organizationId + ':' + req.auth.memberId,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many audit history requests. Wait a minute.',
        code: 'AUDIT_RATE_LIMIT',
      }),
  }),
);
router.get(
  '/records',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Audit history.',
      await service.list(req.organizationId, validateFilters(req.query)),
    ),
  ),
);
router.get(
  '/records/:id',
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Audit event.',
      await service.detail(req.organizationId, validateId(req.params.id)),
    ),
  ),
);
export default router;
