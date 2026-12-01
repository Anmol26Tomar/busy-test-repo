import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  AlertTriangle,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AppShell() {
  const { user, alertCount, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isManager = user?.role === 'FLEET_MANAGER';

  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div>
          <div className="sidebar-brand">
            <div className="brand-mark">
              <div className="brand-square">MF</div>
              <div>
                <div className="brand-title">Meridian Fleet</div>
                <div className="brand-sub">Maintenance Ledger</div>
              </div>
              {mobileOpen && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ marginLeft: 'auto' }}
                  onClick={closeMobile}
                  aria-label="Close navigation"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          <nav className="sidebar-nav">
            <NavLink
              to="/"
              end
              onClick={closeMobile}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <span className="nav-link-left">
                <LayoutDashboard size={16} strokeWidth={1.75} />
                Overview
              </span>
            </NavLink>

            <NavLink
              to="/vehicles"
              onClick={closeMobile}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <span className="nav-link-left">
                <Truck size={16} strokeWidth={1.75} />
                {isManager ? 'Fleet Vehicles' : 'Assigned Vehicles'}
              </span>
            </NavLink>

            <NavLink
              to="/service-records"
              onClick={closeMobile}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <span className="nav-link-left">
                <ClipboardList size={16} strokeWidth={1.75} />
                {isManager ? 'Service Records' : 'My Assignments'}
              </span>
            </NavLink>

            <NavLink
              to="/alerts"
              onClick={closeMobile}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <span className="nav-link-left">
                <AlertTriangle size={16} strokeWidth={1.75} />
                Overdue Alerts
              </span>
              {alertCount > 0 && <span className="nav-badge">{alertCount}</span>}
            </NavLink>

            {isManager && (
              <NavLink
                to="/odometer-import"
                onClick={closeMobile}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <span className="nav-link-left">
                  <FileSpreadsheet size={16} strokeWidth={1.75} />
                  Odometer CSV Import
                </span>
              </NavLink>
            )}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="user-card">
            <div className="user-name">{user?.name}</div>
            <div className="user-role">
              {user?.role === 'FLEET_MANAGER' ? 'Fleet Manager' : 'Technician'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={logout}
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="brand-mark">
            <div className="brand-square">MF</div>
            <span className="brand-title">Meridian Fleet</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={16} />
          </button>
        </header>

        <main className="page-container">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
