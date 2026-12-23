import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { READ_ROLES, WRITE_ROLES } from '../validators/aiValidator.js';
import * as c from '../controllers/aiController.js';
const router = Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
const read = requireRoles(...READ_ROLES),
  write = requireRoles(...WRITE_ROLES);
const limiter = rateLimit({
  windowMs: 60000,
  limit: 12,
  keyGenerator: (req) => req.organizationId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      message: 'Too many AI requests. Try again in one minute.',
      code: 'AI_RATE_LIMIT',
    }),
});
router.get('/overview', read, c.overview);
router.get('/runs', read, c.runs);
router.post('/chat', write, limiter, c.chat);
router.post('/runs', write, limiter, c.run);
export default router;
