import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import type { DashboardData, ServiceStatus } from '../types/api';

const STATUS_META: Array<{ key: ServiceStatus; label: string; color: string }> = [
  { key: 'DUE', label: 'Due', color: '#d97706' },
  { key: 'BOOKED', label: 'Booked', color: '#0284c7' },
  { key: 'IN_SERVICE', label: 'In Service', color: '#0f766e' },
  { key: 'COMPLETED', label: 'Completed', color: '#15803d' },
];

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DashboardData>('/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <p style={{ color: 'var(--ink-secondary)' }}>Loading fleet overview...</p>;
  }

  if (error || !data) {
    return <div className="alert-banner alert-error">{error || 'Unable to load dashboard.'}</div>;
  }

  const totalRecords = Object.values(data.byStatus).reduce((sum, n) => sum + n, 0);
  const maxWeekly = Math.max(1, ...data.completedPerWeek.map((w) => w.count));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Fleet Maintenance Overview</h1>
          <p className="page-subtitle">
            Real-time service interval status, shop throughput, and technician workload.
          </p>
        </div>
        <div className="header-actions">
          <Link to="/service-records" className="btn btn-secondary">
            View Service Records
          </Link>
          <Link to="/vehicles" className="btn btn-primary">
            Inspect Fleet
          </Link>
        </div>
      </div>

      {/* Headline KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Vehicles Due</div>
          <div className="kpi-value">{data.headlines.vehiclesDue}</div>
          <div className="kpi-meta">Interval reached, awaiting booking</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Currently In Service</div>
          <div className="kpi-value">{data.headlines.vehiclesInService}</div>
          <div className="kpi-meta">Active on shop floor</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Completed This Week</div>
          <div className="kpi-value">{data.headlines.servicesCompletedThisWeek}</div>
          <div className="kpi-meta">Intervals reset since Monday</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Vehicles Overdue</div>
          <div className={`kpi-value ${data.headlines.vehiclesOverdue > 0 ? 'danger' : ''}`}>
            {data.headlines.vehiclesOverdue}
          </div>
          <div className="kpi-meta">Past grace period unbooked</div>
        </div>
      </div>

      {/* 8-week chart + status breakdown */}
      <div className="grid-3-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Services Completed per Week (Last 8 Weeks)</h2>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              Weekly cadence
            </span>
          </div>
          <div className="card-pad">
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 190, paddingTop: 18 }}>
              {data.completedPerWeek.map((week) => {
                const heightPct = Math.round((week.count / maxWeekly) * 100);
                return (
                  <div
                    key={week.weekStart}
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      height: '100%',
                      justifyContent: 'flex-end',
                      gap: 8,
                    }}
                  >
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      {week.count}
                    </span>
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 42,
                        height: `${Math.max(week.count === 0 ? 4 : 12, heightPct)}%`,
                        background: week.count > 0 ? 'var(--accent)' : 'var(--border-hairline)',
                        borderRadius: '4px 4px 2px 2px',
                        transition: 'height 200ms ease',
                      }}
                      title={`${week.label}: ${week.count} completed`}
                    />
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {week.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Records by Status</h2>
            <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              {totalRecords} total
            </span>
          </div>
          <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {STATUS_META.map((item) => {
              const count = data.byStatus[item.key] || 0;
              const pct = totalRecords > 0 ? Math.round((count / totalRecords) * 100) : 0;
              return (
                <div key={item.key}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 13,
                      marginBottom: 5,
                    }}
                  >
                    <span style={{ fontWeight: 500 }}>{item.label}</span>
                    <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: 'var(--bg-subtle)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${pct}%`,
                        background: item.color,
                        borderRadius: 999,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Technician breakdown */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Workload by Technician</h2>
          <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            Assigned records across all vehicles
          </span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Technician</th>
                <th>Due</th>
                <th>Booked</th>
                <th>In Service</th>
                <th>Completed</th>
                <th>Active Load</th>
                <th>Total Assigned</th>
              </tr>
            </thead>
            <tbody>
              {data.byTechnician.map((tech) => (
                <tr key={tech.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{tech.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{tech.email}</div>
                  </td>
                  <td className="mono">{tech.DUE}</td>
                  <td className="mono">{tech.BOOKED}</td>
                  <td className="mono">{tech.IN_SERVICE}</td>
                  <td className="mono">{tech.COMPLETED}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {tech.active}
                  </td>
                  <td className="mono">{tech.total}</td>
                </tr>
              ))}
              {data.byTechnician.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: 24 }}>
                    No technicians found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
