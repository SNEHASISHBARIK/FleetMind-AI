import { authReply, authHandler } from '../utils/authError.js';
import { validateRegister, validateLogin } from '../validators/authValidator.js';
import * as service from '../services/authService.js';
import db from '../config/database.js';
import { createCaptcha, consumeCaptcha } from '../services/captcha.js';
import { resetWithCaptcha } from '../services/localPasswordService.js';

const cookieName = 'fleetmind_refresh';
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/v1/auth',
});

function readRefresh(req) {
  // Works without adding cookie-parser. Reject ambiguous duplicate cookies.
  const matches = (req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(cookieName + '='));
  if (matches.length !== 1) return null;
  try {
    return decodeURIComponent(matches[0].slice(cookieName.length + 1));
  } catch {
    return null;
  }
}

function sessionResponse(res, status, message, result) {
  res.cookie(cookieName, result.refreshToken, cookieOptions());
  return authReply(res, status, message, result.data);
}

export const register = authHandler(async (req, res) => {
  consumeCaptcha('register', req.body?.captchaId, req.body?.answer);
  const result = await service.register(validateRegister(req.body));
  sessionResponse(res, 201, 'Account and organization created.', result);
});

export const login = authHandler(async (req, res) => {
  consumeCaptcha('login', req.body?.captchaId, req.body?.answer);
  const result = await service.login(validateLogin(req.body));
  sessionResponse(res, 200, 'Signed in.', result);
});

export const captcha = (purpose) =>
  authHandler((_req, res) => authReply(res, 200, 'Solve this CAPTCHA.', createCaptcha(purpose)));

export const resetPassword = authHandler(async (req, res) => {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  await resetWithCaptcha(db, req.body ?? {}, abort.signal);
  authReply(res, 200, 'Password updated. Sign in with your new password.');
});

export const refresh = authHandler(async (req, res) => {
  const result = await service.refresh(readRefresh(req), req.sessionId, req.auth.user.id);
  sessionResponse(res, 200, 'Session refreshed.', result);
});

export const logout = authHandler(async (req, res) => {
  await service.logout(readRefresh(req));
  res.clearCookie(cookieName, cookieOptions());
  authReply(res, 200, 'Signed out.');
});

export const me = authHandler((req, res) => authReply(res, 200, 'Current account.', req.auth));

export const settings = authHandler(async (req, res) => {
  const settings = await service.organizationSettings(req.organizationId);
  authReply(res, 200, 'Organization settings.', settings);
});
