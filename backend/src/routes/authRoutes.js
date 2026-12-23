import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { accessSecret } from '../utils/jwtUtils.js';
import { AuthError, authHandler } from '../utils/authError.js';
import * as controller from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { requireRoles } from '../middleware/roleMiddleware.js';
import { tenantMiddleware } from '../middleware/tenantMiddleware.js';
import { ROLES } from '../constants/roles.js';

// Fail closed on missing signing key, rather than starting an insecure API.
accessSecret();
const router = Router();

const configuredOrigins = process.env.AUTH_ALLOWED_ORIGINS;
if (process.env.NODE_ENV === 'production' && !configuredOrigins) {
  throw new Error('AUTH_ALLOWED_ORIGINS is required in production.');
}
const allowedOrigins = new Set(
  (configuredOrigins || 'http://localhost:5173')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
);

const protectedPost = authHandler((req, res, next) => {
  const origin = req.get('Origin');
  if ((origin && !allowedOrigins.has(origin)) || req.get('Sec-Fetch-Site') === 'cross-site') {
    throw new AuthError(403, 'Request origin not allowed.', 'ORIGIN_FORBIDDEN');
  }
  // JSON POSTs are not simple cross-origin browser requests.
  // Curl and test clients must also set application/json and send {}.
  if (!req.is('application/json')) {
    throw new AuthError(415, 'Content-Type must be application/json.', 'UNSUPPORTED_MEDIA_TYPE');
  }
  next();
});

function limiter(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many attempts. Try again later.',
      code: 'RATE_LIMITED',
    },
  });
}
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const captchaLimit = limiter(90);
router.post('/register-captcha', protectedPost, captchaLimit, controller.captcha('register'));
router.post('/login-captcha', protectedPost, captchaLimit, controller.captcha('login'));
router.post('/register', protectedPost, limiter(10), controller.register);
router.post('/login', protectedPost, limiter(30), controller.login);
if (['development', 'test'].includes(process.env.NODE_ENV)) {
  const localOnly = authHandler((req, res, next) => {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!loopback || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.get('Origin') || '')) {
      throw new AuthError(403, 'Open FleetMind on this Mac to reset your password.', 'LOCAL_ONLY');
    }
    next();
  });
  router.post('/reset-captcha', protectedPost, localOnly, limiter(60), controller.captcha('reset'));
  router.post('/reset-password', protectedPost, localOnly, limiter(10), controller.resetPassword);
}
router.post('/refresh', protectedPost, limiter(120), authenticate, controller.refresh);
router.post('/logout', protectedPost, controller.logout);
router.get('/me', authenticate, controller.me);
router.get(
  '/organization/settings',
  authenticate,
  tenantMiddleware,
  requireRoles(ROLES.OWNER, ROLES.ADMIN),
  controller.settings,
);

export default router;
