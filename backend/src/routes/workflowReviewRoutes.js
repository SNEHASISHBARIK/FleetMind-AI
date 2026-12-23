import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { AuthError, authHandler, authReply } from '../utils/authError.js';
import { READ_ROLES, WRITE_ROLES } from '../validators/aiValidator.js';
import { aiGateway } from '../services/aiGatewayService.js';
import {
  createWorkflowService,
  TEMPLATES,
  APPROVER_ROLES,
  validateStart,
  validateDecision,
  validateId,
  validatePage,
} from '../services/workflowReviewCore.js';

const router = Router(),
  service = createWorkflowService(prisma, aiGateway);
const read = requireRoles(...READ_ROLES),
  write = requireRoles(...WRITE_ROLES),
  approve = requireRoles(...APPROVER_ROLES);
const limit = rateLimit({
  windowMs: 60000,
  limit: 15,
  keyGenerator: (req) => req.organizationId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      message: 'Too many workflow changes. Wait a minute.',
      code: 'WORKFLOW_RATE_LIMIT',
    }),
});
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}
router.get(
  '/templates',
  read,
  authHandler(async (req, res) =>
    authReply(res, 200, 'Workflow templates.', {
      templates: TEMPLATES,
      service: await aiGateway.health(),
    }),
  ),
);
router.get(
  '/runs',
  read,
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Workflow history.',
      await service.list(req.organizationId, validatePage(req.query)),
    ),
  ),
);
router.post(
  '/runs',
  write,
  limit,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      202,
      'Workflow started.',
      await service.start(req.organizationId, req.auth.memberId, validateStart(req.body)),
    );
  }),
);
router.post(
  '/runs/:id/cancel',
  write,
  limit,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Workflow cancelled.',
      await service.cancel(req.organizationId, req.auth.memberId, validateId(req.params.id)),
    );
  }),
);
router.get(
  '/reviews',
  read,
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Review requests.',
      await service.reviews(req.organizationId, validatePage(req.query)),
    ),
  ),
);
router.post(
  '/reviews/:id/decision',
  approve,
  limit,
  authHandler(async (req, res) => {
    json(req);
    authReply(
      res,
      200,
      'Review decision saved.',
      await service.decide(
        req.organizationId,
        req.auth.memberId,
        validateId(req.params.id),
        validateDecision(req.body),
      ),
    );
  }),
);
export default router;
