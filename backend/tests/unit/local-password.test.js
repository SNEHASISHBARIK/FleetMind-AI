import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkLocalDatabase,
  resetWithCaptcha,
  resetLocalPassword,
  ResetError,
} from '../../src/services/localPasswordService.js';

import { createCaptcha, consumeCaptcha } from '../../src/services/captcha.js';

const local = 'postgresql://localhost:5432/fleetmind?schema=public';

test('password recovery rejects non-local connections and production', () => {
  const check = (DATABASE_URL, NODE_ENV = 'development') =>
    checkLocalDatabase({ DATABASE_URL, NODE_ENV });
  check(local);
  check('postgresql://127.0.0.1:5432/fleetmind');
  for (const url of [
    'invalid',
    'postgresql://example.org/fleetmind',
    'postgresql://localhost/main',
    local + '&host=example.org',
  ]) {
    assert.throws(() => check(url), ResetError);
  }
  assert.throws(() => check(local, 'production'), ResetError);
});

function useTestDatabase(t) {
  const old = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  process.env.NODE_ENV = 'development';
  process.env.DATABASE_URL = local;
}

function challenge() {
  const { id, question } = createCaptcha('reset');
  const [a, b] = question.split(' + ').map(Number);
  return { captchaId: id, answer: String(a + b) };
}

test('CAPTCHA expires after five minutes and each answer consumes its challenge', (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const invalid = { code: 'INVALID_CAPTCHA' };
  const first = challenge();
  consumeCaptcha('reset', first.captchaId, first.answer);
  assert.throws(() => consumeCaptcha('reset', first.captchaId, first.answer), invalid);
  const second = challenge();
  assert.throws(() => consumeCaptcha('reset', second.captchaId, '0'), invalid);
  assert.throws(() => consumeCaptcha('reset', second.captchaId, second.answer), invalid);
  const third = challenge();
  Date.now.mock.mockImplementation(() => now + 300_000);
  assert.throws(() => consumeCaptcha('reset', third.captchaId, third.answer), invalid);
});

test('CAPTCHA alone cannot change a password and cancelled requests never write', async (t) => {
  useTestDatabase(t);
  const user = { id: 'a', email: 'a@example.test', isActive: true, passwordHash: 'test' };
  const db = { user: { findUnique: async () => user } };
  const password = 'temporary-test-password';
  const body = { email: user.email, password, confirm: password };
  const approve = t.mock.fn(async () => false);
  const signal = new AbortController().signal;
  await assert.rejects(resetWithCaptcha(db, body, signal, approve), { code: 'INVALID_CAPTCHA' });
  assert.equal(approve.mock.callCount(), 0);
  const request = { ...body, ...challenge(), approved: true };
  await assert.rejects(resetWithCaptcha(db, request, signal, approve), {
    code: 'APPROVAL_REQUIRED',
  });
  assert.equal(approve.mock.callCount(), 1);
  assert.deepEqual(approve.mock.calls[0].arguments, [user.email, signal]);
  await assert.rejects(resetWithCaptcha(db, request, signal, approve), { code: 'INVALID_CAPTCHA' });
  await assert.rejects(
    resetWithCaptcha(db, { ...body, ...challenge() }, AbortSignal.abort(), approve),
    { code: 'APPROVAL_REQUIRED' },
  );
  assert.equal(approve.mock.callCount(), 1);
  process.env.NODE_ENV = 'production';
  await assert.rejects(
    resetWithCaptcha(db, { ...body, ...challenge() }, signal, approve),
    ResetError,
  );
  assert.equal(approve.mock.callCount(), 1);
});

test('invalid or unconfirmed new passwords fail before accessing account data', async (t) => {
  useTestDatabase(t);
  const reset = (value, confirm = value) =>
    resetLocalPassword({}, 'dev@example.test', value, confirm);
  await assert.rejects(reset('short'), { status: 400 });
  await assert.rejects(reset('a'.repeat(129)), { status: 400 });
  await assert.rejects(reset(' leading spaces'), ResetError);
  await assert.rejects(reset('trailing spaces '), ResetError);
  await assert.rejects(reset('valid-length-input', 'different-input'), ResetError);
});

test('reset verifies the stored credential before revoking sessions', async (t) => {
  useTestDatabase(t);
  const email = 'dev@example.test',
    password = 'temporary-test-value';
  const user = { id: 'user1', isActive: true, passwordHash: 'no-match' };
  let revoked = false;
  let corrupt = true;
  let savedHash;
  const db = {
    user: { findUnique: async () => user },
    $transaction: async (fn) =>
      fn({
        user: {
          updateMany: async ({ data }) => {
            savedHash = data.passwordHash;
            return { count: 1 };
          },
          findUniqueOrThrow: async () => ({ passwordHash: corrupt ? 'unreadable' : savedHash }),
        },
        refreshToken: {
          updateMany: async ({ where }) => {
            assert.deepEqual(where, { userId: user.id, revokedAt: null });
            revoked = true;
          },
        },
      }),
  };
  await assert.rejects(resetLocalPassword(db, email, password, password), /Verification failed/);
  assert.equal(revoked, false);
  corrupt = false;
  await resetLocalPassword(db, email, password, password);
  assert.equal(revoked, true);
});
