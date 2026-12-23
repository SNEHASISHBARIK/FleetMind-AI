import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Local opt-in test. Creates and retains two isolated test organizations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/workflow-review';
async function req(url, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, {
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
      name: 'Workflow API Test',
      email: 'workflow-test-' + s + '@example.test',
      organizationName: 'Workflow API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'live workflow, persisted agent results, approvals, duplicate decisions and tenant isolation',
  { skip: process.env.FLEETMIND_WORKFLOW_TEST !== '1', timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const s = randomBytes(5).toString('hex'),
      a = await register(s + 'a');
    accounts.push(a);
    const b = await register(s + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken;
    const get = (p, key = token) => req(path + p, { token: key });
    const post = (p, body, key = token) => req(path + p, { method: 'POST', body, token: key });
    expect(await req(path + '/runs'), 401);
    const catalog = expect(await get('/templates'), 200);
    assert.equal(catalog.templates.length, 5);
    assert.equal(catalog.service.connected, true, 'Start Python service first.');
    expect(await post('/runs', { template: 'daily', mode: 'GEMINI', allowExternal: false }), 400);
    expect(
      await post('/runs', {
        template: 'daily',
        mode: 'LOCAL',
        allowExternal: false,
        organizationId: b.organization.id,
      }),
      400,
    );
    const run = expect(
      await post('/runs', { template: 'daily', mode: 'LOCAL', allowExternal: false }),
      202,
    );
    let current;
    for (let i = 0; i < 45; i++) {
      current = expect(await get('/runs'), 200).items.find((r) => r.id === run.id);
      if (current?.status !== 'RUNNING') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.equal(current?.status, 'AWAITING_APPROVAL', current?.error || 'Workflow did not finish.');
    assert.equal(current.agentRuns.length, 2);
    assert.ok(current.agentRuns.every((r) => r.status === 'SUCCEEDED' && r.output.source === 'LOCAL'));
    const review = expect(await get('/reviews'), 200).items.find((r) => r.workflowRunId === run.id);
    assert.equal(review.status, 'PENDING');
    assert.equal(expect(await get('/runs', other), 200).items.length, 0);
    assert.equal(expect(await get('/reviews', other), 200).items.length, 0);
    expect(
      await post('/reviews/' + review.id + '/decision', { decision: 'APPROVED', note: '' }, other),
      404,
    );
    const results = await Promise.all([
      post('/reviews/' + review.id + '/decision', { decision: 'APPROVED', note: 'Verified test data' }),
      post('/reviews/' + review.id + '/decision', { decision: 'REJECTED', note: 'Concurrent decision' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const reviewed = expect(await get('/reviews'), 200).items.find((r) => r.id === review.id);
    assert.ok(['APPROVED', 'REJECTED'].includes(reviewed.status));
    const finished = expect(await get('/runs'), 200).items.find((r) => r.id === run.id);
    assert.equal(finished.status, reviewed.status === 'APPROVED' ? 'SUCCEEDED' : 'CANCELLED');
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
