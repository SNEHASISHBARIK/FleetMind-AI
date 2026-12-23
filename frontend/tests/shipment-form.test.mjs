import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { shipmentForm, shipmentPayload } from '../src/components/shipments/shipmentForm.js';

test('switching shipment type sends only the selected fields and reopens trips for editing', () => {
  const route = { origin: 'Puri', destination: 'Cuttack', scheduledDeliveryAt: '2030-02-03' };
  const cargo = { ...route, customerName: 'Customer', cargoDescription: 'Boxes', weightKg: '20' };
  const form = { ...shipmentForm(cargo), passengerCount: '3', leadPassenger: 'Lead Rider' };
  assert.equal(form.type, 'cargo');
  assert.deepEqual(shipmentPayload(form), cargo);
  const trip = { ...route, passengerCount: 3, customerName: 'Lead Rider' };
  assert.deepEqual(shipmentPayload({ ...form, type: 'passenger' }), trip);
  const edit = shipmentForm({ ...trip, id: 'trip', scheduledDeliveryAt: '2030-02-03T00:00:00.000Z' });
  assert.equal(edit.type, 'passenger');
  assert.equal(edit.leadPassenger, trip.customerName);
  assert.deepEqual(shipmentPayload(edit), trip);
});

test('New Shipment renders separate required passenger and cargo fields', async (t) => {
  const server = await createServer({
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  });
  t.after(() => server.close());
  const { default: Fields } = await server.ssrLoadModule('/src/components/shipments/ShipmentFields.jsx');
  const render = (form) => renderToStaticMarkup(createElement(Fields, { form }));
  const cargo = render(shipmentForm());
  assert.match(cargo, /Passenger Trip/);
  assert.match(cargo, /Cargo description/);
  assert.match(cargo, /name="weightKg"/);
  assert.doesNotMatch(cargo, /name="passengerCount"/);
  const trip = render({ ...shipmentForm(), type: 'passenger' });
  for (const label of [
    'Lead passenger name',
    'Number of passengers',
    'Pickup location',
    'Drop-off location',
    'Trip date',
  ])
    assert.ok(trip.includes(label));
  assert.doesNotMatch(trip, /weightKg|cargoDescription/);
  assert.doesNotMatch(
    render(shipmentForm({ id: 'trip', passengerCount: 2, customerName: 'Lead' })),
    /role="group"/,
  );
});
