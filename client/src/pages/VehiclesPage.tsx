import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import type { Vehicle } from '../types/api';

interface VehicleFormState {
  registrationNumber: string;
  make: string;
  model: string;
  year: string;
  currentOdometer: string;
  dateIntervalDays: string;
  mileageIntervalKm: string;
  gracePeriodDays: string;
  lastServiceDate: string;
  lastServiceOdometer: string;
}

const EMPTY_FORM: VehicleFormState = {
  registrationNumber: '',
  make: '',
  model: '',
  year: String(new Date().getFullYear()),
  currentOdometer: '0',
  dateIntervalDays: '90',
  mileageIntervalKm: '12000',
  gracePeriodDays: '7',
  lastServiceDate: new Date().toISOString().slice(0, 10),
  lastServiceOdometer: '0',
};

export function VehiclesPage() {
  const { user, refreshAlertsCount } = useAuth();
  const navigate = useNavigate();
  const isManager = user?.role === 'FLEET_MANAGER';

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [form, setForm] = useState<VehicleFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadVehicles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (showArchived) params.set('archived', 'true');
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{ vehicles: Vehicle[] }>(`/vehicles?${params.toString()}`);
      setVehicles(res.vehicles);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load vehicles.');
    } finally {
      setLoading(false);
    }
  }, [showArchived, search]);

  useEffect(() => {
    loadVehicles();
  }, [loadVehicles]);

  const openCreateModal = () => {
    setEditingVehicle(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (v: Vehicle) => {
    setEditingVehicle(v);
    setForm({
      registrationNumber: v.registrationNumber,
      make: v.make,
      model: v.model,
      year: v.year ? String(v.year) : '',
      currentOdometer: String(v.currentOdometer),
      dateIntervalDays: String(v.dateIntervalDays),
      mileageIntervalKm: String(v.mileageIntervalKm),
      gracePeriodDays: String(v.gracePeriodDays),
      lastServiceDate: v.lastServiceDate.slice(0, 10),
      lastServiceOdometer: String(v.lastServiceOdometer),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      if (editingVehicle) {
        await apiFetch(`/vehicles/${editingVehicle.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            registrationNumber: form.registrationNumber,
            make: form.make,
            model: form.model,
            year: form.year ? Number(form.year) : null,
            currentOdometer: Number(form.currentOdometer),
            dateIntervalDays: Number(form.dateIntervalDays),
            mileageIntervalKm: Number(form.mileageIntervalKm),
            gracePeriodDays: Number(form.gracePeriodDays),
          }),
        });
      } else {
        await apiFetch('/vehicles', {
          method: 'POST',
          body: JSON.stringify({
            registrationNumber: form.registrationNumber,
            make: form.make,
            model: form.model,
            year: form.year ? Number(form.year) : undefined,
            currentOdometer: Number(form.currentOdometer),
            dateIntervalDays: Number(form.dateIntervalDays),
            mileageIntervalKm: Number(form.mileageIntervalKm),
            gracePeriodDays: Number(form.gracePeriodDays),
            lastServiceDate: form.lastServiceDate,
            lastServiceOdometer: Number(form.lastServiceOdometer),
          }),
        });
      }
      setModalOpen(false);
      await loadVehicles();
      await refreshAlertsCount();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save vehicle.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (v: Vehicle) => {
    try {
      const endpoint = v.isArchived ? `/vehicles/${v.id}/restore` : `/vehicles/${v.id}/archive`;
      await apiFetch(endpoint, { method: 'PATCH' });
      await loadVehicles();
      await refreshAlertsCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update archive status.');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{isManager ? 'Fleet Vehicles' : 'Assigned Vehicles'}</h1>
          <p className="page-subtitle">
            {isManager
              ? 'Manage vehicle registrations, odometer baselines, and dual date/mileage intervals.'
              : 'Vehicles with service records currently or previously assigned to you.'}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className={`btn ${showArchived ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowArchived((s) => !s)}
          >
            {showArchived ? 'Showing Archived' : 'View Archived'}
          </button>
          {isManager && (
            <button type="button" className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={15} />
              Add Vehicle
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
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 360 }}>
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
              placeholder="Search registration, make, or model..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Registration</th>
                <th>Vehicle</th>
                <th>Odometer</th>
                <th>Service Intervals</th>
                <th>Next Due</th>
                <th>Status</th>
                {isManager && <th style={{ textAlign: 'right' }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={isManager ? 7 : 6} style={{ padding: 28, color: 'var(--ink-muted)' }}>
                    Loading vehicles...
                  </td>
                </tr>
              ) : vehicles.length === 0 ? (
                <tr>
                  <td colSpan={isManager ? 7 : 6} style={{ padding: 28, color: 'var(--ink-muted)', textAlign: 'center' }}>
                    {showArchived ? 'No archived vehicles.' : 'No vehicles match your search.'}
                  </td>
                </tr>
              ) : (
                vehicles.map((v) => (
                  <tr
                    key={v.id}
                    className="clickable-row"
                    onClick={() => navigate(`/vehicles/${v.id}`)}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {v.registrationNumber}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {v.make} {v.model}
                      </div>
                      {v.year && (
                        <div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          {v.year}
                        </div>
                      )}
                    </td>
                    <td className="mono">{v.currentOdometer.toLocaleString()} km</td>
                    <td className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {v.dateIntervalDays}d / {v.mileageIntervalKm.toLocaleString()} km
                    </td>
                    <td>
                      <div className="mono" style={{ fontSize: 12.5 }}>
                        {new Date(v.nextDueDate).toLocaleDateString()}
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        or {v.nextDueOdometer.toLocaleString()} km
                      </div>
                    </td>
                    <td>
                      {v.activeServiceRecord ? (
                        <StatusBadge
                          status={v.activeServiceRecord.status}
                          isOverdue={v.isOverdue}
                        />
                      ) : (
                        <span className="badge badge-neutral">Compliant</span>
                      )}
                    </td>
                    {isManager && (
                      <td
                        style={{ textAlign: 'right', whiteSpace: 'nowrap' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => openEditModal(v)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleArchiveToggle(v)}
                          title={v.isArchived ? 'Restore vehicle' : 'Archive vehicle'}
                        >
                          {v.isArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                          {v.isArchived ? 'Restore' : 'Archive'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {editingVehicle ? `Edit ${editingVehicle.registrationNumber}` : 'Add New Vehicle'}
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                {formError && <div className="alert-banner alert-error">{formError}</div>}

                <div className="grid-2">
                  <div className="field">
                    <label className="field-label">Registration Number</label>
                    <input
                      className="input mono"
                      value={form.registrationNumber}
                      onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                      placeholder="FL-104-VAN"
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Year</label>
                    <input
                      type="number"
                      className="input mono"
                      value={form.year}
                      onChange={(e) => setForm({ ...form, year: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="field-label">Make</label>
                    <input
                      className="input"
                      value={form.make}
                      onChange={(e) => setForm({ ...form, make: e.target.value })}
                      placeholder="Ford"
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Model</label>
                    <input
                      className="input"
                      value={form.model}
                      onChange={(e) => setForm({ ...form, model: e.target.value })}
                      placeholder="Transit 250"
                      required
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="field-label">Current Odometer (km)</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={form.currentOdometer}
                      onChange={(e) => setForm({ ...form, currentOdometer: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Overdue Grace Period (days)</label>
                    <input
                      type="number"
                      min={1}
                      className="input mono"
                      value={form.gracePeriodDays}
                      onChange={(e) => setForm({ ...form, gracePeriodDays: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="field-label">Date Interval (days)</label>
                    <input
                      type="number"
                      min={1}
                      className="input mono"
                      value={form.dateIntervalDays}
                      onChange={(e) => setForm({ ...form, dateIntervalDays: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Mileage Interval (km)</label>
                    <input
                      type="number"
                      min={100}
                      className="input mono"
                      value={form.mileageIntervalKm}
                      onChange={(e) => setForm({ ...form, mileageIntervalKm: e.target.value })}
                      required
                    />
                  </div>
                </div>

                {!editingVehicle && (
                  <div className="grid-2">
                    <div className="field">
                      <label className="field-label">Last Service Date</label>
                      <input
                        type="date"
                        className="input mono"
                        value={form.lastServiceDate}
                        onChange={(e) => setForm({ ...form, lastServiceDate: e.target.value })}
                        required
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">Last Service Odometer (km)</label>
                      <input
                        type="number"
                        min={0}
                        className="input mono"
                        value={form.lastServiceOdometer}
                        onChange={(e) => setForm({ ...form, lastServiceOdometer: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingVehicle ? 'Save Changes' : 'Create Vehicle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
