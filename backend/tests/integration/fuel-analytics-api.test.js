import { authCaptcha } from '../support/authCaptcha.js';
import { testOrigin } from '../support/testOrigin.js';
// Explicit opt-in: only new isolated test organizations are modified and retained.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const base = testOrigin + '/api/v1',
  path = '/fuel-analytics';
async function req(p, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + p, {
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
      name: 'Fuel API Test',
      email: 'fuel-test-' + s + '@example.test',
      organizationName: 'Fuel API Test ' + s,
      password: randomBytes(32).toString('base64url'),
    },
  });
  return { ...expect(r, 201), cookie: r.cookie };
}

test(
  'live fuel purchases: create, edit, duplicate, stale, tenant and analytics',
  { skip: process.env.FLEETMIND_FUEL_TEST !== '1', timeout: 90000 },
  async (t) => {
    const accounts = [];
    t.after(async () => {
      for (const a of accounts)
        await req('/auth/logout', { method: 'POST', body: {}, cookie: a.cookie }).catch(() => {});
    });
    const suffix = randomBytes(5).toString('hex').toUpperCase(),
      a = await register(suffix + 'a');
    accounts.push(a);
    const b = await register(suffix + 'b');
    accounts.push(b);
    const token = a.accessToken,
      other = b.accessToken,
      post = (p, body, who = token) => req(p, { method: 'POST', body, token: who }),
      patch = (p, body, who = token) => req(p, { method: 'PATCH', body, token: who }),
      del = (p, version, who = token) => req(p, { method: 'DELETE', body: { version }, token: who });
    expect(await req(path + '/records'), 401);
    const v = expect(
      await post('/vehicles', {
        name: 'Fuel Test Truck',
        registrationNumber: 'FM-FT-' + suffix,
        vehicleType: 'TRUCK',
        capacityKg: '5000',
        odometerKm: '100',
      }),
      201,
    );
    const body = {
      vehicleId: v.id,
      litres: '50',
      totalCost: '4750',
      odometerKm: '110',
      recordedAt: new Date(Date.now() - 1000).toISOString(),
    };
    expect(await post(path + '/records', body, other), 404);
    expect(await post(path + '/records', { ...body, organizationId: b.organization.id }), 400);
    const r = expect(await post(path + '/records', body), 201);
    assert.equal(r.currency, 'INR');
    expect(await post(path + '/records', body), 409);
    let list = expect(await req(path + '/records?days=7', { token }), 200);
    assert.equal(list.records, 1);
    assert.equal(Number(list.litres), 50);
    assert.equal(
      list.daily.reduce((n, d) => n + d.litres, 0),
      50,
    );
    assert.equal(expect(await req(path + '/records', { token: other }), 200).records, 0);
    assert.equal(
      expect(
        await req(path + '/options?q=' + encodeURIComponent('FM-FT-' + suffix), { token: other }),
        200,
      ).items.length,
      0,
    );
    expect(await patch(path + '/records/' + r.id, { ...body, version: r.version }, other), 404);
    expect(await del(path + '/records/' + r.id, r.version, other), 404);
    const changed = expect(
      await patch(path + '/records/' + r.id, {
        ...body,
        litres: '55',
        totalCost: '5225',
        version: r.version,
      }),
      200,
    );
    expect(await del(path + '/records/' + r.id, r.version), 409);
    const summary = expect(await req('/fleet-analytics/summary?days=7', { token }), 200);
    assert.equal(summary.fuel.records, 1);
    assert.equal(summary.fuel.litres, 55);
    assert.equal(summary.expenses.length, 0);
    const fleet = expect(await req('/fleet-analytics/vehicles', { token }), 200);
    assert.equal(fleet.items[0].odometerKm, 100);
    assert.equal(fleet.items[0].fuelLitres, 55);
    expect(await del(path + '/records/' + r.id, changed.version), 200);
    assert.equal(expect(await req(path + '/records', { token }), 200).records, 0);
    console.log('Retained isolated test organizations:', a.organization.slug, b.organization.slug);
  },
);
