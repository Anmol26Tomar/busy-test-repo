import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const DEMO_ACCOUNTS = [
  {
    role: 'Fleet Manager',
    name: 'Elena Rostova',
    email: 'manager@meridianfleet.com',
    password: 'Manager123!',
  },
  {
    role: 'Technician',
    name: 'Marcus Vance',
    email: 'marcus@meridianfleet.com',
    password: 'Tech123!',
  },
  {
    role: 'Technician',
    name: 'Priya Nair',
    email: 'priya@meridianfleet.com',
    password: 'Tech123!',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-box">
        <div className="brand-mark" style={{ marginBottom: 20 }}>
          <div className="brand-square">MF</div>
          <div>
            <div className="brand-title">Meridian Fleet</div>
            <div className="brand-sub">Maintenance & Service Operations</div>
          </div>
        </div>

        <h1 style={{ fontSize: 19, fontWeight: 600, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
          Sign in to your account
        </h1>
        <p style={{ margin: '0 0 20px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
          Track service intervals, bay assignments, and odometer logs in one place.
        </p>

        {error && (
          <div className="alert-banner alert-error" style={{ marginBottom: 16 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label className="field-label" htmlFor="email">
              Email address
            </label>
            <input
              id="email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@meridianfleet.com"
              required
              autoComplete="email"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
              autoComplete="current-password"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
            style={{ marginTop: 4, width: '100%' }}
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="demo-accounts">
          <div
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--ink-muted)',
              marginBottom: 4,
            }}
          >
            Demo Accounts (click to fill)
          </div>
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              className="demo-row"
              style={{ width: '100%', textAlign: 'left' }}
              onClick={() => {
                setEmail(acct.email);
                setPassword(acct.password);
                setError(null);
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{acct.name}</div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                  {acct.email}
                </div>
              </div>
              <span className="badge badge-neutral">{acct.role}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
