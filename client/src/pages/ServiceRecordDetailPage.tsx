import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import type {
  ServiceRecord,
  ServiceStatus,
  TechnicianRef,
  TimelineEventType,
} from '../types/api';

const STEPS: Array<{ key: ServiceStatus; label: string }> = [
  { key: 'DUE', label: '1. Due' },
  { key: 'BOOKED', label: '2. Booked' },
  { key: 'IN_SERVICE', label: '3. In Service' },
  { key: 'COMPLETED', label: '4. Completed' },
];

const EVENT_LABELS: Record<TimelineEventType, string> = {
  CREATED: 'Service Record Created',
  STATUS_CHANGED: 'Status Transition',
  TECHNICIAN_ASSIGNED: 'Technician Assigned',
  TECHNICIAN_UNASSIGNED: 'Technician Unassigned',
  DESCRIPTION_UPDATED: 'Description Updated',
  NOTE_ADDED: 'Technician / Manager Note',
  ALERT_DISMISSED: 'Overdue Alert Dismissed',
};

export function ServiceRecordDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, refreshAlertsCount } = useAuth();
  const isManager = user?.role === 'FLEET_MANAGER';

  const [record, setRecord] = useState<ServiceRecord | null>(null);
  const [technicians, setTechnicians] = useState<TechnicianRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Description editor
  const [description, setDescription] = useState('');
  const [savingDesc, setSavingDesc] = useState(false);

  // Assignments editor (Manager)
  const [selectedTechIds, setSelectedTechIds] = useState<string[]>([]);
  const [savingTechs, setSavingTechs] = useState(false);

  // Lifecycle transition state
  const [bookedDate, setBookedDate] = useState(new Date().toISOString().slice(0, 10));
  const [completedOdometer, setCompletedOdometer] = useState('');
  const [transitionNote, setTransitionNote] = useState('');
  const [transitioning, setTransitioning] = useState(false);

  // Note composer
  const [noteText, setNoteText] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  const loadRecord = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ record: ServiceRecord }>(`/service-records/${id}`);
      setRecord(res.record);
      setDescription(res.record.description);
      setSelectedTechIds(res.record.assignments.map((a) => a.technicianId));
      setCompletedOdometer(String(res.record.vehicle.currentOdometer));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load service record.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadRecord();
    if (isManager) {
      apiFetch<{ technicians: TechnicianRef[] }>('/auth/technicians')
        .then((res) => setTechnicians(res.technicians))
        .catch(() => {});
    }
  }, [loadRecord, isManager]);

  const handleSaveDescription = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSavingDesc(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/service-records/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ description }),
      });
      setFeedback('Work description updated and logged to timeline.');
      await loadRecord();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update description.');
    } finally {
      setSavingDesc(false);
    }
  };

  const handleSaveAssignments = async () => {
    if (!id) return;
    setSavingTechs(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/service-records/${id}/assignments`, {
        method: 'PUT',
        body: JSON.stringify({ technicianIds: selectedTechIds }),
      });
      setFeedback('Technician assignments updated.');
      await loadRecord();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update assignments.');
    } finally {
      setSavingTechs(false);
    }
  };

  const handleTransition = async (targetStatus: ServiceStatus) => {
    if (!id) return;
    setTransitioning(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/service-records/${id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          targetStatus,
          ...(targetStatus === 'BOOKED' ? { bookedDate } : {}),
          ...(targetStatus === 'COMPLETED'
            ? { completedOdometer: Number(completedOdometer) }
            : {}),
          ...(transitionNote.trim() ? { note: transitionNote.trim() } : {}),
        }),
      });
      setTransitionNote('');
      setFeedback(`Service record moved to ${targetStatus.replace('_', ' ')}.`);
      await loadRecord();
      await refreshAlertsCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition rejected by server.');
    } finally {
      setTransitioning(false);
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !noteText.trim()) return;
    setAddingNote(true);
    setError(null);
    try {
      await apiFetch(`/service-records/${id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ note: noteText.trim() }),
      });
      setNoteText('');
      await loadRecord();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add note.');
    } finally {
      setAddingNote(false);
    }
  };

  if (loading) {
    return <p style={{ color: 'var(--ink-secondary)' }}>Loading service record...</p>;
  }

  if (!record) {
    return (
      <div>
        <Link to="/service-records" className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }}>
          <ArrowLeft size={14} /> Back to Service Records
        </Link>
        <div className="alert-banner alert-error">{error || 'Service record not found.'}</div>
      </div>
    );
  }

  const stepIndex = STEPS.findIndex((s) => s.key === record.status);

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to="/service-records" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> Back to Service Records
        </Link>
      </div>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link
              to={`/vehicles/${record.vehicle.id}`}
              className="page-title mono"
              style={{ textDecoration: 'underline', textUnderlineOffset: 4 }}
            >
              {record.vehicle.registrationNumber}
            </Link>
            <StatusBadge status={record.status} isOverdue={record.isOverdue} />
          </div>
          <p className="page-subtitle">
            {record.vehicle.make} {record.vehicle.model} · Current odometer{' '}
            <span className="mono">{record.vehicle.currentOdometer.toLocaleString()} km</span> ·
            Due since <span className="mono">{new Date(record.dueAt).toLocaleDateString()}</span>
          </p>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}
      {feedback && (
        <div className="alert-banner alert-success" style={{ marginBottom: 16 }}>
          {feedback}
        </div>
      )}

      {/* Lifecycle Stepper */}
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 10,
            marginBottom: 18,
          }}
        >
          {STEPS.map((s, idx) => {
            const done = idx < stepIndex || record.status === 'COMPLETED';
            const active = idx === stepIndex;
            return (
              <div
                key={s.key}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border-hairline)'}`,
                  background: active ? 'var(--accent-soft)' : done ? 'var(--bg-hover)' : '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                  }}
                >
                  {s.label}
                </span>
                {done && <CheckCircle2 size={15} color="var(--accent)" />}
              </div>
            );
          })}
        </div>

        {/* Next valid transition action */}
        {record.status === 'DUE' && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'flex-end',
              paddingTop: 14,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div className="field" style={{ minWidth: 180 }}>
              <label className="field-label">Scheduled Service Date</label>
              <input
                type="date"
                className="input mono"
                value={bookedDate}
                onChange={(e) => setBookedDate(e.target.value)}
              />
            </div>
            <div className="field" style={{ flex: '1 1 220px' }}>
              <label className="field-label">Booking Note (optional)</label>
              <input
                className="input"
                value={transitionNote}
                onChange={(e) => setTransitionNote(e.target.value)}
                placeholder="Bay number, parts ready, etc."
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={transitioning}
              onClick={() => handleTransition('BOOKED')}
            >
              {transitioning ? 'Booking...' : 'Book Service'}
            </button>
          </div>
        )}

        {record.status === 'BOOKED' && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'flex-end',
              paddingTop: 14,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div className="field" style={{ flex: '1 1 240px' }}>
              <label className="field-label">Intake Note (optional)</label>
              <input
                className="input"
                value={transitionNote}
                onChange={(e) => setTransitionNote(e.target.value)}
                placeholder="Vehicle checked into bay..."
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={transitioning}
              onClick={() => handleTransition('IN_SERVICE')}
            >
              {transitioning ? 'Updating...' : 'Start Work (Move to In Service)'}
            </button>
          </div>
        )}

        {record.status === 'IN_SERVICE' && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'flex-end',
              paddingTop: 14,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div className="field" style={{ minWidth: 200 }}>
              <label className="field-label">
                Completion Odometer (min {record.vehicle.currentOdometer.toLocaleString()} km)
              </label>
              <input
                type="number"
                min={record.vehicle.currentOdometer}
                className="input mono"
                value={completedOdometer}
                onChange={(e) => setCompletedOdometer(e.target.value)}
              />
            </div>
            <div className="field" style={{ flex: '1 1 220px' }}>
              <label className="field-label">Completion Summary (optional)</label>
              <input
                className="input"
                value={transitionNote}
                onChange={(e) => setTransitionNote(e.target.value)}
                placeholder="Work verified and road-tested..."
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={transitioning}
              onClick={() => handleTransition('COMPLETED')}
            >
              {transitioning ? 'Completing...' : 'Complete Service & Reset Intervals'}
            </button>
          </div>
        )}

        {record.status === 'COMPLETED' && (
          <div
            style={{
              paddingTop: 12,
              borderTop: '1px solid var(--border-hairline)',
              fontSize: 13,
              color: 'var(--ink-secondary)',
            }}
          >
            Completed on{' '}
            <span className="mono">
              {record.completedAt ? new Date(record.completedAt).toLocaleString() : '—'}
            </span>{' '}
            at{' '}
            <span className="mono">{record.completedOdometer?.toLocaleString()} km</span>. Both
            date and mileage intervals were reset from this completion.
          </div>
        )}
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        {/* Work Description */}
        <div className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Description of Work
          </h2>
          <form onSubmit={handleSaveDescription} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <textarea
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={savingDesc}>
                {savingDesc ? 'Saving...' : 'Save Description'}
              </button>
            </div>
          </form>
        </div>

        {/* Assigned Technicians */}
        <div className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 className="card-title">Assigned Technicians</h2>
            {!isManager && (
              <span className="badge badge-neutral">
                <Lock size={11} /> Manager controlled
              </span>
            )}
          </div>

          {isManager ? (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 12 }}>
                {technicians.map((tech) => {
                  const checked = selectedTechIds.includes(tech.id);
                  return (
                    <label
                      key={tech.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-hairline)',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedTechIds((prev) =>
                              prev.includes(tech.id)
                                ? prev.filter((item) => item !== tech.id)
                                : [...prev, tech.id]
                            )
                          }
                        />
                        <span style={{ fontWeight: 500 }}>{tech.name}</span>
                      </span>
                      <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                        {tech.email}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={savingTechs}
                  onClick={handleSaveAssignments}
                >
                  {savingTechs ? 'Saving...' : 'Update Assignments'}
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {record.assignments.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 6,
                    background: 'var(--bg-hover)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{a.technician.name}</div>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {a.technician.email}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Immutable Audit Timeline */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 className="card-title">Immutable Service Timeline</h2>
            <span className="badge badge-neutral">
              <Lock size={11} /> Append-only
            </span>
          </div>
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            {record.timeline?.length ?? 0} events
          </span>
        </div>

        <div className="card-pad">
          <div className="timeline-list" style={{ marginBottom: 20 }}>
            {record.timeline?.map((ev) => (
              <div key={ev.id} className="timeline-item">
                <div className="timeline-rail">
                  <span className="timeline-node" />
                  <span className="timeline-line" />
                </div>
                <div className="timeline-content">
                  <div className="timeline-head">
                    <span className="timeline-type">{EVENT_LABELS[ev.type]}</span>
                    <span className="timeline-time">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="timeline-meta">
                    {ev.actor ? `${ev.actor.name} (${ev.actor.role === 'FLEET_MANAGER' ? 'Fleet Manager' : 'Technician'})` : 'System'}
                  </div>
                  {(ev.oldValue || ev.newValue || ev.note) && (
                    <div className="timeline-diff">
                      {ev.oldValue && ev.newValue && (
                        <div className="mono" style={{ marginBottom: ev.note ? 4 : 0 }}>
                          {ev.oldValue} → {ev.newValue}
                        </div>
                      )}
                      {!ev.oldValue && ev.newValue && ev.type !== 'CREATED' && (
                        <div className="mono" style={{ marginBottom: ev.note ? 4 : 0 }}>
                          {ev.newValue}
                        </div>
                      )}
                      {ev.oldValue && !ev.newValue && (
                        <div className="mono" style={{ marginBottom: ev.note ? 4 : 0 }}>
                          Removed: {ev.oldValue}
                        </div>
                      )}
                      {ev.note && <div>{ev.note}</div>}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddNote}
            style={{
              display: 'flex',
              gap: 10,
              paddingTop: 16,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <input
              className="input"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add an immutable service note (inspection findings, parts used)..."
              required
            />
            <button type="submit" className="btn btn-primary" disabled={addingNote}>
              {addingNote ? 'Posting...' : 'Add Note'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
