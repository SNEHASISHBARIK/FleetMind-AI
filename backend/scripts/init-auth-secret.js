import { randomBytes } from 'node:crypto';
import { readFileSync, appendFileSync } from 'node:fs';
import { parse } from 'dotenv';

const raw = readFileSync('.env', 'utf8');
const values = parse(raw);
if (Object.hasOwn(values, 'FLEETMIND_JWT_SECRET')) {
  if (!/^[a-f0-9]{64}$/i.test(values.FLEETMIND_JWT_SECRET)) {
    console.error('Existing FLEETMIND_JWT_SECRET is invalid. No file changed.');
    process.exitCode = 1;
  } else {
    console.log('Existing JWT signing key preserved.');
  }
} else {
  appendFileSync('.env', '\nFLEETMIND_JWT_SECRET=' + randomBytes(32).toString('hex') + '\n', {
    mode: 0o600
  });
  console.log('JWT signing key added to backend/.env. Key not printed.');
}
