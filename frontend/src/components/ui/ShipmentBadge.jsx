import { LABELS } from '../../services/shipmentApi.js';
import '../../styles/vehicles.css';
import '../../styles/vehicles-live.css';
export default function ShipmentBadge({ status, passenger = false }) {
  return (
    <span className="vehicle-status" data-status={status}>
      {passenger && status === 'DELIVERED' ? 'Completed' : LABELS[status] || status}
    </span>
  );
}
