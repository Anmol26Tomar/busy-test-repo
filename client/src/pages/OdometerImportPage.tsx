import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Upload, FileDown } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { BulkOdometerReport } from '../types/api';

const SAMPLE_CSV = `registrationNumber,odometer
FL-104-VAN,69150
FL-312-SPR,55000
FL-418-VAN,70000
UNKNOWN-99,12000`;

export function OdometerImportPage() {
  const { refreshAlertsCount } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BulkOdometerReport | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] || null;
    setFile(selected);
    setError(null);
  };

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-odometer-readings.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setUploading(true);
    try {
      let res: BulkOdometerReport;
      if (file) {
        const formData = new FormData();
        formData.append('file', file);
        res = await apiFetch<BulkOdometerReport>('/vehicles/bulk-odometer', {
          method: 'POST',
          body: formData,
        });
      } else {
        res = await apiFetch<BulkOdometerReport>('/vehicles/bulk-odometer', {
          method: 'POST',
          body: JSON.stringify({ csv: csvText }),
        });
      }
      setReport(res);
      await refreshAlertsCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk odometer import failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bulk Odometer CSV Import</h1>
          <p className="page-subtitle">
            Upload a CSV of vehicle registration numbers and readings. Valid rows are applied
            individually; readings lower than a vehicle&apos;s current odometer are rejected with a
            per-row reason.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={handleDownloadSample}>
          <FileDown size={15} />
          Download Sample CSV
        </button>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      <div className="card card-pad" style={{ marginBottom: 20 }}>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field">
            <label className="field-label">Upload CSV File (.csv)</label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              style={{
                padding: 12,
                border: '1px dashed var(--border-strong)',
                borderRadius: 8,
                background: 'var(--bg-hover)',
              }}
            />
          </div>

          <div className="field">
            <label className="field-label">
              Or Paste CSV Rows (used if no file is selected)
            </label>
            <textarea
              className="textarea mono"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={SAMPLE_CSV}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFile(null);
                setCsvText(SAMPLE_CSV);
                setError(null);
              }}
            >
              Load Sample Into Editor
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={uploading || (!file && !csvText.trim())}
            >
              <Upload size={15} />
              {uploading ? 'Processing CSV...' : 'Import Odometer Readings'}
            </button>
          </div>
        </form>
      </div>

      {report && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Import Results</h2>
            <div style={{ display: 'flex', gap: 10 }}>
              <span className="badge badge-completed mono">
                {report.summary.succeeded} succeeded
              </span>
              <span className="badge badge-overdue mono">
                {report.summary.rejected} rejected
              </span>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Registration</th>
                  <th>Submitted Reading</th>
                  <th>Outcome</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={`${row.rowNumber}-${row.registrationNumber}`}>
                    <td className="mono">{row.rowNumber}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {row.registrationNumber}
                    </td>
                    <td className="mono">
                      {typeof row.reading === 'number'
                        ? `${row.reading.toLocaleString()} km`
                        : row.reading}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          row.status === 'SUCCESS' ? 'badge-completed' : 'badge-overdue'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td style={{ fontSize: 13 }}>
                      {row.status === 'SUCCESS' ? (
                        <span>
                          Updated{' '}
                          <span className="mono">
                            {row.previousOdometer?.toLocaleString()} →{' '}
                            {row.newOdometer?.toLocaleString()} km
                          </span>
                          {row.triggeredDueRecord && (
                            <span
                              className="badge badge-due"
                              style={{ marginLeft: 8 }}
                            >
                              Service Due Flagged
                            </span>
                          )}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--status-overdue-fg)' }}>{row.reason}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
