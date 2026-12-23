import { Router } from 'express';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { TRACK_ROLES, SIMULATE_ROLES } from '../validators/trackingValidator.js';
import * as c from '../controllers/trackingController.js';
const router = Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
const read = requireRoles(...TRACK_ROLES),
  write = requireRoles(...SIMULATE_ROLES);
router.get('/', read, c.list);
router.get('/overview', read, c.overview);
router.post('/socket-ticket', read, c.ticket);
router.get('/:id', read, c.state);
router.get('/:id/history', read, c.history);
router.get('/:id/options', read, c.options);
router.post('/:id/start', write, c.start);
router.post('/:id/pause', write, c.pause);
export default router;
