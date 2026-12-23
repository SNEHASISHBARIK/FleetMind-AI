import { Package, Users } from 'lucide-react';

const types = [
  ['cargo', 'Cargo', Package],
  ['passenger', 'Passenger Trip', Users],
];

export default function ShipmentFields({ form, busy, change }) {
  const passenger = form.type === 'passenger';
  const input = (field) => ({
    name: field,
    required: true,
    disabled: busy,
    value: form[field],
    onChange: (event) => change(field, event.target.value),
  });

  return (
    <>
      {!form.id && (
        <div className="shipment-type" role="group" aria-label="Shipment type">
          {types.map(([type, label, Icon]) => (
            <button
              key={type}
              type="button"
              aria-pressed={form.type === type}
              disabled={busy}
              onClick={() => change('type', type)}
            >
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      )}
      {passenger ? (
        <>
          <label>
            Lead passenger name
            <input {...input('leadPassenger')} minLength={2} maxLength={150} />
          </label>
          <label>
            Number of passengers
            <input {...input('passengerCount')} type="number" min="1" max="32767" step="1" />
          </label>
        </>
      ) : (
        <>
          <label>
            Cargo description
            <input {...input('cargoDescription')} minLength={2} maxLength={200} />
          </label>
          <label>
            Customer name
            <input {...input('customerName')} minLength={2} maxLength={150} />
          </label>
        </>
      )}
      <label>
        Pickup location
        <input {...input('origin')} minLength={2} maxLength={250} />
      </label>
      <label>
        {passenger ? 'Drop-off location' : 'Destination'}
        <input {...input('destination')} minLength={2} maxLength={250} />
      </label>
      {!passenger && (
        <label>
          Weight (kg)
          <input {...input('weightKg')} type="number" min="0.01" max="9999999999.99" step="0.01" />
        </label>
      )}
      <label>
        {passenger ? 'Trip date' : 'Expected delivery date'}
        <input {...input('scheduledDeliveryAt')} type="date" />
      </label>
    </>
  );
}
