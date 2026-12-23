const port = Number(process.env.FLEETMIND_TEST_PORT || 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid test port');
export const testOrigin = 'http://127.0.0.1:' + port;
