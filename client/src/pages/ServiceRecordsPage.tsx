import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Plus, Search, X } from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import type {
  PaginatedServiceRecords,
  ServiceStatus,
  TechnicianRef,
  Vehicle,
} from '../types/api';

export function ServiceRecordsPage() {
  const { user, refreshAlertsCount } = useAuth();
  const navigate = useNavigate();
  const isManager = user?.role === 'FLEET_MANAGER';

  const [data, setData] = useState<PaginatedServiceRecords | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Server-side query parameters
  const [search, setSearch] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [status, setStatus] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newVehicleId, setNewVehicleId] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newTechIds, setNewTechIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    apiFetch<{ vehicles: Vehicle[] }>('/vehicles')
      .then((res) => setVehicles(res.vehicles))
      .catch(() => {});

    if (isManager) {
      apiFetch<{ technicians: TechnicianRef[] }>('/auth/technicians')
        .then((res) => setTechnicians(res.technicians))
        .catch(() => {});
    }
  }, [isManager]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (vehicleId) params.set('vehicleId', vehicleId);
      if (status) params.set('status', status);
      if (isManager && technicianId) params.set('technicianId', technicianId);
      params.set('sortBy', sortBy);
      params.set('sortOrder', sortOrder);
      params.set('page', String(page));
      params.set('pageSize', '12');

      const res = await apiFetch<PaginatedServiceRecords>(
        `/service-records?${params.toString()}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load service records.');
    } finally {
      setLoading(false);
    }
  }, [search, vehicleId, status, technicianId, isManager, sortBy, sortOrder, page]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const handleExport = async () => {
    try {
      await downloadCsv('/service-records/export', 'fleet-service-history.csv');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.');
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await apiFetch<{ record: { id: string } }>('/service-records', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: newVehicleId,
          description: newDescription,
          technicianIds: newTechIds,
        }),
      });
      setCreateOpen(false);
      setNewDescription('');
      setNewTechIds([]);
      await refreshAlertsCount();
      navigate(`/service-records/${res.record.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create service record.');
    } finally {
      setCreating(false);
    }
  };

  const toggleNewTech = (id: string) => {
    setNewTechIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            {isManager ? 'Service Records' : 'My Assigned Service Records'}
          </h1>
          <p className="page-subtitle">
            Server-filtered maintenance ledger across{' '}
            {isManager ? 'the entire fleet' : 'vehicles assigned to you'}.
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            <Download size={15} />
            Export CSV
          </button>
          {isManager && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setNewVehicleId(vehicles[0]?.id || '');
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <Plus size={15} />
              New Service Record
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="card">
        <div className="filter-bar">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 11,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
              }}
            />
            <input
              type="text"
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder="Search work descriptions..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 160 }}
            value={vehicleId}
            onChange={(e) => {
              setVehicleId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Vehicles</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.registrationNumber} — {v.make} {v.model}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 135 }}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ServiceStatus | '');
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="DUE">Due</option>
            <option value="BOOKED">Booked</option>
            <option value="IN_SERVICE">In Service</option>
            <option value="COMPLETED">Completed</option>
          </select>

          {isManager && (
            <select
              className="select"
              style={{ width: 'auto', minWidth: 155 }}
              value={technicianId}
              onChange={(e) => {
                setTechnicianId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Technicians</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          <select
            className="select"
            style={{ width: 'auto', minWidth: 165 }}
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [field, order] = e.target.value.split(':');
              setSortBy(field);
              setSortOrder(order as 'asc' | 'desc');
              setPage(1);
            }}
          >
            <option value="updatedAt:desc">Sort: Last Updated (Newest)</option>
            <option value="updatedAt:asc">Sort: Last Updated (Oldest)</option>
            <option value="bookedDate:asc">Sort: Scheduled Date (Earliest)</option>
            <option value="bookedDate:desc">Sort: Scheduled Date (Latest)</option>
            <option value="status:asc">Sort: Status (A–Z)</option>
            <option value="status:desc">Sort: Status (Z–A)</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Work Description</th>
                <th>Status</th>
                <th>Scheduled</th>
                <th>Technicians</th>
                <th>Last Updated</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: 28, color: 'var(--ink-muted)' }}>
                    Querying service records...
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 28, textAlign: 'center', color: 'var(--ink-muted)' }}>
                    No matching service records found.
                  </td>
                </tr>
              ) : (
                data.items.map((rec) => (
                  <tr
                    key={rec.id}
                    className="clickable-row"
                    onClick={() => navigate(`/service-records/${rec.id}`)}
                  >
                    <td>
                      <div className="mono" style={{ fontWeight: 600 }}>
                        {rec.vehicle.registrationNumber}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {rec.vehicle.make} {rec.vehicle.model}
                      </div>
                    </td>
                    <td style={{ maxWidth: 340 }}>
                      <div style={{ fontWeight: 500 }}>{rec.description}</div>
                    </td>
                    <td>
                      <StatusBadge status={rec.status} isOverdue={rec.isOverdue} />
                    </td>
                    <td className="mono">
                      {rec.bookedDate ? new Date(rec.bookedDate).toLocaleDateString() : '—'}
                    </td>
                    <td>
                      {rec.assignments.length > 0
                        ? rec.assignments.map((a) => a.technician.name).join(', ')
                        : 'Unassigned'}
                    </td>
                    <td className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {new Date(rec.updatedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {data && (
          <div className="pagination-bar">
            <span className="mono" style={{ fontSize: 12.5 }}>
              {data.total} {data.total === 1 ? 'match' : 'matches'} · Page {data.page} of{' '}
              {data.totalPages}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {createOpen && (
        <div className="modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Create Service Record</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCreateOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                {createError && <div className="alert-banner alert-error">{createError}</div>}

                <div className="field">
                  <label className="field-label">Vehicle</label>
                  <select
                    className="select"
                    value={newVehicleId}
                    onChange={(e) => setNewVehicleId(e.target.value)}
                    required
                  >
                    <option value="">Select a vehicle...</option>
                    {vehicles
                      .filter((v) => !v.isArchived)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.registrationNumber} — {v.make} {v.model} (
                          {v.currentOdometer.toLocaleString()} km)
                        </option>
                      ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label">Description of Work</label>
                  <textarea
                    className="textarea"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    placeholder="Describe required inspection, parts, or repair..."
                    required
                  />
                </div>

                <div className="field">
                  <label className="field-label">Assign Technicians (optional)</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                    {technicians.map((tech) => (
                      <label
                        key={tech.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: '1px solid var(--border-hairline)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={newTechIds.includes(tech.id)}
                          onChange={() => toggleNewTech(tech.id)}
                        />
                        <span>{tech.name}</span>
                        <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          {tech.email}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Due Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
