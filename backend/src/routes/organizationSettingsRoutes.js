import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import prisma from '../config/database.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { AuthError, authHandler, authReply } from '../utils/authError.js';
import {
  ADMIN_ROLES,
  createOrganizationSettings,
  validateProfile,
  validateOrganization,
  validateMember,
  validateMemberId,
  validatePage,
} from '../services/organizationSettingsService.js';
const router = Router(),
  service = createOrganizationSettings(prisma);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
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
        message: 'Too many settings requests. Wait a minute.',
        code: 'SETTINGS_RATE_LIMIT',
      }),
  }),
);
const writes = rateLimit({
  windowMs: 60000,
  limit: 20,
  keyGenerator: (req) => req.organizationId + ':' + req.auth.memberId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      message: 'Too many settings changes. Wait a minute.',
      code: 'SETTINGS_WRITE_LIMIT',
    }),
});
function json(req) {
  if (!req.is('application/json'))
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
}
router.get(
  '/',
  authHandler(async (req, res) => authReply(res, 200, 'Settings.', await service.get(req.auth))),
);
router.patch(
  '/profile',
  writes,
  authHandler(async (req, res) => {
    json(req);
    return authReply(
      res,
      200,
      'Profile saved.',
      await service.profile(req.auth, validateProfile(req.body)),
    );
  }),
);
router.patch(
  '/organization',
  requireRoles(...ADMIN_ROLES),
  writes,
  authHandler(async (req, res) => {
    json(req);
    return authReply(
      res,
      200,
      'Organization settings saved.',
      await service.organization(req.auth, validateOrganization(req.body)),
    );
  }),
);
router.get(
  '/members',
  requireRoles(...ADMIN_ROLES),
  authHandler(async (req, res) =>
    authReply(
      res,
      200,
      'Organization members.',
      await service.members(req.auth, validatePage(req.query)),
    ),
  ),
);
router.patch(
  '/members/:id',
  requireRoles('OWNER'),
  writes,
  authHandler(async (req, res) => {
    json(req);
    return authReply(
      res,
      200,
      'Membership saved.',
      await service.member(req.auth, validateMemberId(req.params.id), validateMember(req.body)),
    );
  }),
);
export default router;
