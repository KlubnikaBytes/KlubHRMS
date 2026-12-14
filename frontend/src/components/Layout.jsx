import React, { useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Radio,
  Users,
  Cpu,
  History,
  LogOut,
  Menu,
  X,
  FlaskConical,
  Fingerprint,
  CalendarDays,
  CalendarCheck2,
  Receipt,
  FileText,
  CreditCard,
  Headphones,
  LifeBuoy,
  TrendingUp,
  UserMinus,
  FolderLock,
  BarChart3,
  Bell,
  BookOpen,
  ShieldCheck,
  UserCircle,
  Settings,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api } from '../services/api';
import KlubnikaLogo from './KlubnikaLogo';

const PAGE_TITLES = {
  '/': 'KlubHRMS — a Klubnika Bytes (KB) Product',
  '/live': 'Attendance Management',
  '/employees': 'Employees & Onboarding',
  '/devices': 'TeamOffice Z900 Devices',
  '/history': 'Biometric Attendance History',
  '/leave': 'Leave Management',
  '/comp-off': 'Comp-Off Management',
  '/reimbursement': 'Reimbursement Management',
  '/payroll': 'Payroll & Payslips',
  '/it-helpdesk': 'IT Helpdesk',
  '/hr-helpdesk': 'HR Helpdesk',
  '/pip': 'PIP Dashboard (Performance Improvement)',
  '/resignation': 'Resignation & Exit Lifecycle',
  '/documents': 'Employee Documents',
  '/policies': 'Company Policies',
  '/calendar': 'Yearly Company Calendar',
  '/reports': 'HRMS Reports & Exports',
  '/notifications': 'Notifications',
  '/hr-management': 'HR & Access Management',
  '/settings': 'Company Settings & Audit Logs',
  '/profile/me': 'My Profile',
};

