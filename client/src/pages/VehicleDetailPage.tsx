import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { StatusBadge } from '../components/StatusBadge';
import type { Vehicle } from '../types/api';

export function VehicleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    apiFetch<{ vehicle: Vehicle }>(`/vehicles/${id}`)
      .then((res) => setVehicle(res.vehicle))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load vehicle.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <p style={{ color: 'var(--ink-secondary)' }}>Loading vehicle history...</p>;
  }

  if (error || !vehicle) {
    return (
      <div>
        <Link to="/vehicles" className="btn btn-ghost btn-sm" style={{ marginBottom: 14 }}>
          <ArrowLeft size={14} /> Back to Vehicles
        </Link>
        <div className="alert-banner alert-error">{error || 'Vehicle not found.'}</div>
      </div>
    );
  }

  const kmSinceLast = Math.max(0, vehicle.currentOdometer - vehicle.lastServiceOdometer);
  const mileagePct = Math.min(100, Math.round((kmSinceLast / vehicle.mileageIntervalKm) * 100));

  const daysSinceLast = Math.max(
    0,
    Math.floor((Date.now() - new Date(vehicle.lastServiceDate).getTime()) / 86_400_000)
  );
  const datePct = Math.min(100, Math.round((daysSinceLast / vehicle.dateIntervalDays) * 100));

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to="/vehicles" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> Back to Vehicles
        </Link>
      </div>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 className="page-title mono">{vehicle.registrationNumber}</h1>
            {vehicle.isArchived && <span className="badge badge-neutral">Archived</span>}
            {vehicle.isOverdue && <StatusBadge status="DUE" isOverdue />}
          </div>
          <p className="page-subtitle">
            {vehicle.make} {vehicle.model} {vehicle.year ? `(${vehicle.year})` : ''} — Current
            odometer <span className="mono">{vehicle.currentOdometer.toLocaleString()} km</span>
          </p>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card card-pad">
          <div className="kpi-label">Date Interval Progress</div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginTop: 8,
              marginBottom: 8,
            }}
          >
            <span className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
              {daysSinceLast} / {vehicle.dateIntervalDays} days
            </span>
            <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Next due: {new Date(vehicle.nextDueDate).toLocaleDateString()}
            </span>
          </div>
          <div style={{ height: 8, borderRadius: 999, background: 'var(--bg-subtle)' }}>
            <div
              style={{
                height: '100%',
                width: `${datePct}%`,
                borderRadius: 999,
                background: datePct >= 100 ? '#b91c1c' : 'var(--accent)',
              }}
            />
          </div>
        </div>

        <div className="card card-pad">
          <div className="kpi-label">Mileage Interval Progress</div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginTop: 8,
              marginBottom: 8,
            }}
          >
            <span className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
              {kmSinceLast.toLocaleString()} / {vehicle.mileageIntervalKm.toLocaleString()} km
            </span>
            <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Next due: {vehicle.nextDueOdometer.toLocaleString()} km
            </span>
          </div>
          <div style={{ height: 8, borderRadius: 999, background: 'var(--bg-subtle)' }}>
            <div
              style={{
                height: '100%',
                width: `${mileagePct}%`,
                borderRadius: 999,
                background: mileagePct >= 100 ? '#b91c1c' : 'var(--accent)',
              }}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Service History</h2>
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            {vehicle.serviceRecords?.length ?? 0} records
          </span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Status</th>
                <th>Due Date</th>
                <th>Scheduled Date</th>
                <th>Completed</th>
                <th>Assigned Technicians</th>
              </tr>
            </thead>
            <tbody>
              {!vehicle.serviceRecords || vehicle.serviceRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
                    No service records recorded for this vehicle.
                  </td>
                </tr>
              ) : (
                vehicle.serviceRecords.map((rec) => (
                  <tr
                    key={rec.id}
                    className="clickable-row"
                    onClick={() => navigate(`/service-records/${rec.id}`)}
                  >
                    <td style={{ maxWidth: 320 }}>{rec.description}</td>
                    <td>
                      <StatusBadge status={rec.status} isOverdue={rec.isOverdue} />
                    </td>
                    <td className="mono">{new Date(rec.dueAt).toLocaleDateString()}</td>
                    <td className="mono">
                      {rec.bookedDate ? new Date(rec.bookedDate).toLocaleDateString() : '—'}
                    </td>
                    <td className="mono">
                      {rec.completedAt
                        ? `${new Date(rec.completedAt).toLocaleDateString()} (${rec.completedOdometer?.toLocaleString()} km)`
                        : '—'}
                    </td>
                    <td>
                      {rec.assignments.length > 0
                        ? rec.assignments.map((a) => a.technician.name).join(', ')
                        : 'Unassigned'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
