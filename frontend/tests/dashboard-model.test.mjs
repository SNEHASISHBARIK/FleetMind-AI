import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeCount,
  dashboardMetrics,
  defaultTracking,
  safeRoute,
  validLocation,
  money,
  recentAnalysis,
  agentName,
} from '../src/services/dashboardModel.mjs';

test('current open shipments include assigned and delayed but not delivered or cancelled', () => {
  assert.equal(
    activeCount({ PENDING: 1, ASSIGNED: 2, IN_TRANSIT: 3, DELAYED: 4, DELIVERED: 100, CANCELLED: 10 }),
    10,
  );
  assert.equal(activeCount({ PENDING: 0, ASSIGNED: 0, IN_TRANSIT: 0, DELAYED: 0 }), 0);
  assert.equal(activeCount({ PENDING: 0 }), null);
});
test('missing data is not manufactured as zero; real zeros retained', () => {
  assert.deepEqual(dashboardMetrics(null), {
    vehicles: null,
    available: null,
    drivers: null,
    onDuty: null,
    active: null,
    inTransit: null,
    delivered: null,
    onTimeRate: null,
    fuel: null,
    expense: null,
  });
  const m = dashboardMetrics({
    current: {
      totalVehicles: 0,
      totalDrivers: 0,
      vehicles: { AVAILABLE: 0 },
      drivers: { ON_DUTY: 0 },
      shipments: { PENDING: 0, ASSIGNED: 0, IN_TRANSIT: 0, DELAYED: 0 },
    },
    delivery: { delivered: 0, onTimeRate: null },
    fuel: { litres: null },
    expenses: [{ currency: 'USD', amount: 40 }],
  });
  assert.equal(m.vehicles, 0);
  assert.equal(m.active, 0);
  assert.equal(m.delivered, 0);
  assert.equal(m.expense, null);
  assert.equal(m.fuel, null);
});
test('currency amounts remain separate', () => {
  assert.equal(
    dashboardMetrics({
      expenses: [
        { currency: 'USD', amount: 99 },
        { currency: 'INR', amount: 6050 },
      ],
    }).expense,
    6050,
  );
  assert.equal(money(null, 'INR'), '—');
});
test('tracking selects active simulation first, preserves the selected historical record if present', () => {
  const items = [
    { id: 'history', status: 'DELIVERED' },
    { id: 'active', status: 'IN_TRANSIT' },
    { id: 'run', status: 'IN_TRANSIT', running: true },
  ];
  assert.equal(defaultTracking(items, ''), 'run');
  assert.equal(defaultTracking(items, 'history'), 'history');
  assert.equal(defaultTracking([], ''), '');
});
test('route preview preserves saved geometry and refuses malformed points', () => {
  const straight = { start: [85.8, 20.2], end: [84.03, 21.85] },
    coordinates = [straight.start, [85.1, 20.8], straight.end];
  assert.deepEqual(
    safeRoute({ route: { ...straight, coordinates, source: 'WAYPOINT_ESTIMATE' } }).coordinates,
    coordinates,
  );
  assert.deepEqual(safeRoute({ route: straight }).coordinates, [straight.start, straight.end]);
  assert.equal(safeRoute({ route: { ...straight, coordinates: [[999, 999], straight.end] } }), null);
  assert.equal(validLocation({ latitude: 21, longitude: 84, source: 'SIMULATED' }).latitude, 21);
  assert.equal(validLocation({ latitude: '21', longitude: 84 }), null);
});
test('agent result snippets are bounded and based on recorded outputs', () => {
  assert.equal(agentName({ agentName: 'command:monitor' }), 'Fleet Monitoring');
  assert.equal(recentAnalysis({ output: { answer: 'x'.repeat(900) } }).length, 450);
  assert.equal(recentAnalysis({ output: null }), '');
});

import { createDashboardApi } from '../src/services/dashboardApiCore.mjs';
test('dashboard API is read-only, bounded, and uses fixed existing tenant-scoped endpoints', async () => {
  const calls = [],
    api = createDashboardApi(async (...args) => {
      calls.push(args);
      return {};
    });
  await api.summary(30);
  await api.shipments();
  await api.tracking();
  await api.trackingDetail('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  await api.agentRuns();
  await api.costs(7);
  assert.deepEqual(calls, [
    ['/fleet-analytics/summary?days=30'],
    ['/shipments?page=1&limit=6'],
    ['/tracking/overview'],
    ['/tracking/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'],
    ['/ai/runs?page=1'],
    ['/cost-reports/records?days=7&page=1&category=ALL'],
  ]);
  assert.throws(() => api.summary(31));
  assert.throws(() => api.costs('90'));
  assert.throws(() => api.trackingDetail('../secret'));
});
