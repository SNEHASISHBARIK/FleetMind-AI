import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in local test; two isolated test organizations are retained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1';
async function req(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
function expect(r, status) {
  assert.equal(r.status, status, 'Unexpected response: ' + (r.json.code || r.json.message));
  return r.json.data;
}
async function register(s) {
  const r = await req('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'AI API Test',
      email: 'ai-test-' + s + '@example.test',
      organizationName: 'AI API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'Command Center actual organization aggregates, local copilot, agent history, tenant isolation',
  { skip: process.env.FLEETMIND_AI_TEST !== '1', timeout: 60000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex');
    const a = await register(suffix + 'a');
    accounts.push(a);
    const b = await register(suffix + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken;
    const post = (path, body, key = token) => req(path, { method: 'POST', body, token: key });
    expect(await req('/ai/overview'), 401);
    expect(
      await post('/vehicles', {
        registrationNumber: 'FM-AI-' + suffix,
        name: 'Test Truck',
        vehicleType: 'TRUCK',
        capacityKg: '2000',
        odometerKm: '0',
      }),
      201,
    );
    const own = expect(await req('/ai/overview', { token }), 200);
    assert.equal(own.facts.vehicles, 1);
    assert.equal(own.service.connected, true, 'Start the Python AI service and bridge first.');
    assert.equal(expect(await req('/ai/overview', { token: other }), 200).facts.vehicles, 0);
    expect(await post('/ai/chat', { question: 'Overview', mode: 'GEMINI' }), 400);
    expect(
      await post('/ai/chat', { question: 'Overview', mode: 'LOCAL', organizationId: 'other' }),
      400,
    );
    const chat = expect(await post('/ai/chat', { question: 'fleet overview', mode: 'LOCAL' }), 200);
    assert.equal(chat.source, 'LOCAL');
    assert.match(chat.answer, /1 vehicles/);
    const run = expect(await post('/ai/runs', { agent: 'report' }), 201);
    assert.equal(run.status, 'SUCCEEDED');
    assert.match(run.output.answer, /1 vehicles/);
    const history = expect(await req('/ai/runs', { token }), 200);
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].id, run.id);
    assert.equal(expect(await req('/ai/runs', { token: other }), 200).items.length, 0);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
