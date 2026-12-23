import { vehicleCapacity } from '../utils/vehicleCapacity.js';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import GlassCard from '../components/ui/GlassCard';
import { useFleetMindAuth } from '../hooks/useFleetMindAuth.js';
import { getDriver, isDriverId, READ_ROLES, DRIVER_LABELS } from '../services/driverApi.js';
import '../styles/vehicles.css';
import '../styles/vehicles-live.css';
import '../styles/drivers.css';
import '../styles/drivers-live.css';

function Detail({ id, role }) {
  const [driver, setDriver] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const allowed = READ_ROLES.includes(role),
    valid = isDriverId(id);
  useEffect(() => {
    if (!allowed || !valid) return;
    let active = true;

    getDriver(id)
      .then((result) => {
        if (active) setDriver(result);
      })
      .catch((e) => {
        if (active) setError(e?.message || 'Unable to load driver.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [allowed, valid, id, revision]);
  return (
    <div className="vehicle-page driver-page">
      <div className="vehicle-toolbar">
        <Link to="/drivers" className="vehicle-actions">
          <ArrowLeft size={18} /> Back to drivers
        </Link>
        {allowed && valid && (
          <button
            className="icon-button"
            aria-label="Refresh driver"
            disabled={loading}
            onClick={() => {
              setDriver(null);
              setLoading(true);
              setError('');
              setRevision((x) => x + 1);
            }}
          >
            <RefreshCw size={18} />
          </button>
        )}
      </div>
      {!allowed ? (
        <GlassCard>
          <p>Your role does not have driver-management access.</p>
        </GlassCard>
      ) : !valid ? (
        <GlassCard>
          <h2>Driver not registered</h2>
          <p>Open a registered driver from the Drivers page.</p>
        </GlassCard>
      ) : loading ? (
        <GlassCard>
          <p role="status">Loading driver…</p>
        </GlassCard>
      ) : error ? (
        <GlassCard>
          <p role="alert" className="vehicle-live-error">
            {error}
          </p>
        </GlassCard>
      ) : (
        driver && (
          <>
            <GlassCard>
              <div className="driver-identity">
                <span className="driver-avatar">{driver.name[0]}</span>
                <h1>{driver.name}</h1>
              </div>
              <span className="vehicle-status" data-status={driver.status}>
                {DRIVER_LABELS[driver.status]}
              </span>
            </GlassCard>
            <div className="vehicle-stats">
              {[
                ['Phone', driver.phone || 'Not recorded'],
                ['License', driver.licenseNumber],
                ['License expiry', driver.licenseExpiresAt?.slice(0, 10) || 'Not set'],
                [
                  'Assigned vehicle',
                  driver.currentAssignment?.vehicle.registrationNumber || 'Unassigned',
                ],
              ].map(([label, value]) => (
                <GlassCard key={label}>
                  <small>{label}</small>
                  <h2>{value}</h2>
                </GlassCard>
              ))}
            </div>
            {driver.currentAssignment && (
              <Link to={`/vehicles/${driver.currentAssignment.vehicle.id}`}>
                View assigned vehicle → {vehicleCapacity(driver.currentAssignment.vehicle)}
              </Link>
            )}
            <GlassCard>
              <h2>Recent assignment history</h2>
              <p>Latest 10 assignments</p>
              {!driver.assignmentHistory.length ? (
                <p className="vehicle-empty">No assignments yet.</p>
              ) : (
                <div className="vehicle-table-wrap">
                  <table className="vehicle-table">
                    <thead>
                      <tr>
                        {['Vehicle', 'Started', 'Ended', 'Status'].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {driver.assignmentHistory.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <Link to={`/vehicles/${a.vehicle.id}`}>{a.vehicle.registrationNumber}</Link>
                          </td>
                          <td>{new Date(a.startedAt).toLocaleString('en-IN')}</td>
                          <td>{a.endedAt ? new Date(a.endedAt).toLocaleString('en-IN') : '—'}</td>
                          <td>{a.endedAt ? 'Ended' : 'Active'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </>
        )
      )}
    </div>
  );
}
export default function DriverDetails() {
  const { id } = useParams();
  const state = useFleetMindAuth();
  if (state.status !== 'authenticated') return null;
  return <Detail key={state.session.memberId + ':' + id} id={id} role={state.session.role} />;
}
