import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../../src/utils/passwordUtils.js';
import { validateRegister, validateLogin } from '../../src/validators/authValidator.js';
import { assertRole } from '../../src/middleware/roleMiddleware.js';

test('password hashes use different salts, verify correctly and reject incorrect input', async () => {
  const password = 'test-password-not-for-production';
  const a = await hashPassword(password);
  const b = await hashPassword(password);
  assert.notEqual(a, b);
  assert.ok(a.startsWith('scrypt-v1$'));
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword('incorrect', a), false);
  assert.equal(await verifyPassword(password, 'malformed'), false);
});

test('registration normalizes email and ignores client-supplied privileges', () => {
  const value = validateRegister({
    name: ' Test User ',
    email: ' TEST@EXAMPLE.COM ',
    password: 'safe-test-password',
    organizationName: 'Test Fleet',
    role: 'ADMIN',
    organizationId: 'injected',
  });
  assert.equal(value.email, 'test@example.com');
  assert.equal(value.name, 'Test User');
  assert.equal(value.role, undefined);
  assert.equal(value.organizationId, undefined);
  assert.throws(() => validateRegister({ ...value, password: 'short' }), { status: 400 });
  assert.throws(() => validateLogin({ email: 'invalid-email', password: 'abc' }), { status: 400 });
});

test('role checks reject unauthenticated and insufficient access', () => {
  assert.throws(() => assertRole(null, ['OWNER']), { status: 401 });
  assert.throws(() => assertRole({ role: 'VIEWER' }, ['OWNER', 'ADMIN']), { status: 403 });
  assert.doesNotThrow(() => assertRole({ role: 'OWNER' }, ['OWNER', 'ADMIN']));
});
