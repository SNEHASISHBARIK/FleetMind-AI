export function shipmentForm(row = {}) {
  const passenger = row.passengerCount != null;
  return {
    id: row.id,
    type: passenger ? 'passenger' : 'cargo',
    leadPassenger: passenger ? row.customerName : '',
    passengerCount: String(row.passengerCount ?? 1),
    cargoDescription: row.cargoDescription ?? '',
    customerName: passenger ? '' : row.customerName ?? '',
    weightKg: row.weightKg ?? '',
    origin: row.origin ?? '',
    destination: row.destination ?? '',
    scheduledDeliveryAt: row.scheduledDeliveryAt?.slice(0, 10) ?? '',
  };
}

// Keep both drafts while the user switches tabs, but only send the selected fields.
export function shipmentPayload(form) {
  const { origin, destination, scheduledDeliveryAt } = form;
  return {
    origin,
    destination,
    scheduledDeliveryAt,
    ...(form.type === 'passenger'
      ? { customerName: form.leadPassenger, passengerCount: Number(form.passengerCount) }
      : {
          customerName: form.customerName,
          cargoDescription: form.cargoDescription,
          weightKg: form.weightKg,
        }),
  };
}
