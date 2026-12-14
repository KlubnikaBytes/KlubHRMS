import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { SocketProvider } from './context/SocketContext';
import { api } from './services/api';
import ErrorBoundary from './components/ErrorBoundary';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import AttendanceHubPage from './pages/AttendanceHubPage';
import EmployeesPage from './pages/EmployeesPage';
import EmployeeProfilePage from './pages/EmployeeProfilePage';
import DevicesPage from './pages/DevicesPage';
import HistoryPage from './pages/HistoryPage';
import LeavePage from './pages/LeavePage';
import CompOffPage from './pages/CompOffPage';
import ReimbursementPage from './pages/ReimbursementPage';
import PayrollPage from './pages/PayrollPage';
import ItHelpdeskPage from './pages/ItHelpdeskPage';
import HrHelpdeskPage from './pages/HrHelpdeskPage';
import PipPage from './pages/PipPage';
import ResignationPage from './pages/ResignationPage';
import DocumentsPage from './pages/DocumentsPage';
import PoliciesPage from './pages/PoliciesPage';
import CalendarPage from './pages/CalendarPage';
import ReportsPage from './pages/ReportsPage';
import HrManagementPage from './pages/HrManagementPage';
import NotificationsPage from './pages/NotificationsPage';

function RoleGuard({ allow, children }) {
  if (!allow) return <Navigate to="/" replace />;
  return children;
}

function ProtectedApp() {
  const { user, loading, isSuperAdmin, isManagement, isHrOrManagement } = useAuth();
  const [includeTestData, setIncludeTestData] = useState(false);
  const [systemHealth, setSystemHealth] = useState(null);

  useEffect(() => {
    api
      .getHealth()
      .then((res) => setSystemHealth(res.data))
      .catch(() => setSystemHealth(null));
  }, [user]);

  if (loading) {
    return (
      <div className="loading-state" style={{ marginTop: '15vh' }}>
        Initializing KlubHRMS Console...
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/reset-password" element={<LoginPage mode="reset" />} />
        <Route path="/activate-account" element={<LoginPage mode="activate" />} />
        <Route path="*" element={<LoginPage mode="login" />} />
      </Routes>
    );
  }

  return (
    <SocketProvider>
      <Layout
        includeTestData={includeTestData}
        setIncludeTestData={setIncludeTestData}
        systemHealth={systemHealth}
      >
        <Routes>
          <Route
            path="/"
            element={
              <DashboardPage
                includeTestData={includeTestData}
                systemHealth={systemHealth}
              />
            }
          />
          <Route
            path="/live"
            element={
              <AttendanceHubPage
                includeTestData={includeTestData}
                setIncludeTestData={setIncludeTestData}
                systemHealth={systemHealth}
              />
            }
          />
          <Route
            path="/employees"
            element={
              <RoleGuard allow={isHrOrManagement}>
                <EmployeesPage />
              </RoleGuard>
            }
          />
          <Route path="/profile/:id" element={<EmployeeProfilePage />} />
          <Route
            path="/devices"
            element={
              <RoleGuard allow={isHrOrManagement}>
                <DevicesPage />
              </RoleGuard>
            }
          />
          <Route
            path="/history"
            element={
              <RoleGuard allow={isHrOrManagement}>
                <HistoryPage includeTestData={includeTestData} />
              </RoleGuard>
            }
          />
          <Route path="/leave" element={<LeavePage />} />
          <Route path="/comp-off" element={<CompOffPage />} />
          <Route path="/reimbursement" element={<ReimbursementPage />} />
          <Route path="/payroll" element={<PayrollPage />} />
          <Route path="/it-helpdesk" element={<ItHelpdeskPage />} />
          <Route path="/hr-helpdesk" element={<HrHelpdeskPage />} />
          <Route path="/pip" element={<PipPage />} />
          <Route path="/resignation" element={<ResignationPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/policies" element={<PoliciesPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route
            path="/reports"
            element={
              <RoleGuard allow={isHrOrManagement}>
                <ReportsPage />
              </RoleGuard>
            }
          />
          <Route
            path="/hr-management"
            element={
              <RoleGuard allow={isHrOrManagement}>
                <HrManagementPage defaultTab="users" />
              </RoleGuard>
            }
          />
          <Route
            path="/settings"
            element={
              <RoleGuard allow={isSuperAdmin}>
                <HrManagementPage defaultTab="settings" />
              </RoleGuard>
            }
          />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </SocketProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <ProtectedApp />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
