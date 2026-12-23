import { AuthError, authHandler } from '../utils/authError.js';
import { ROLES } from '../constants/roles.js';

export function assertRole(auth, allowed) {
  if (!auth) throw new AuthError(401, 'Authentication required.', 'UNAUTHENTICATED');
  if (!allowed.includes(auth.role)) throw new AuthError(403, 'Insufficient permissions.', 'FORBIDDEN');
}

export function requireRoles(...allowed) {
  if (!allowed.length || allowed.some((role) => !Object.values(ROLES).includes(role))) {
    throw new Error('Invalid role configuration.');
  }
  return authHandler((req, res, next) => {
    assertRole(req.auth, allowed);
    next();
  });
}
