export function vehicleCapacity(vehicle) {
  const parts = [];
  if (Number(vehicle?.capacityKg) > 0)
    parts.push(Number(vehicle.capacityKg).toLocaleString('en-IN') + ' kg cargo');
  if (vehicle?.passengerSeats > 0) parts.push(vehicle.passengerSeats + ' passenger seats');
  return parts.join(' · ') || 'Capacity not recorded';
}
