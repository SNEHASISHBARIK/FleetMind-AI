import { Router } from 'express';
import { authenticate } from '../middleware/authMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { ROLES } from '../constants/roles.js';
import * as controller from '../controllers/vehicleController.js';

const router = Router();
const read = requireRoles(ROLES.OWNER, ROLES.ADMIN, ROLES.MANAGER, ROLES.DISPATCHER, ROLES.VIEWER);
const write = requireRoles(ROLES.OWNER, ROLES.ADMIN, ROLES.MANAGER);
const remove = requireRoles(ROLES.OWNER, ROLES.ADMIN);

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(authenticate, tenantMiddleware);
router.get('/', read, controller.list);
router.get('/:id', read, controller.get);
router.post('/', write, controller.create);
router.patch('/:id', write, controller.update);
router.delete('/:id', remove, controller.remove);
export default router;
