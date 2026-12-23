import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';
import { AuthError } from '../src/utils/authError.js';
import { emailField } from '../src/validators/authValidator.js';
import {
  checkLocalDatabase,
  resetLocalPassword,
  ResetError,
} from '../src/services/localPasswordService.js';

async function main() {
  checkLocalDatabase(process.env);
  if (!stdin.isTTY || !stdout.isTTY || process.argv.length !== 2)
    throw new ResetError(
      'Run npm --prefix backend run reset-password in a terminal without arguments.',
    );

  const { default: db } = await import('../src/config/database.js');
  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!hidden) stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: stdin, output, terminal: true, historySize: 0 });
  const abort = new AbortController();
  terminal.on('SIGINT', () => abort.abort());
  terminal.on('close', () => abort.abort());
  async function ask(prompt, privateInput = false) {
    hidden = privateInput;
    stdout.write(prompt);
    try {
      return await terminal.question('', { signal: abort.signal });
    } finally {
      if (privateInput) stdout.write('\n');
    }
  }
  try {
    const email = emailField(
      process.env.FLEETMIND_RESET_EMAIL || (await ask('Local account email: ')),
    );
    const account = await db.user.findUnique({
      where: { email },
      select: {
        isActive: true,
        organizationMembers: {
          where: { isActive: true },
          select: { organization: { select: { slug: true } } },
        },
      },
    });
    if (!account?.isActive) throw new ResetError('No active local account found for this email.');
    const memberships = account.organizationMembers;
    if (!memberships.length)
      throw new ResetError('This account needs an active membership before it can sign in.');

    console.log('This resets the password for ' + email + ' and signs out its existing sessions.');
    console.log('Use 12–128 characters. Password input is hidden. Press Ctrl+C to cancel.');
    for (;;) {
      const password = await ask('New password: ', true);
      const confirm = await ask('Confirm new password: ', true);
      try {
        await resetLocalPassword(db, email, password, confirm);
        break;
      } catch (error) {
        if (!(error instanceof AuthError || error instanceof ResetError)) throw error;
        if (abort.signal.aborted || (!error.retryable && !(error instanceof AuthError)))
          throw error;
        console.log(error.message);
      }
    }
    console.log('Password updated and verified. Sign in at http://localhost:5173/login');
    if (memberships.length > 1)
      console.log(
        'Your organization slugs:',
        memberships.map((m) => m.organization.slug).join(', '),
      );
  } finally {
    terminal.close();
    await db.$disconnect();
  }
}

main().catch((error) => {
  if (error.name === 'AbortError') console.error('Reset cancelled.');
  else if (error instanceof AuthError || error instanceof ResetError) console.error(error.message);
  else
    console.error('Reset failed. Check that local PostgreSQL is running and Prisma is configured.');
  process.exitCode = 1;
});
