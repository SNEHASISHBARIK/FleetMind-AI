import { randomBytes, createHash } from 'node:crypto';
import { createClient } from 'redis';
import { AuthError } from '../utils/authError.js';
let client = null,
  pending = null;
function closeClient(c) {
  if (!c) return;
  try {
    if (typeof c.destroy === 'function') c.destroy();
    else if (typeof c.disconnect === 'function') void Promise.resolve(c.disconnect()).catch(() => {});
  } catch {}
}
const redisKey = (ticket) =>
  'fleetmind:tracking:ticket:' + createHash('sha256').update(ticket).digest('hex');
async function connection() {
  if (client?.isReady) return client;
  if (pending) return pending;
  const next = createClient({
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    socket: { connectTimeout: 2500, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  next.on('error', (e) => console.error('FleetMind tracking Redis:', e?.code || e?.name || 'Error'));
  pending = next
    .connect()
    .then(() => {
      client = next;
      return next;
    })
    .catch((e) => {
      closeClient(next);
      throw e;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
export async function createTrackingTicket(claims) {
  const ticket = randomBytes(32).toString('base64url');
  try {
    const redis = await connection();
    await redis.set(redisKey(ticket), JSON.stringify(claims), { EX: 30 });
    return { ticket, expiresIn: 30 };
  } catch {
    throw new AuthError(
      503,
      'Redis tracking access is unavailable. Try again.',
      'TRACKING_REDIS_UNAVAILABLE',
    );
  }
}
export async function consumeTrackingTicket(ticket) {
  if (typeof ticket !== 'string' || !/^[\w-]{43}$/.test(ticket)) return null;
  const redis = await connection();
  const value = await redis.sendCommand(['GETDEL', redisKey(ticket)]);
  if (!value) return null;
  const claims = JSON.parse(value);
  return claims && Number.isInteger(claims.exp) && claims.exp > Date.now() / 1000 ? claims : null;
}
export function closeTrackingRedis() {
  closeClient(client);
  client = null;
}
