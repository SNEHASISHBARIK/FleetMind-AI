import { authCaptcha } from '../support/authCaptcha.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { testOrigin } from '../support/testOrigin.js';
import { resetWithCaptcha, resetLocalPassword } from '../../src/services/localPasswordService.js';

import { createCaptcha } from '../../src/services/captcha.js';

const enabled = process.env.FLEETMIND_PASSWORD_TEST === '1' && process.env.NODE_ENV === 'test';

test(
  'local password recovery preserves membership and data, rejects prior credentials and revokes sessions',
  { skip: !enabled },
  async (t) => {
    const { default: db } = await import('../../src/config/database.js');
    t.after(() => db.$disconnect());
    const id = randomBytes(5).toString('hex');
    const email = 'reset-' + id + '@example.test';
    const password = randomBytes(24).toString('base64url');
    const next = randomBytes(24).toString('base64url');
    const post = (path, body, token) =>
      fetch(testOrigin + '/api/v1/' + path, {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:5173',
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
      });
    const me = (token) =>
      fetch(testOrigin + '/api/v1/auth/me', { headers: { Authorization: 'Bearer ' + token } });
    const registration = await post('auth/register', {
      ...(await authCaptcha('register')),
      email,
      password,
      name: 'Reset Test',
      organizationName: 'Reset Test ' + id,
    });
    assert.equal(registration.status, 201);
    const { data: owner } = await registration.json();
    const signedIn = await post('auth/login', {
      ...(await authCaptcha('login')),
      email: email.toUpperCase(),
      password,
    });
    assert.equal(signedIn.status, 200);
    const { data: second } = await signedIn.json();
    const vehicle = await post(
      'vehicles',
      {
        registrationNumber: 'FM-' + id.toUpperCase(),
        name: 'Reset Test Truck',
        vehicleType: 'TRUCK',
        capacityKg: '2000',
        odometerKm: '0',
      },
      owner.accessToken,
    );
    assert.equal(vehicle.status, 201);
    const { data: record } = await vehicle.json();
    await assert.rejects(resetLocalPassword(db, email, password, password), /different password/);
    assert.equal((await me(owner.accessToken)).status, 200);
    const body = { email: email.toUpperCase(), password: next, confirm: next };
    const response = await post('auth/reset-captcha', {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const { data } = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ['id', 'question']);
    assert.match(data.question, /^[2-9] [+] [2-9]$/);
    const invalid = await post('auth/reset-password', { ...body, captchaId: data.id, answer: '0' });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, 'INVALID_CAPTCHA');
    assert.equal((await post('auth/reset-password', { ...body, code: '6999' })).status, 400);
    assert.equal((await me(owner.accessToken)).status, 200);

    // Exercise the real DB transaction with a simulated native approval, never an HTTP bypass.
    const { id: captchaId, question } = createCaptcha('reset');
    const [a, b] = question.split(' + ').map(Number);
    const request = { ...body, captchaId, answer: String(a + b) };
    const approve = t.mock.fn(async (target) => target === email);
    const signal = new AbortController().signal;
    await resetWithCaptcha(db, request, signal, approve);
    await assert.rejects(resetWithCaptcha(db, request, signal, approve), {
      code: 'INVALID_CAPTCHA',
    });
    assert.equal(approve.mock.callCount(), 1);
    for (const token of [owner.accessToken, second.accessToken])
      assert.equal((await me(token)).status, 401);
    assert.equal(
      (await post('auth/login', { ...(await authCaptcha('login')), email, password })).status,
      401,
    );
    const login = await post('auth/login', {
      ...(await authCaptcha('login')),
      email,
      password: next,
    });
    assert.equal(login.status, 200);
    const { data: fresh } = await login.json();
    assert.equal(fresh.memberId, owner.memberId);
    assert.equal(fresh.organization.id, owner.organization.id);
    assert.equal(fresh.role, 'OWNER');
    const saved = await fetch(testOrigin + '/api/v1/vehicles/' + record.id, {
      headers: { Authorization: 'Bearer ' + fresh.accessToken },
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).data.id, record.id);
    await resetLocalPassword(db, email, password, password);
    assert.equal((await me(fresh.accessToken)).status, 401);
    assert.equal(
      (await post('auth/login', { ...(await authCaptcha('login')), email, password })).status,
      200,
    );
  },
);
