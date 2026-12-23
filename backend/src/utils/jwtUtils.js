import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { randomUUID, randomBytes, createHash } from 'node:crypto';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const issuer = 'fleetmind-api';
const audience = 'fleetmind-web';
export const isUuid = (value) =>
  typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

export function accessSecret() {
  const value = process.env.FLEETMIND_JWT_SECRET;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('Set FLEETMIND_JWT_SECRET to 32 random bytes encoded as 64 hex characters.');
  }
  return Buffer.from(value, 'hex');
}

export function signAccessToken(userId, organizationId, sessionId) {
  return jwt.sign({ org: organizationId, sid: sessionId, type: 'access' }, accessSecret(), {
    algorithm: 'HS256',
    issuer,
    audience,
    subject: userId,
    expiresIn: ACCESS_TTL_SECONDS,
    jwtid: randomUUID(),
  });
}

export function verifyAccessToken(token) {
  const claims = jwt.verify(token, accessSecret(), {
    algorithms: ['HS256'],
    issuer,
    audience,
  });
  if (
    !claims ||
    typeof claims !== 'object' ||
    claims.type !== 'access' ||
    !isUuid(claims.sub) ||
    !isUuid(claims.org) ||
    !isUuid(claims.sid) ||
    !Number.isInteger(claims.exp)
  ) {
    throw new Error('Invalid access token claims.');
  }
  return claims;
}

export function newRefreshToken(organizationId) {
  return organizationId + '.' + randomBytes(32).toString('base64url');
}

export function refreshOrganization(raw) {
  if (typeof raw !== 'string') return null;
  const [org, random, ...rest] = raw.split('.');
  return !rest.length && isUuid(org) && /^[A-Za-z0-9_-]{43}$/.test(random || '') ? org : null;
}

export function tokenDigest(raw) {
  return createHash('sha256').update(raw).digest('hex');
}
