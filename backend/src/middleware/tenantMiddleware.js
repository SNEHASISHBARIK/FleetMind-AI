import { AuthError, authHandler } from '../utils/authError.js';

// The organization comes ONLY from a verified current membership.
// Never use an organizationId submitted by the browser as the tenant filter.
export function tenantMiddleware(req, res, next) {
  return attachTenant(req, res, next);
}

const attachTenant = authHandler((req, res, next) => {
  if (!req.auth?.organization?.id) {
    throw new AuthError(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  req.organizationId = req.auth.organization.id;
  next();
});
