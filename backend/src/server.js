import { attachTrackingSocket } from './sockets/trackingSocket.js';
import { createServer } from 'node:http';

import app from './app.js';
import { env } from './config/env.js';
import logger from './config/logger.js';

const server = createServer(app);

server.listen(env.PORT, env.HOST, () => {
  console.log(`
========================================
       FLEETMIND AI BACKEND
========================================
Status      : Running
Environment : ${env.NODE_ENV}
Port        : ${env.PORT}
Server      : http://localhost:${env.PORT}
Health      : http://localhost:${env.PORT}/api/v1/health
========================================
  `);
});

server.on('error', (error) => {
  logger.error(error.message);
  process.exit(1);
});

function shutdown() {
  logger.info('Shutting down server');

  server.close(() => {
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

attachTrackingSocket(server);