export default function Layout({ children, includeTestData, setIncludeTestData, systemHealth }) {
  const {
    user,
    role,
    isSuperAdmin,
    isManagement,
    isHrOrManagement,
    isReportingManager,
    canManageItHelpdesk,
    canManageHrHelpdesk,
    logout,
  } = useAuth();
  const { connectionState, notifications, unreadCount, refreshNotifications } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const navItems = useMemo(() => {
    if (isManagement) {
      const items = [
        { to: '/', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/employees', label: 'Employees', icon: Users },
        { to: '/live', label: 'Attendance', icon: Radio },
        { to: '/devices', label: 'Z900 Devices', icon: Cpu },
        { to: '/leave', label: 'Leave & Comp-Off', icon: CalendarDays },
        { to: '/calendar', label: 'Company Calendar', icon: FileText },
        { to: '/payroll', label: 'Payroll & Payslips', icon: CreditCard },
        { to: '/reimbursement', label: 'Reimbursement', icon: Receipt },
        { to: '/pip', label: 'PIP Dashboard', icon: TrendingUp },
        { to: '/resignation', label: 'Resignation Management', icon: UserMinus },
        { to: '/documents', label: 'Documents', icon: FolderLock },
        { to: '/policies', label: 'Policies', icon: BookOpen },
        { to: '/reports', label: 'Reports', icon: BarChart3 },
        { to: '/hr-management', label: 'HR Management', icon: ShieldCheck },
        { to: '/it-helpdesk', label: 'IT Helpdesk', icon: Headphones },
        { to: '/hr-helpdesk', label: 'HR Helpdesk', icon: LifeBuoy },
        { to: '/notifications', label: 'Notifications', icon: Bell },
      ];
      if (isSuperAdmin) {
        items.push({ to: '/settings', label: 'Settings', icon: Settings });
      }
      return items;
    }

    if (role === 'hr') {
      return [
        { to: '/', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/employees', label: 'Employees', icon: Users },
        { to: '/live', label: 'Attendance', icon: Radio },
        { to: '/devices', label: 'Z900 Devices', icon: Cpu },
        { to: '/leave', label: 'Leave & Comp-Off', icon: CalendarDays },
        { to: '/calendar', label: 'Company Calendar', icon: FileText },
        { to: '/payroll', label: 'Payroll & Payslips', icon: CreditCard },
        { to: '/reimbursement', label: 'Reimbursement', icon: Receipt },
        { to: '/pip', label: 'PIP Dashboard', icon: TrendingUp },
        { to: '/resignation', label: 'Resignation Management', icon: UserMinus },
        { to: '/documents', label: 'Documents', icon: FolderLock },
        { to: '/policies', label: 'Policies', icon: BookOpen },
        { to: '/reports', label: 'Reports', icon: BarChart3 },
        { to: '/hr-management', label: 'Access & Email Logs', icon: ShieldCheck },
        { to: '/it-helpdesk', label: 'IT Helpdesk', icon: Headphones },
        { to: '/hr-helpdesk', label: 'HR Helpdesk Dashboard', icon: LifeBuoy },
        { to: '/notifications', label: 'Notifications', icon: Bell },
        { to: '/profile/me', label: 'Profile', icon: UserCircle },
      ];
    }

    if (isReportingManager) {
      return [
        { to: '/', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/live', label: 'My Attendance', icon: Radio },
        { to: '/leave', label: 'Leave & Comp-Off', icon: CalendarDays },
        { to: '/calendar', label: 'Company Calendar', icon: FileText },
        { to: '/payroll', label: 'My Payslips', icon: CreditCard },
        { to: '/reimbursement', label: 'Reimbursement', icon: Receipt },
        { to: '/pip', label: 'PIP Dashboard', icon: TrendingUp },
        { to: '/resignation', label: 'Resignation', icon: UserMinus },
        { to: '/documents', label: 'My Documents', icon: FolderLock },
        { to: '/policies', label: 'Company Policies', icon: BookOpen },
        { to: '/it-helpdesk', label: canManageItHelpdesk ? 'IT Helpdesk Dashboard' : 'IT Support', icon: Headphones },
        { to: '/hr-helpdesk', label: canManageHrHelpdesk ? 'HR Helpdesk Dashboard' : 'HR Support', icon: LifeBuoy },
        { to: '/notifications', label: 'Notifications', icon: Bell },
        { to: '/profile/me', label: 'My Profile', icon: UserCircle },
      ];
    }

    return [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/live', label: 'My Attendance', icon: Radio },
      { to: '/leave', label: 'Apply for Leave', icon: CalendarDays },
      { to: '/comp-off', label: 'Comp-Off', icon: CalendarCheck2 },
      { to: '/calendar', label: 'Company Calendar', icon: FileText },
      { to: '/payroll', label: 'My Payslips', icon: CreditCard },
      { to: '/reimbursement', label: 'Reimbursement', icon: Receipt },
      { to: '/pip', label: 'PIP Dashboard', icon: TrendingUp },
      { to: '/resignation', label: 'Resignation', icon: UserMinus },
      { to: '/documents', label: 'My Documents', icon: FolderLock },
      { to: '/policies', label: 'Company Policies', icon: BookOpen },
      { to: '/it-helpdesk', label: canManageItHelpdesk ? 'IT Helpdesk Dashboard' : 'IT Support', icon: Headphones },
      { to: '/hr-helpdesk', label: canManageHrHelpdesk ? 'HR Helpdesk Dashboard' : 'HR Support', icon: LifeBuoy },
      { to: '/notifications', label: 'Notifications', icon: Bell },
      { to: '/profile/me', label: 'My Profile', icon: UserCircle },
    ];
  }, [role, isManagement, isSuperAdmin, isReportingManager, canManageItHelpdesk, canManageHrHelpdesk]);

  const pageTitle =
    location.pathname === '/leave' && (isManagement || isReportingManager)
      ? 'Leave & Comp-Off Management'
      : PAGE_TITLES[location.pathname] ||
        (location.pathname.startsWith('/profile/') ? 'Employee Profile' : 'KlubHRMS — a Klubnika Bytes (KB) Product');
  const protocolState = systemHealth?.deviceIntegration?.protocol || 'unconfigured';
  const protocolReady = Boolean(systemHealth?.deviceIntegration?.ready);

  const socketBadge =
    connectionState === 'connected' ? (
      <span className="pill pill-success" title="Live Socket Connected">
        <span className="pulse-dot" /> <span className="hide-on-mobile">Live Socket</span>
      </span>
    ) : connectionState === 'connecting' ? (
      <span className="pill pill-warning" title="Socket Connecting">
        <span className="hide-on-mobile">Connecting...</span>
        <span className="show-on-mobile">...</span>
      </span>
    ) : (
      <span className="pill pill-danger" title="Socket Offline">
        <span className="hide-on-mobile">Socket Offline</span>
        <span className="show-on-mobile">Offline</span>
      </span>
    );

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      refreshNotifications();
    } catch {
      // ignore
    }
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <KlubnikaLogo size={42} />
          <div className="brand-text-wrap">
            <div className="brand-title">KlubHRMS</div>
            <div className="brand-subtitle">
              <span>a</span>
              <span className="brand-kb-highlight">Klubnika Bytes (KB)</span>
              <span>product</span>
            </div>
          </div>
        </div>

        <nav className="sidebar-nav" style={{ overflowY: 'auto' }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div>Signed in as</div>
          <strong>{user?.name}</strong>
          <div style={{ marginTop: 2, textTransform: 'uppercase', fontSize: 11 }}>
            {role.replace('_', ' ')} {user?.employeeId ? `• ${user.employeeId}` : ''}
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle navigation"
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <h1 className="page-title">{pageTitle}</h1>
          </div>

          <div className="topbar-actions">
            {isHrOrManagement && systemHealth?.simulatorAvailable && (
              <button
                type="button"
                className={`toggle-chip hide-on-mobile ${includeTestData ? 'active' : ''}`}
                onClick={() => setIncludeTestData((v) => !v)}
                title="Toggle simulated TEST DATA visibility"
              >
                <FlaskConical size={14} />
                {includeTestData ? 'Showing TEST DATA' : 'Live Records Only'}
              </button>
            )}

            {isHrOrManagement && (
              <span
                className={`pill hide-on-mobile ${protocolReady ? 'pill-info' : 'pill-warning'}`}
                title={`Z900 Protocol: ${protocolState}`}
              >
                Z900: {protocolState}
              </span>
            )}

            {socketBadge}

            <div className="notif-wrapper">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
              >
                <Bell size={15} />
                {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
              </button>

              {notifOpen && (
                <div className="notif-dropdown">
                  <div
                    style={{
                      padding: '10px 14px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>Notifications</strong>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleMarkAllRead}
                      >
                        Mark all read
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/notifications');
                        }}
                      >
                        All
                      </button>
                    </div>
                  </div>
                  {notifications.length === 0 ? (
                    <div style={{ padding: 18, fontSize: 13, color: 'var(--kb-text-muted)', textAlign: 'center' }}>
                      No notifications yet.
                    </div>
                  ) : (
                    notifications.slice(0, 8).map((n) => (
                      <div
                        key={n._id}
                        style={{
                          padding: '10px 14px',
                          borderBottom: '1px solid var(--kb-cream-deep)',
                          background: n.isRead ? 'var(--kb-white)' : 'var(--kb-strawberry-tint)',
                          cursor: 'pointer',
                        }}
                        onClick={async () => {
                          setNotifOpen(false);
                          if (!n.isRead) {
                            await api.markNotificationRead(n._id).catch(() => {});
                            refreshNotifications();
                          }
                          if (n.relatedRoute) navigate(n.relatedRoute);
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--kb-cocoa)' }}>{n.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', marginTop: 2 }}>{n.message}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            <button type="button" className="btn btn-secondary btn-sm" onClick={logout} title="Sign Out">
              <LogOut size={14} /> <span className="hide-on-mobile">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
