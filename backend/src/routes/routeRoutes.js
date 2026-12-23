import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { READ_ROLES, WRITE_ROLES } from '../validators/routeValidator.js';
import * as c from '../controllers/routeController.js';
const router = Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
const read = requireRoles(...READ_ROLES),
  write = requireRoles(...WRITE_ROLES);
const calculateLimit = rateLimit({
  windowMs: 60000,
  limit: 20,
  keyGenerator: (req) => req.organizationId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      message: 'Too many route calculations. Try again in a minute.',
      code: 'ROUTE_RATE_LIMIT',
    }),
});
router.get('/', read, c.list);
router.get('/shipments', read, c.shipments);
router.post('/preview', write, calculateLimit, c.preview);
router.post('/', write, calculateLimit, c.create);
router.patch('/:id/cancel', write, c.cancel);
export default router;
