import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const keyLength = 64;
const format = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;

// A non-account dummy hash makes failed email and failed password
// attempts perform the same expensive password derivation.
export const DUMMY_HASH = 'scrypt-v1$' + '0'.repeat(32) + '$' + '0'.repeat(128);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, keyLength, params);
  return 'scrypt-v1$' + salt.toString('hex') + '$' + key.toString('hex');
}

export async function verifyPassword(password, storedHash) {
  const match = typeof storedHash === 'string' && storedHash.match(format);
  if (!match) return false;
  const actual = await scrypt(password, Buffer.from(match[1], 'hex'), keyLength, params);
  return timingSafeEqual(actual, Buffer.from(match[2], 'hex'));
}
