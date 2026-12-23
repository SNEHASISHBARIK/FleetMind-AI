import { AuthError, authHandler } from '../utils/authError.js';
import { verifyAccessToken } from '../utils/jwtUtils.js';
import { currentIdentity } from '../services/authService.js';

export const authenticate = authHandler(async (req, res, next) => {
  const match =
    typeof req.headers.authorization === 'string' &&
    /^Bearer ([A-Za-z0-9._-]+)$/i.exec(req.headers.authorization);
  if (!match) throw new AuthError(401, 'Authentication required.', 'UNAUTHENTICATED');
  let claims;
  try {
    claims = verifyAccessToken(match[1]);
  } catch {
    throw new AuthError(401, 'Invalid or expired access token.', 'INVALID_TOKEN');
  }
  // Role and active membership are refreshed from PostgreSQL on every request.
  req.auth = await currentIdentity(claims);
  req.sessionId = claims.sid;
  req.user = req.auth.user;
  next();
});

export default authenticate;
