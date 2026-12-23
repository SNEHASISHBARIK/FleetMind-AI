import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Truck, ArrowLeft, RefreshCw } from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import {
  getVehicle,
  isVehicleId,
  VEHICLE_LABELS,
  VEHICLE_READ_ROLES,
  formatQuantity,
} from '../services/vehicleApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';

function Detail({ id, role }) {
  const [vehicle, setVehicle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!VEHICLE_READ_ROLES.includes(role) || !isVehicleId(id)) return;
    let active = true;

    getVehicle(id)
      .then((result) => {
        if (active) setVehicle(result);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load vehicle.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, role, revision]);

  const noAccess = !VEHICLE_READ_ROLES.includes(role);
  const invalidId = !isVehicleId(id);
  return (
    <div className="vehicle-page">
      <div className="vehicle-toolbar">
        <Link to="/vehicles" className="vehicle-actions">
          <ArrowLeft size={18} /> Back to vehicles
        </Link>
        {!noAccess && !invalidId && (
          <button
            className="icon-button"
            aria-label="Refresh vehicle"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setError('');
              setVehicle(null);
              setRevision((x) => x + 1);
            }}
          >
            <RefreshCw size={18} />
          </button>
        )}
      </div>
      {noAccess ? (
        <GlassCard>
          <p>Your current role does not have fleet-management access.</p>
        </GlassCard>
      ) : invalidId ? (
        <GlassCard>
          <h2>Vehicle not registered</h2>
          <p>Open a registered vehicle from the Vehicles page.</p>
        </GlassCard>
      ) : loading ? (
        <GlassCard>
          <p role="status">Loading vehicle…</p>
        </GlassCard>
      ) : error ? (
        <GlassCard>
          <p role="alert" className="vehicle-live-error">
            {error}
          </p>
        </GlassCard>
      ) : (
        vehicle && (
          <>
            <h1>{vehicle.registrationNumber}</h1>
            <GlassCard>
              <div className="vehicle-illustration">
                <Truck size={100} />
              </div>
              <h2>{vehicle.name}</h2>
              <p>{VEHICLE_LABELS[vehicle.vehicleType] || vehicle.vehicleType}</p>
              <span className="vehicle-status" data-status={vehicle.status}>
                {VEHICLE_LABELS[vehicle.status]}
              </span>
            </GlassCard>
            <div className="vehicle-stats">
              {[
                ['Assigned driver', vehicle.assignedDriver?.name || 'Unassigned'],
                ['Capacity', formatQuantity(vehicle.capacityKg, 'kg')],
                ['Passenger seats', vehicle.passengerSeats ?? 'Not recorded'],
                ['Odometer', formatQuantity(vehicle.odometerKm, 'km')],
                ['Status', VEHICLE_LABELS[vehicle.status]],
              ].map(([label, value]) => (
                <GlassCard key={label}>
                  <small>{label}</small>
                  <h2>{value}</h2>
                </GlassCard>
              ))}
            </div>
            <p className="vehicle-live-note">
              PostgreSQL vehicle record. Live GPS, fuel level and maintenance history are not connected
              on this screen yet.
            </p>
          </>
        )
      )}
    </div>
  );
}
export default function VehicleDetails() {
  const { id } = useParams();
  const state = useFleetMindAuth();
  if (state.status !== 'authenticated') return null;
  return <Detail key={state.session.memberId + ':' + id} id={id} role={state.session.role} />;
}
