import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { OverdueAlert } from '../types/api';

export function AlertsPage() {
  const { user, refreshAlertsCount } = useAuth();
  const isManager = user?.role === 'FLEET_MANAGER';

  const [alerts, setAlerts] = useState<OverdueAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ count: number; alerts: OverdueAlert[] }>('/alerts');
      setAlerts(res.alerts);
      await refreshAlertsCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load overdue alerts.');
    } finally {
      setLoading(false);
    }
  }, [refreshAlertsCount]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleDismiss = async (serviceRecordId: string) => {
    setDismissingId(serviceRecordId);
    setError(null);
    try {
      await apiFetch(`/alerts/${serviceRecordId}/dismiss`, { method: 'POST' });
      await loadAlerts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dismiss alert.');
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Overdue Service Alerts</h1>
          <p className="page-subtitle">
            Vehicles remaining Due past their booking grace period. Dismissing clears the alert
            for the current service cycle only; it reappears if the next cycle goes overdue.
          </p>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Active Overdue Alerts</h2>
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            {alerts.length} active
          </span>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Description</th>
                <th>Due Date</th>
                <th>Overdue By</th>
                <th>Assigned</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: 28, color: 'var(--ink-muted)' }}>
                    Checking overdue vehicles...
                  </td>
                </tr>
              ) : alerts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 32, textAlign: 'center', color: 'var(--ink-muted)' }}>
                    <CheckCircle2
                      size={20}
                      style={{ verticalAlign: 'middle', marginRight: 8, color: 'var(--accent)' }}
                    />
                    All due vehicles are booked or within their grace period.
                  </td>
                </tr>
              ) : (
                alerts.map((alert) => (
                  <tr key={alert.serviceRecordId}>
                    <td>
                      <Link
                        to={`/vehicles/${alert.vehicleId}`}
                        className="mono"
                        style={{ fontWeight: 600, textDecoration: 'underline' }}
                      >
                        {alert.registrationNumber}
                      </Link>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {alert.make} {alert.model}
                      </div>
                    </td>
                    <td style={{ maxWidth: 300 }}>{alert.description}</td>
                    <td className="mono">{new Date(alert.dueAt).toLocaleDateString()}</td>
                    <td>
                      <span className="badge badge-overdue mono">
                        +{alert.daysOverdue}d past {alert.gracePeriodDays}d grace
                      </span>
                    </td>
                    <td>
                      {alert.assignments.length > 0
                        ? alert.assignments.map((t) => t.name).join(', ')
                        : 'Unassigned'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <Link
                        to={`/service-records/${alert.serviceRecordId}`}
                        className="btn btn-secondary btn-sm"
                        style={{ marginRight: 8 }}
                      >
                        Open Record
                      </Link>
                      {isManager && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={dismissingId === alert.serviceRecordId}
                          onClick={() => handleDismiss(alert.serviceRecordId)}
                        >
                          {dismissingId === alert.serviceRecordId ? 'Dismissing...' : 'Dismiss'}
                        </button>
                      )}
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
