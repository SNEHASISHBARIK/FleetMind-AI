import test from 'node:test';
import assert from 'node:assert/strict';
import { routeMapModel, routeColors } from '../src/components/routes/routeMapModel.js';

const start = { name: 'Bhubaneswar', coordinates: [85.8245, 20.2961] };
const end = { name: 'Jharsuguda', coordinates: [84.03, 21.855] };
const via = { name: 'Sambalpur', coordinates: [83.97, 21.47] };
const cities = [start, via, end];
const endpoints = [start, end];

test('empty or unsupported shipments show coverage without inventing a route', () => {
  const model = routeMapModel(cities, [], [], undefined);
  assert.deepEqual(model.lines, []);
  assert.equal(model.markers.length, cities.length);
  assert.deepEqual(model.bounds, [
    [83.97, 20.2961],
    [85.8245, 21.855],
  ]);
  assert.equal(routeMapModel([], [], [], undefined).bounds, null);
});

test('shipment preview is dashed and labels the origin and destination', () => {
  const model = routeMapModel(cities, endpoints, [], undefined);
  assert.equal(model.preview, true);
  assert.equal(model.lines[0].dashed, true);
  assert.deepEqual(
    model.markers.map((m) => m.role),
    ['Origin', 'Destination'],
  );
});

test('changing selection keeps the full extent, route colors and original option order', () => {
  const options = [endpoints, cities].map((stops, index) => ({
    id: String(index),
    source: index ? 'WAYPOINT_ESTIMATE' : 'STRAIGHT_LINE_ESTIMATE',
    stops,
    coordinates: stops.map((s) => s.coordinates),
  }));
  const first = routeMapModel(cities, endpoints, options, '0');
  const second = routeMapModel(cities, endpoints, options, '1');
  assert.deepEqual(first.bounds, second.bounds);
  assert.deepEqual(
    options.map((o) => o.id),
    ['0', '1'],
  );
  assert.equal(first.lines.at(-1).color, routeColors[0]);
  assert.equal(second.lines.at(-1).color, routeColors[1]);
  assert.ok(second.lines.every((line) => line.dashed));
  assert.equal(second.markers[1].role, 'Via');
  assert.equal(second.markers[1].name, via.name);
});

test('driving geometry is solid and the bounds include bends beyond the endpoints', () => {
  const road = {
    id: 'road',
    source: 'MAPBOX_DRIVING',
    stops: endpoints,
    coordinates: [start.coordinates, [83.5, 22], end.coordinates],
  };
  const model = routeMapModel(cities, endpoints, [road], road.id);
  assert.equal(model.lines[0].dashed, false);
  assert.deepEqual(model.bounds, [
    [83.5, 20.2961],
    [85.8245, 22],
  ]);
});
