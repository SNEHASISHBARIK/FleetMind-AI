import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AuthError } from '../utils/authError.js';

const helper = fileURLToPath(new URL('../../scripts/approve-local-reset.swift', import.meta.url));
let pending = false;

// Only the email is passed to the OS helper, as data on stdin. Never pass a password.
export async function approveOnMac(email, signal) {
  if (pending) {
    throw new AuthError(
      409,
      'A reset is awaiting Mac approval. Finish it first.',
      'APPROVAL_PENDING',
    );
  }
  const unavailable = new AuthError(
    503,
    'Mac approval is unavailable. Open Reset FleetMind Password.command in the scripts folder.',
    'APPROVAL_UNAVAILABLE',
  );
  if (process.platform !== 'darwin') throw unavailable;
  pending = true;
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        '/usr/bin/swift',
        [helper],
        { timeout: 90000, signal },
        (err, stdout) => {
          if (err && err.code !== 1 && !err.killed && !signal?.aborted) return reject(unavailable);
          resolve(!err && stdout.trim() === 'approved');
        },
      );
      child.stdin.on('error', () => reject(unavailable));
      child.stdin.end(email + '\n');
    });
  } finally {
    pending = false;
  }
}
