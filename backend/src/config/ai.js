import 'dotenv/config';
const port = Number(process.env.FLEETMIND_AI_PORT || 8002);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local AI port');
export const aiOrigin = 'http://' + (process.env.FLEETMIND_AI_HOST || '127.0.0.1') + ':' + port;
