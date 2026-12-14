import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAuthToken, setAuthToken } from '../services/api';

const AuthContext = createContext(null);

export function normalizeUserRole(role) {
  if (!role) return 'employee';
  if (role === 'hr_admin') return 'hr';
  if (role === 'branch_manager') return 'manager';
  if (role === 'viewer') return 'employee';
  return role;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hasAdminUser, setHasAdminUser] = useState(true);

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const bootstrap = await api.getBootstrapStatus();
      setHasAdminUser(Boolean(bootstrap?.data?.hasAdminUser));

      const token = getAuthToken();
      if (token) {
        const me = await api.getMe();
        setUser(me.data);
      } else {
        setUser(null);
      }
    } catch {
      setAuthToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const login = async ({ identifier, password, rememberMe = false }) => {
    const res = await api.login({ identifier, password, rememberMe });
    setAuthToken(res.data.token);
    setUser(res.data.user);
    setHasAdminUser(true);
    return res.data.user;
  };

  const setupInitialAdmin = async ({ name, email, password, username }) => {
    const res = await api.register({ name, email, password, username });
    setAuthToken(res.data.token);
    setUser(res.data.user);
    setHasAdminUser(true);
    return res.data.user;
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore logout error
    }
    setAuthToken(null);
    setUser(null);
  };

  const role = normalizeUserRole(user?.role);
  const isSuperAdmin = role === 'super_admin';
  const isManagement = role === 'super_admin' || role === 'ceo' || role === 'manager';
  const isHrOrManagement = isManagement || role === 'hr';
  const isItSupportAgent = Boolean(user?.isItSupportAgent);
  const canManageItHelpdesk = Boolean(isHrOrManagement || isItSupportAgent || user?.canManageItHelpdesk);
  const isHrSupportAgent = Boolean(user?.isHrSupportAgent);
  const canManageHrHelpdesk = Boolean(isHrOrManagement || isHrSupportAgent || user?.canManageHrHelpdesk);
  const directReportIds = user?.directReportIds || [];
  const directReports = user?.directReports || [];
  const directReportCount = Number(user?.directReportCount || directReportIds.length || 0);
  const isReportingManager = Boolean(user?.isReportingManager || directReportIds.length > 0);
  const hasPermission = (perm) => (user?.permissions || []).includes(perm);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        isSuperAdmin,
        isManagement,
        isHrOrManagement,
        isItSupportAgent,
        canManageItHelpdesk,
        isHrSupportAgent,
        canManageHrHelpdesk,
        isReportingManager,
        directReportIds,
        directReports,
        directReportCount,
        hasPermission,
        loading,
        hasAdminUser,
        login,
        setupInitialAdmin,
        logout,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
