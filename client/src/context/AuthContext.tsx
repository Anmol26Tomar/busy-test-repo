import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api';
import type { User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  alertCount: number;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshAlertsCount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [alertCount, setAlertCount] = useState(0);

  const refreshAlertsCount = useCallback(async () => {
    if (!getToken()) {
      setAlertCount(0);
      return;
    }
    try {
      const data = await apiFetch<{ count: number }>('/alerts');
      setAlertCount(data.count);
    } catch {
      // ignore badge fetch errors
    }
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiFetch<{ user: User }>('/auth/me')
      .then((res) => {
        setUser(res.user);
        return refreshAlertsCount();
      })
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [refreshAlertsCount]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(res.token);
    setUser(res.user);
    await refreshAlertsCount();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setAlertCount(0);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, alertCount, login, logout, refreshAlertsCount }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
