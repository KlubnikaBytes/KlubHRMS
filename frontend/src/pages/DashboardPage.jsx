import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  UserCheck,
  UserX,
  Wifi,
  WifiOff,
  CalendarDays,
  Headphones,
  UserMinus,
  CreditCard,
  RefreshCw,
  Clock,
  FileText,
  ShieldCheck,
  AlertOctagon,
  TrendingUp,
  Cake,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { DataSourceBadge, DeviceStatusBadge, PunchTypeBadge } from '../components/StatusBadge';

const ALERT_LABELS = {
  MORNING_0955: '9:55 AM Morning Punch Reminder',
  MORNING_1001: '10:01 AM Missing Morning Punch Alert',
  LUNCH_END_1335: '1:35 PM Lunch Over – Post-Lunch Punch Missing',
  OUTSIDE_15M: '15+ Min Outside Office Reminder (Excl. Lunch)',
  OUTSIDE_20M: '20+ Min Outside Office Alert (Excl. Lunch)',
  EVENING_OUT_1755: '5:55 PM Evening Punch-Out Reminder',
  EVENING_MISSED_1805: '6:05 PM Missed Punch Alert',
};

function PersonalAttendanceSection({ att, alerts = [], onRefresh }) {
  if (!att) return null;
  const todayAtt = att.today || {};
  const monthly = att.monthly || {};
  const punches = todayAtt.punches || [];
  const sessions = todayAtt.sessions || [];
  const recentDays = [...(att.dailyRecords || [])].reverse().slice(0, 10);

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 className="card-title">
            <Clock size={16} /> My Personal Attendance ({todayAtt.date || 'Today'})
          </h3>
          {todayAtt.floorState === 'ON_FLOOR' && (
            <span className="pill pill-success">On Floor • Punched IN</span>
          )}
          {todayAtt.floorState === 'CHECKED_OUT' && (
            <span className="pill pill-warning">
              Checked Out • {todayAtt.liveOutsideMinutesExclLunch ?? 0}m outside (excl. lunch)
            </span>
          )}
          {(!todayAtt.floorState || todayAtt.floorState === 'ABSENT') && (
            <span className="pill pill-danger">No Punch Yet Today</span>
          )}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="card-body">
        {alerts.length > 0 && (
          <div className="banner banner-warning" style={{ marginBottom: 14, flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>Today&apos;s Attendance Alerts ({alerts.length})</div>
            {alerts.map((a) => (
              <div key={a._id || a.dedupKey} style={{ fontSize: 12.5 }}>
                • <strong>{ALERT_LABELS[a.alertType] || a.alertType}</strong>
                {a.outsideMinutesExcludingLunch ? ` (${a.outsideMinutesExcludingLunch}m outside excl. lunch)` : ''} —{' '}
                {new Date(a.createdAt).toLocaleTimeString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                IST
              </div>
            ))}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
            gap: 10,
            marginBottom: 16,
          }}
        >
          <div style={{ background: 'var(--kb-cream)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>First IN Today</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--kb-cocoa)', marginTop: 2 }}>{todayAtt.firstInDisplay || '--'}</div>
          </div>
          <div style={{ background: 'var(--kb-cream)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Last OUT Today</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--kb-cocoa)', marginTop: 2 }}>{todayAtt.lastOutDisplay || '--'}</div>
          </div>
          <div style={{ background: 'var(--kb-cream)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Time on Floor Today</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--kb-qualified)', marginTop: 2 }}>{todayAtt.floorHoursFormatted || '0h 0m'}</div>
          </div>
          <div style={{ background: 'var(--kb-cream)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Month Total Floor Hrs</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--kb-cocoa)', marginTop: 2 }}>{monthly.totalWorkingHoursFormatted || '0h 0m'}</div>
          </div>
          <div style={{ background: 'var(--kb-cream)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Punches Today</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--kb-strawberry)', marginTop: 2 }}>{todayAtt.totalPunches ?? 0}</div>
          </div>
        </div>

        <div className="two-col-grid">
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: 'var(--kb-cocoa)' }}>
              Today&apos;s Punch-In / Punch-Out Log
            </div>
            <div className="table-wrap" style={{ marginBottom: 10 }}>
              <table>
                <thead>
                  <tr><th>Session</th><th>Punch IN</th><th>Punch OUT</th><th>Duration</th></tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr><td colSpan={4} className="empty-state">No biometric punch sessions today yet.</td></tr>
                  ) : (
                    sessions.map((s, idx) => (
                      <tr key={`${s.inTime}-${idx}`}>
                        <td>#{idx + 1}</td>
                        <td><strong>{s.inTimeDisplay}</strong></td>
                        <td>{s.isLive ? <span className="pill pill-success">Active on floor</span> : (s.outTimeDisplay || '--')}</td>
                        <td>{s.durationFormatted}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {punches.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--kb-text-muted)', fontWeight: 600 }}>Raw Z900 Punches:</span>
                {punches.map((tx) => (
                  <span key={tx._id} className="pill pill-info" style={{ fontSize: 11.5 }}>
                    {tx.punchTime} • {tx.punchType || 'PUNCH'} ({tx.verificationMethod || 'BIOMETRIC'})
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: 'var(--kb-cocoa)' }}>
              My Recent Daily Attendance Records
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>First IN</th><th>Last OUT</th><th>Floor</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {recentDays.length === 0 ? (
                    <tr><td colSpan={5} className="empty-state">No attendance records for this month yet.</td></tr>
                  ) : (
                    recentDays.map((day) => (
                      <tr key={day.date}>
                        <td><strong>{day.date}</strong></td>
                        <td>{day.firstInDisplay || '--'}</td>
                        <td>{day.lastOutDisplay || '--'}</td>
                        <td>{day.floorHoursFormatted || '0h 0m'}</td>
                        <td>
                          <span className={`pill ${day.status === 'MISSING_PUNCH' ? 'pill-warning' : 'pill-success'}`}>
                            {day.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage({ includeTestData }) {
  const { user, role, isSuperAdmin, isHrOrManagement, isReportingManager, directReports } = useAuth();
  const { subscribe } = useSocket();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      setError('');
      const res = await api.getRoleDashboard({
        includeTestData: includeTestData ? 'true' : 'false',
      });
      setData(res.data);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [includeTestData]);

  useEffect(() => {
    setLoading(true);
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    return subscribe((event) => {
      if (
        event === 'attendance:new-punch' ||
        event === 'device:status' ||
        event === 'attendance:sync' ||
        event === 'notification:new'
      ) {
        loadDashboard();
      }
    });
  }, [subscribe, loadDashboard]);

  if (loading && !data) {
    return (
      <div className="card">
        <div className="loading-state">Loading KlubHRMS (a Klubnika Bytes (KB) product) dashboard...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="banner banner-danger">
        <span>{error}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadDashboard}>
          Retry
        </button>
      </div>
    );
  }

  // Employee Dashboard
  if (role === 'employee') {
    const emp = data?.employee;
    const att = data?.attendanceSummary;
    const todayAtt = att?.today || {};
    const monthly = att?.monthly || {};
    const balances = data?.leaveBalances || [];
    const latestPayslip = data?.latestPayslip;
    const openTickets = data?.openTickets || [];
    const resignation = data?.resignation;
    const activePip = data?.activePip;
    const pipCount = data?.pipCount ?? 0;
    const events = data?.upcomingEvents || [];

    return (
      <div>
        {data?.myBirthdayToday && (
          <div
            className="banner"
            style={{
              marginBottom: 16,
              background: 'linear-gradient(90deg, var(--kb-strawberry-tint), var(--kb-cream))',
              borderColor: 'var(--kb-strawberry)',
              color: 'var(--kb-cocoa)',
            }}
          >
            <Cake size={18} color="var(--kb-strawberry)" style={{ flexShrink: 0 }} />
            <span>
              <strong>Happy Birthday, {emp?.employeeName || user?.name}!</strong> Wishing you a wonderful year ahead from everyone at <strong>Klubnika Bytes (KB)</strong>.
            </span>
          </div>
        )}

        {activePip && (
          <div className="banner banner-danger" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <AlertOctagon size={16} />
                PIP STATUS ACTIVE ({activePip.pipCode}) — Day {activePip.progress?.currentWorkingDay || 1} of {activePip.progress?.totalWorkingDays || activePip.workingDaysDuration} Working Days ({activePip.startDate} → {activePip.endDate})
              </div>
              <div style={{ fontSize: 12.5, marginTop: 4 }}>
                <strong>Why:</strong> [{activePip.reasonCategory}] {activePip.reasonSummary}
              </div>
              <div style={{ fontSize: 12.5, marginTop: 2 }}>
                <strong>How to Recover:</strong> {activePip.recoveryPlan}
              </div>
            </div>
            <Link to="/pip" className="btn btn-primary btn-sm">Open PIP Dashboard</Link>
          </div>
        )}

        <div className="card" style={{ marginBottom: 18 }}>
          <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 19 }}>Welcome back, {emp?.employeeName || user?.name}</h2>
                {activePip && <span className="pill pill-danger">ON PIP (PIP People)</span>}
              </div>
              <div style={{ color: 'var(--kb-text-muted)', fontSize: 13, marginTop: 4 }}>
                {emp?.employeeId} • {emp?.designation || 'Staff'} • {emp?.department || 'General'} • PIPs Received: {pipCount}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Link to="/leave" className="btn btn-primary btn-sm">Apply for Leave</Link>
              <Link to="/pip" className="btn btn-secondary btn-sm">PIP Dashboard</Link>
              <Link to="/it-helpdesk" className="btn btn-secondary btn-sm">Raise IT Ticket</Link>
              <Link to="/profile/me" className="btn btn-secondary btn-sm">My Profile</Link>
            </div>
          </div>
        </div>

        <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-top"><span>Today&apos;s Status</span><Clock size={16} color="var(--kb-strawberry)" /></div>
          <div className="kpi-value" style={{ fontSize: 22 }}>{todayAtt.status || 'ABSENT'}</div>
          <div className="kpi-sub">First IN: {todayAtt.firstInDisplay || '--'} • Last OUT: {todayAtt.lastOutDisplay || '--'}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top"><span>Monthly Attendance</span><UserCheck size={16} color="var(--kb-qualified)" /></div>
          <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>{monthly.presentDays ?? 0}</div>
          <div className="kpi-sub">Absent: {monthly.absentDays ?? 0} • Late: {monthly.lateDays ?? 0}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top"><span>Open IT Tickets</span><Headphones size={16} color="var(--kb-strawberry)" /></div>
          <div className="kpi-value">{openTickets.length}</div>
          <div className="kpi-sub"><Link to="/it-helpdesk" className="kb-link">Track tickets</Link></div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top"><span>Latest Payslip</span><CreditCard size={16} color="var(--kb-umber)" /></div>
          <div className="kpi-value" style={{ fontSize: 20, color: 'var(--kb-cocoa)' }}>
            {latestPayslip ? `₹${Number(latestPayslip.netSalary || 0).toLocaleString('en-IN')}` : '--'}
          </div>
          <div className="kpi-sub">
            {latestPayslip ? `${latestPayslip.month}/${latestPayslip.year}` : 'No payslip yet'}
          </div>
        </div>
        </div>

        <PersonalAttendanceSection
          att={att}
          alerts={data?.todayAttendanceAlerts || []}
          onRefresh={loadDashboard}
        />

        {isReportingManager && directReports.length > 0 && (
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <h3 className="card-title">
                <Users size={16} color="var(--kb-strawberry)" /> My Team — Direct Reports ({directReports.length})
              </h3>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Link to="/leave" className="btn btn-secondary btn-sm">Team Leaves</Link>
                <Link to="/leave?tab=comp-off" className="btn btn-secondary btn-sm">Team Comp-Off</Link>
                <Link to="/reimbursement" className="btn btn-secondary btn-sm">Team Reimbursements</Link>
                <Link to="/pip" className="btn btn-secondary btn-sm">Team PIP</Link>
                <Link to="/resignation" className="btn btn-secondary btn-sm">Team Resignations</Link>
              </div>
            </div>
            <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {directReports.map((dr) => (
                <div
                  key={dr.employeeId}
                  style={{
                    background: 'var(--kb-cream)',
                    border: '1px solid var(--kb-sand)',
                    borderRadius: 8,
                    padding: '8px 12px',
                    minWidth: 200,
                    fontSize: 12.5,
                  }}
                >
                  <strong>{dr.employeeName}</strong>
                  <div style={{ color: 'var(--kb-text-muted)', fontSize: 11.5 }}>
                    {dr.employeeId} • {dr.designation || dr.department}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="two-col-grid">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Leave Balances</h3>
              <Link to="/leave" className="btn btn-secondary btn-sm">View Leaves</Link>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Leave Type</th><th>Credited (1.17/mo)</th><th>Used</th><th>Pending</th><th>Leaves Left</th></tr></thead>
                <tbody>
                  {balances.length === 0 ? (
                    <tr><td colSpan={5} className="empty-state">No leave balances configured yet.</td></tr>
                  ) : (
                    balances.map((b) => (
                      <tr key={b._id}>
                        <td><strong>{b.leaveTypeName}</strong> ({b.leaveTypeCode})</td>
                        <td>{b.exempt ? 'Exempt' : Math.round((Number(b.allocated || 0) + Number.EPSILON) * 100) / 100}</td>
                        <td>{b.used}</td>
                        <td>{b.pending}</td>
                        <td><strong>{b.exempt ? 'Exempt' : Math.round((Math.max(0, b.allocated + (b.carriedForward || 0) - b.used - b.pending) + Number.EPSILON) * 100) / 100}</strong></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Upcoming Holidays &amp; Events</h3>
              <Link to="/calendar" className="btn btn-secondary btn-sm">Calendar</Link>
            </div>
            <div className="card-body">
              {events.length === 0 ? (
                <div className="empty-state">No upcoming company events.</div>
              ) : (
                events.map((ev) => (
                  <div key={ev._id} style={{ padding: '8px 0', borderBottom: '1px solid var(--kb-cream-deep)', display: 'flex', justifyContent: 'space-between' }}>
                    <div>
                      <strong>{ev.title}</strong>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{ev.eventType.replace(/_/g, ' ')}</div>
                    </div>
                    <span className="pill pill-info">{ev.startDate}</span>
                  </div>
                ))
              )}
              {resignation && (
                <div className="banner banner-warning" style={{ marginTop: 12, marginBottom: 0 }}>
                  <span>Active Resignation: <strong>{resignation.resignationCode}</strong> ({resignation.stage})</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Management (Super Admin, CEO == Manager) & HR Dashboard
  const m = data?.hrmsMetrics || {};
  const attOverview = data?.attendanceOverview || {};
  const summary = attOverview.summary || {};
  const devices = attOverview.devices || [];
  const recentPunches = attOverview.recentPunches || [];
  const timeline = attOverview.timeline || [];
  const maxTimelineCount = Math.max(1, ...timeline.map((b) => b.total || 0));
  const events = data?.upcomingEvents || [];
  const activities = data?.recentActivities || [];
  const activePipEmployees = data?.activePipEmployees || [];
  const myOwnActivePip = data?.activePip || null;
  const upcomingBirthdays = data?.upcomingBirthdays || [];

  return (
    <div>
      {data?.myBirthdayToday && (
        <div
          className="banner"
          style={{
            marginBottom: 16,
            background: 'linear-gradient(90deg, var(--kb-strawberry-tint), var(--kb-cream))',
            borderColor: 'var(--kb-strawberry)',
            color: 'var(--kb-cocoa)',
          }}
        >
          <Cake size={18} color="var(--kb-strawberry)" style={{ flexShrink: 0 }} />
          <span>
            <strong>Happy Birthday, {user?.name}!</strong> Wishing you a fantastic year ahead from everyone at <strong>Klubnika Bytes (KB)</strong>.
          </span>
        </div>
      )}

      {myOwnActivePip && (
        <div className="banner banner-danger" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
              <AlertOctagon size={16} />
              You Are Currently On PIP ({myOwnActivePip.pipCode}) — {myOwnActivePip.startDate} → {myOwnActivePip.endDate}
            </div>
            <div style={{ fontSize: 12.5, marginTop: 3 }}>
              <strong>Why:</strong> {myOwnActivePip.reasonSummary} • <strong>Recover:</strong> {myOwnActivePip.recoveryPlan}
            </div>
          </div>
          <Link to="/pip" className="btn btn-primary btn-sm">Open My PIP</Link>
        </div>
      )}

      {includeTestData && (
        <div className="banner banner-info">
          <span><strong>TEST DATA Mode Active:</strong> Simulated punches are included in attendance counts.</span>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card kpi-card-accent">
          <div className="kpi-top"><span>Total Employees</span><Users size={16} color="var(--kb-coral)" /></div>
          <div className="kpi-value">{m.totalEmployees ?? 0}</div>
          <div className="kpi-sub">
            {isSuperAdmin
              ? `CEOs: ${m.totalCeos ?? 0} • Managers: ${m.totalManagers ?? 0} • HR: ${m.totalHrStaff ?? 0}`
              : `New Joiners This Month: ${m.newJoiners ?? 0}`}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Today&apos;s Attendance</span><UserCheck size={16} color="var(--kb-success)" /></div>
          <div className="kpi-value" style={{ color: 'var(--kb-success)' }}>{m.presentToday ?? 0}</div>
          <div className="kpi-sub">Absent Today: {m.absentToday ?? 0}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Pending Leaves</span><CalendarDays size={16} color="var(--kb-warning)" /></div>
          <div className="kpi-value" style={{ color: 'var(--kb-warning)' }}>{m.pendingLeaves ?? 0}</div>
          <div className="kpi-sub">Approved This Month: {m.approvedLeavesThisMonth ?? 0}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Open IT Tickets</span><Headphones size={16} color="var(--kb-strawberry)" /></div>
          <div className="kpi-value">{m.openItTickets ?? 0}</div>
          <div className="kpi-sub"><Link to="/it-helpdesk" className="kb-link">Manage tickets</Link></div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Pending Resignations</span><UserMinus size={16} color="var(--kb-danger)" /></div>
          <div className="kpi-value" style={{ color: 'var(--kb-danger)' }}>{m.pendingResignations ?? 0}</div>
          <div className="kpi-sub"><Link to="/resignation" className="kb-link">Exit workflows</Link></div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>Z900 Biometric Status</span>
            {summary.connectedDevices > 0 ? <Wifi size={16} color="var(--kb-success)" /> : <WifiOff size={16} color="var(--kb-danger)" />}
          </div>
          <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>{summary.connectedDevices ?? 0} / {summary.totalDevices ?? 0}</div>
          <div className="kpi-sub">Online biometric terminals</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Pending Documents</span><FileText size={16} color="var(--kb-umber)" /></div>
          <div className="kpi-value">{m.pendingDocumentsCount ?? 0}</div>
          <div className="kpi-sub"><Link to="/documents" className="kb-link">Review documents</Link></div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top"><span>Active PIP People</span><TrendingUp size={16} color="var(--kb-danger)" /></div>
          <div className="kpi-value" style={{ color: (m.activePipCount ?? 0) > 0 ? 'var(--kb-danger)' : 'var(--kb-cocoa)' }}>{m.activePipCount ?? 0}</div>
          <div className="kpi-sub"><Link to="/pip" className="kb-link">Open PIP Dashboard</Link></div>
        </div>
      </div>

      {data?.myAttendanceSummary && (
        <PersonalAttendanceSection
          att={data.myAttendanceSummary}
          alerts={data?.todayAttendanceAlerts || []}
          onRefresh={loadDashboard}
        />
      )}

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-header">
          <h3 className="card-title">
            <Cake size={16} color="var(--kb-strawberry)" /> Birthdays Today &amp; Upcoming (Next 15 Days)
          </h3>
          <span className="pill pill-info">{upcomingBirthdays.length} upcoming</span>
        </div>
        <div className="card-body">
          {upcomingBirthdays.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--kb-text-muted)' }}>
              No employee birthdays in the next 15 days. (Birthdays appear automatically once Date of Birth is set on an employee&apos;s profile.)
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {upcomingBirthdays.map((b) => (
                <div
                  key={b.employeeId}
                  style={{
                    background: b.isToday ? 'var(--kb-strawberry-tint)' : 'var(--kb-cream)',
                    border: b.isToday ? '1.5px solid var(--kb-strawberry)' : '1px solid var(--kb-sand)',
                    borderRadius: 8,
                    padding: '9px 13px',
                    flex: '1 1 220px',
                    maxWidth: '100%',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong>{b.employeeName}</strong>
                    <span className={`pill ${b.isToday ? 'pill-danger' : 'pill-info'}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>
                      {b.isToday ? 'Today' : b.daysUntil === 1 ? 'Tomorrow' : `In ${b.daysUntil} days`}
                    </span>
                  </div>
                  <div style={{ color: 'var(--kb-text-muted)', fontSize: 11.5, marginTop: 3 }}>
                    {b.displayDate} • {b.designation || b.department} ({b.employeeId})
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {activePipEmployees.length > 0 && (
        <div className="card" style={{ marginBottom: 18, borderColor: 'var(--kb-danger-border)' }}>
          <div className="card-header">
            <h3 className="card-title" style={{ color: 'var(--kb-danger)' }}>
              <AlertOctagon size={16} /> Active PIP People ({activePipEmployees.length})
            </h3>
            <Link to="/pip" className="btn btn-primary btn-sm">Manage PIPs</Link>
          </div>
          <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {activePipEmployees.map((p) => (
              <Link
                key={p.pipCode}
                to="/pip"
                style={{
                  textDecoration: 'none',
                  color: 'var(--kb-text)',
                  background: 'var(--kb-danger-soft)',
                  border: '1px solid var(--kb-danger-border)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  fontSize: 12.5,
                  minWidth: 220,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong>{p.employeeName}</strong>
                  <span className="pill pill-danger" style={{ fontSize: 10, padding: '1px 6px' }}>ON PIP</span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                  {p.employeeId} • {p.department || '--'} • Day {p.progress?.currentWorkingDay || 1}/{p.progress?.totalWorkingDays || 5}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--kb-danger)', marginTop: 2 }}>{p.reasonCategory}</div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="two-col-grid" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Today&apos;s Live Biometric Timeline</h3>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadDashboard}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
          <div className="card-body">
            <div className="timeline-bars">
              {timeline.map((bucket) => (
                <div key={bucket.hour} className="timeline-col" title={`${bucket.hour}: ${bucket.total} punches`}>
                  <div
                    className="timeline-bar"
                    style={{
                      height: `${Math.max(4, Math.round((bucket.total / maxTimelineCount) * 100))}%`,
                      opacity: bucket.total > 0 ? 1 : 0.2,
                    }}
                  />
                  <span className="timeline-label">{bucket.hour.slice(0, 2)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Biometric Terminals &amp; Calendar</h3>
            <Link to="/devices" className="btn btn-secondary btn-sm">Devices</Link>
          </div>
          <div className="card-body">
            {devices.map((dev) => (
              <div key={dev.deviceId} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div>
                  <strong>{dev.deviceName}</strong>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{dev.ipAddress || dev.deviceId} • {dev.protocol}</div>
                </div>
                <DeviceStatusBadge status={dev.status} />
              </div>
            ))}
            <hr style={{ border: 'none', borderTop: '1px solid var(--kb-sand)', margin: '12px 0' }} />
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Upcoming Holidays / Events</div>
            {events.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--kb-text-muted)' }}>No upcoming events scheduled.</div>
            ) : (
              events.slice(0, 4).map((ev) => (
                <div key={ev._id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '4px 0' }}>
                  <span>{ev.title}</span>
                  <span className="pill pill-info">{ev.startDate}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="two-col-grid">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Live Biometric Punches</h3>
            <Link to="/live" className="btn btn-primary btn-sm">Open Live Feed</Link>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Employee</th><th>Time</th><th>Punch</th><th>Method</th><th>Source</th></tr>
              </thead>
              <tbody>
                {recentPunches.length === 0 ? (
                  <tr><td colSpan={5} className="empty-state">No punches recorded yet.</td></tr>
                ) : (
                  recentPunches.slice(0, 8).map((tx) => (
                    <tr key={tx._id}>
                      <td><strong>{tx.isMapped ? tx.employeeName : `Unmapped (${tx.deviceUserId})`}</strong></td>
                      <td>{tx.punchDate} {tx.punchTime}</td>
                      <td><PunchTypeBadge punchType={tx.punchType} /></td>
                      <td>{tx.verificationMethod}</td>
                      <td><DataSourceBadge isTestData={tx.isTestData} source={tx.source} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Organizational Activities</h3>
            {isHrOrManagement && <ShieldCheck size={16} color="var(--kb-strawberry)" />}
          </div>
          <div className="card-body">
            {activities.length === 0 ? (
              <div className="empty-state">No audit activities yet.</div>
            ) : (
              activities.slice(0, 8).map((a) => (
                <div key={a._id} style={{ padding: '7px 0', borderBottom: '1px solid var(--kb-cream-deep)', fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>{a.action}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                      {new Date(a.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                    {a.actorEmail || 'System'} • {a.resourceType} {a.resourceId ? `(${a.resourceId})` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
