import assert from 'node:assert/strict';
import { testOrigin } from './testOrigin.js';

// Exercise FleetMind's real single-use addition challenge against the local test server.
export async function authCaptcha(purpose) {
  const response = await fetch(testOrigin + '/api/v1/auth/' + purpose + '-captcha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data).sort(), ['id', 'question']);
  const [left, right] = data.question.split(' + ').map(Number);
  return { captchaId: data.id, answer: String(left + right) };
}
