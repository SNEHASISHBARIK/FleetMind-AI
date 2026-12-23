import { Server } from 'socket.io';
import { currentIdentity } from '../services/authService.js';
import { tracking, configureTrackingNotifier } from '../services/trackingService.js';
import { consumeTrackingTicket, closeTrackingRedis } from '../services/trackingTicketService.js';
import { TRACK_ROLES, SOCKET_PATH } from '../validators/trackingValidator.js';
function origins() {
  const raw =
    process.env.TRACKING_ALLOWED_ORIGINS ||
    process.env.CLIENT_URL ||
    process.env.FRONTEND_URL ||
    'http://localhost:5173';
  return new Set(
    raw
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  );
}
const room = (org) => 'fleetmind:tracking:' + org;
async function identity(claims) {
  if (!claims || claims.exp <= Date.now() / 1000) return null;
  try {
    const user = await currentIdentity(claims);
    return TRACK_ROLES.includes(user.role) ? user : null;
  } catch {
    return null;
  }
}
export function attachTrackingSocket(server) {
  const allowed = origins();
  const io = new Server(server, {
    path: SOCKET_PATH,
    serveClient: false,
    cors: { origin: [...allowed], methods: ['GET', 'POST'] },
    allowRequest: (req, callback) =>
      callback(null, !req.headers.origin || allowed.has(req.headers.origin)),
    maxHttpBufferSize: 8192,
  });
  io.use(async (socket, next) => {
    try {
      const claims = await consumeTrackingTicket(socket.handshake.auth?.ticket);
      const user = await identity(claims);
      if (!user) return next(new Error('Tracking authentication required.'));
      socket.data.claims = claims;
      socket.data.org = user.organization.id;
      next();
    } catch {
      next(new Error('Tracking authentication unavailable.'));
    }
  });
  io.on('connection', (socket) => {
    socket.join(room(socket.data.org));
    const expiry = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.claims.exp * 1000 - Date.now()),
    );
    expiry.unref?.();
    socket.on('disconnect', () => clearTimeout(expiry));
  });
  // Only send an invalidation signal. Actual location data is fetched through
  // the authenticated, tenant-scoped HTTP API. Revalidate each recipient.
  configureTrackingNotifier(async (org) => {
    for (const socket of await io.in(room(org)).fetchSockets()) {
      const user = await identity(socket.data.claims);
      if (!user || user.organization.id !== org) socket.disconnect(true);
      else socket.emit('tracking:changed');
    }
  });
  tracking.run();
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    tracking.stop();
    configureTrackingNotifier(() => {});
    io.disconnectSockets(true);
    closeTrackingRedis();
  };
  server.once('close', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return io;
}
