import { approveOnMac } from './macApproval.js';
import { consumeCaptcha } from './captcha.js';
import { AuthError } from '../utils/authError.js';
import { emailField, validateNewPassword } from '../validators/authValidator.js';
import { hashPassword, verifyPassword } from '../utils/passwordUtils.js';

export class ResetError extends Error {
  constructor(message, retryable = false) {
    super(message);
    this.retryable = retryable;
  }
}

export function checkLocalDatabase({ NODE_ENV, DATABASE_URL }) {
  let url;
  try {
    url = new URL(DATABASE_URL);
  } catch {
    throw new ResetError('Check DATABASE_URL in backend/.env.');
  }
  const development = NODE_ENV === 'development' && url.pathname === '/fleetmind';
  const test = NODE_ENV === 'test' && url.pathname === '/postgres';
  if (
    !(development || test) ||
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    [...url.searchParams.keys()].some((key) => key !== 'schema') ||
    (url.searchParams.has('schema') && url.searchParams.get('schema') !== 'public')
  ) {
    throw new ResetError('Only a local FleetMind development database is supported.');
  }
}

function validateReset(emailInput, password, confirmation) {
  checkLocalDatabase(process.env);
  const email = emailField(emailInput);
  if (password !== confirmation) throw new ResetError('Passwords do not match.', true);
  validateNewPassword(password);
  if (password !== password.trim() || /[\r\n]/.test(password)) {
    throw new ResetError('Use a single line without leading or trailing spaces.', true);
  }
  return email;
}

function findAccount(db, email) {
  return db.user.findUnique({
    where: { email },
    select: { id: true, email: true, isActive: true, passwordHash: true },
  });
}

// Trusted terminal only. Never use this entry point in an HTTP controller.
export async function resetLocalPassword(db, emailInput, password, confirmation) {
  const email = validateReset(emailInput, password, confirmation);
  const account = await findAccount(db, email);
  if (!account?.isActive) throw new ResetError('No active local account found for this email.');
  await changePassword(db, email, account, password);
}

// The local Mac operator has the same authority as the private terminal tool.
// A CAPTCHA only limits automated requests. It never authorizes a password change.
export async function resetWithCaptcha(db, body, signal, approve = approveOnMac) {
  try {
    const { captchaId, answer, password, confirm } = body;
    const email = validateReset(body.email, password, confirm);
    if (/[\p{C}\p{Z}]/u.test(email)) {
      throw new AuthError(400, 'Enter a valid email address.', 'VALIDATION_ERROR');
    }
    consumeCaptcha('reset', captchaId, answer);
    const account = await findAccount(db, email);
    // Prompt even for unknown emails so unauthenticated callers cannot identify accounts.
    if (signal?.aborted || !(await approve(email, signal)) || signal?.aborted) {
      throw new AuthError(
        403,
        'Mac approval was cancelled or timed out. Your password is unchanged.',
        'APPROVAL_REQUIRED',
      );
    }
    if (!account?.isActive) {
      throw new AuthError(
        400,
        'No active local account found. Check the email address.',
        'ACCOUNT_UNAVAILABLE',
      );
    }
    await changePassword(db, email, account, password);
  } catch (error) {
    if (error instanceof ResetError && error.retryable)
      throw new AuthError(400, error.message, 'VALIDATION_ERROR');
    throw error;
  }
}

async function changePassword(db, email, account, password) {
  if (await verifyPassword(password, account.passwordHash))
    throw new ResetError('Choose a different password.', true);
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const changed = await tx.user.updateMany({
      where: { id: account.id, email, isActive: true, passwordHash: account.passwordHash },
      data: { passwordHash },
    });
    if (changed.count !== 1) throw new ResetError('Account changed during reset. Try again.');
    // Verify exactly what login will read. On failure, roll back both changes.
    const saved = await tx.user.findUniqueOrThrow({
      where: { id: account.id },
      select: { passwordHash: true },
    });
    if (!(await verifyPassword(password, saved.passwordHash)))
      throw new ResetError('Verification failed. Password unchanged.');
    await tx.refreshToken.updateMany({
      where: { userId: account.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
}
