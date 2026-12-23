import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Opt-in against a running local API; retains newly created isolated test organizations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const root = testOrigin + '/api/v1',
  path = '/cost-reports';
async function req(p, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(root + p, {
    method,
    headers,
    signal: AbortSignal.timeout(20000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, json: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
function expect(r, status) {
  assert.equal(r.status, status, 'Unexpected API response: ' + (r.json.code || r.json.message));
  return r.json.data;
}
async function register(s) {
  const r = await req('/auth/register', {
    method: 'POST',
    body: {
      ...(await authCaptcha('register')),
      name: 'Cost API Test',
      email: 'cost-test-' + s + '@example.test',
      organizationName: 'Cost API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}
test(
  'expense ledger, separate fuel totals, scoped edit/delete, stale versions and analytics',
  { skip: process.env.FLEETMIND_COST_TEST !== '1', timeout: 120000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase(),
      a = await register(suffix + 'A');
    accounts.push(a);
    const b = await register(suffix + 'B');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken;
    const post = (p, body, who = token) => req(p, { method: 'POST', body, token: who }),
      patch = (p, body, who = token) => req(p, { method: 'PATCH', body, token: who }),
      del = (p, version, who = token) => req(p, { method: 'DELETE', body: { version }, token: who });
    expect(await req(path + '/records'), 401);
    const v = expect(
      await post('/vehicles', {
        name: 'Cost Test Truck',
        registrationNumber: 'FM-CT-' + suffix,
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
      }),
      201,
    );
    const body = {
      vehicleId: v.id,
      category: 'TOLL',
      description: 'Test toll',
      amount: '500.25',
      incurredAt: new Date(Date.now() - 1000).toISOString(),
    };
    expect(await post(path + '/records', body, other), 404);
    expect(await post(path + '/records', { ...body, organizationId: b.organization.id }), 400);
    const r = expect(await post(path + '/records', body), 201);
    expect(await post(path + '/records', body), 409);
    const fuel = expect(
      await post('/fuel-analytics/records', {
        vehicleId: v.id,
        litres: '20',
        totalCost: '2000',
        odometerKm: null,
        recordedAt: body.incurredAt,
      }),
      201,
    );
    const orgwide = expect(
      await post(path + '/records', { ...body, vehicleId: null, category: 'SALARY', amount: '1000' }),
      201,
    );
    const report = expect(await req(path + '/records?days=7', { token }), 200);
    assert.equal(report.records, 2);
    assert.equal(Number(report.ledger[0].amount), 1500.25);
    assert.equal(Number(report.fuel[0].amount), 2000);
    const filtered = expect(
      await req(path + '/records?category=TOLL&vehicleId=' + v.id, { token }),
      200,
    );
    assert.equal(filtered.records, 1);
    assert.equal(Number(filtered.ledger[0].amount), 500.25);
    assert.equal(expect(await req(path + '/records?vehicleId=UNASSIGNED', { token }), 200).records, 1);
    assert.equal(expect(await req(path + '/records', { token: other }), 200).records, 0);
    expect(await patch(path + '/records/' + r.id, { ...body, version: r.version }, other), 404);
    expect(await del(path + '/records/' + r.id, r.version, other), 404);
    const changed = expect(
      await patch(path + '/records/' + r.id, { ...body, amount: '600', version: r.version }),
      200,
    );
    expect(await del(path + '/records/' + r.id, r.version), 409);
    const summary = expect(await req('/fleet-analytics/summary?days=7', { token }), 200);
    assert.equal(summary.expenses[0].amount, 1600);
    assert.equal(summary.fuel.records, 1);
    expect(await del(path + '/records/' + r.id, changed.version), 200);
    expect(await del(path + '/records/' + orgwide.id, orgwide.version), 200);
    expect(await del('/fuel-analytics/records/' + fuel.id, fuel.version), 200);
    assert.equal(expect(await req(path + '/records', { token }), 200).records, 0);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
