import React, { useCallback, useEffect, useState } from 'react';
import { Clock, CheckCircle2, ChevronDown, ChevronUp, XCircle, Send } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';
import LiveAttendancePage from './LiveAttendancePage';
import HistoryPage from './HistoryPage';
import DevicesPage from './DevicesPage';

export default function AttendanceHubPage({ includeTestData, setIncludeTestData, systemHealth }) {
  const { role, isHrOrManagement } = useAuth();
  const { subscribe } = useSocket();
  const { addToast } = useToast();
  const [tab, setTab] = useState(isHrOrManagement ? 'live' : 'my');

  // Daily summary (HR/Management)
  const [summaryDate, setSummaryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dailyRows, setDailyRows] = useState([]);
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [expandedEmpId, setExpandedEmpId] = useState(null);

  // Employee My Attendance
  const [mySummary, setMySummary] = useState(null);
  const [myMonth, setMyMonth] = useState(new Date().getMonth() + 1);
  const [myYear, setMyYear] = useState(new Date().getFullYear());

  // Regularization requests
  const [regularizations, setRegularizations] = useState([]);
  const [regForm, setRegForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    requestType: 'MISSING_PUNCH',
    requestedInTime: '10:00',
    requestedOutTime: '18:00',
    reason: '',
  });

  const loadDailySummary = useCallback(async () => {
    if (!isHrOrManagement) return;
    try {
      const res = await api.getDailyAttendanceSummary({
        date: summaryDate,
        department: deptFilter,
        status: statusFilter,
        includeTestData: includeTestData ? 'true' : 'false',
      });
      setDailyRows(res.data || []);
    } catch (err) {
      addToast({ variant: 'error', title: 'Attendance Summary Error', message: err.message });
    }
  }, [isHrOrManagement, summaryDate, deptFilter, statusFilter, includeTestData, addToast]);

  const loadMyAttendance = useCallback(async () => {
    try {
      const res = await api.getMyAttendanceSummary({
        month: myMonth,
        year: myYear,
      });
      setMySummary(res.data);
    } catch {
      // handled if employee has no employeeId linked
    }
  }, [myMonth, myYear]);

  const loadRegularizations = useCallback(async () => {
    try {
      const res = await api.listRegularizations();
      setRegularizations(res.data || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (tab === 'daily') loadDailySummary();
    if (tab === 'my') loadMyAttendance();
    if (tab === 'regularizations' || tab === 'my') loadRegularizations();
  }, [tab, loadDailySummary, loadMyAttendance, loadRegularizations]);

  useEffect(() => {
    return subscribe((event) => {
      if (event === 'attendance:new-punch' || event === 'attendance:sync') {
        if (role === 'employee') loadMyAttendance();
        if (tab === 'daily') loadDailySummary();
      }
    });
  }, [role, tab, subscribe, loadMyAttendance, loadDailySummary]);

  const handleSubmitRegularization = async (e) => {
    e.preventDefault();
    try {
      await api.createRegularization(regForm);
      addToast({ variant: 'live', title: 'Submitted', message: 'Regularization request submitted.' });
      setRegForm((p) => ({ ...p, reason: '' }));
      loadRegularizations();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const handleDecideRegularization = async (id, decision) => {
    try {
      await api.decideRegularization(id, { decision });
      addToast({ variant: 'live', title: `Request ${decision}`, message: `Regularization marked ${decision}.` });
      loadRegularizations();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  if (role === 'employee') {
    const today = mySummary?.today || {};
    const monthly = mySummary?.monthly || {};
    const dailyRecords = mySummary?.dailyRecords || [];

    return (
      <div>
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-top"><span>Today&apos;s Floor Time</span><Clock size={16} /></div>
            <div className="kpi-value" style={{ fontSize: 22 }}>{today.floorHoursFormatted || '0h 0m'}</div>
            <div className="kpi-sub">
              {today.currentlyOnFloor
                ? 'On Floor Now'
                : today.floorState === 'CHECKED_OUT'
                ? 'Checked Out'
                : 'Not Checked In'}
              {' • '}First IN: {today.firstInDisplay || '--'}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top"><span>Present Days</span></div>
            <div className="kpi-value" style={{ color: 'var(--kb-success)' }}>{monthly.presentDays ?? 0}</div>
            <div className="kpi-sub">Expected Work Days: {monthly.expectedWorkDays ?? 0}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top"><span>Absent Days</span></div>
            <div className="kpi-value" style={{ color: 'var(--kb-danger)' }}>{monthly.absentDays ?? 0}</div>
            <div className="kpi-sub">Missing Punch Days: {monthly.missingPunchDays ?? 0}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top"><span>Monthly Time on Floor</span></div>
            <div className="kpi-value" style={{ fontSize: 22 }}>{monthly.totalWorkingHoursFormatted || '0h 0m'}</div>
            <div className="kpi-sub">Paired IN/OUT floor hours</div>
          </div>
        </div>

        <div className="two-col-grid" style={{ marginBottom: 18 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">My Monthly Attendance</h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <select className="select" value={myMonth} onChange={(e) => setMyMonth(Number(e.target.value))}>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={m}>Month {m}</option>
                  ))}
                </select>
                <input className="input" style={{ width: 90 }} type="number" value={myYear} onChange={(e) => setMyYear(Number(e.target.value))} />
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>First IN</th><th>Last OUT</th><th>Time on Floor</th><th>Outside / Break</th><th>Z900 Punches</th><th>Status</th></tr></thead>
                <tbody>
                  {dailyRecords.length === 0 ? (
                    <tr><td colSpan={7} className="empty-state">No punches found for this month.</td></tr>
                  ) : (
                    dailyRecords.map((r) => (
                      <tr key={r.date}>
                        <td><strong>{r.date}</strong></td>
                        <td>{r.firstInDisplay}</td>
                        <td>{r.lastOutDisplay}</td>
                        <td>
                          <strong>{r.floorHoursFormatted || r.workingHoursFormatted}</strong>
                          {r.currentlyOnFloor && (
                            <div style={{ fontSize: 11, color: 'var(--kb-success)', fontWeight: 600 }}>On Floor Now</div>
                          )}
                        </td>
                        <td style={{ color: 'var(--kb-text-muted)' }}>{r.outsideHoursFormatted || '0h 0m'}</td>
                        <td style={{ fontSize: 12 }}>
                          {(r.punches || []).map((p) => (
                            <span key={p._id} className="pill pill-info" style={{ marginRight: 4, marginBottom: 4, fontSize: 11, padding: '2px 7px' }}>
                              {p.punchTime} ({p.verificationMethod})
                            </span>
                          ))}
                        </td>
                        <td><span className={`pill ${r.status === 'PRESENT' ? 'pill-success' : 'pill-warning'}`}>{r.status}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Request Attendance Regularization</h3></div>
            <div className="card-body">
              <form onSubmit={handleSubmitRegularization} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="form-grid">
                  <div className="form-field">
                    <label>Date</label>
                    <input className="input" type="date" required value={regForm.date} onChange={(e) => setRegForm((p) => ({ ...p, date: e.target.value }))} />
                  </div>
                  <div className="form-field">
                    <label>Type</label>
                    <select className="select" value={regForm.requestType} onChange={(e) => setRegForm((p) => ({ ...p, requestType: e.target.value }))}>
                      <option value="MISSING_PUNCH">Missing Punch</option>
                      <option value="LATE_ARRIVAL">Late Arrival</option>
                      <option value="EARLY_DEPARTURE">Early Departure</option>
                      <option value="WORK_FROM_HOME">Work From Home</option>
                      <option value="ON_DUTY">On Duty</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Requested IN</label>
                    <input className="input" type="time" value={regForm.requestedInTime} onChange={(e) => setRegForm((p) => ({ ...p, requestedInTime: e.target.value }))} />
                  </div>
                  <div className="form-field">
                    <label>Requested OUT</label>
                    <input className="input" type="time" value={regForm.requestedOutTime} onChange={(e) => setRegForm((p) => ({ ...p, requestedOutTime: e.target.value }))} />
                  </div>
                </div>
                <div className="form-field">
                  <label>Reason</label>
                  <textarea className="input" rows={2} required value={regForm.reason} onChange={(e) => setRegForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Explain why regularization is needed..." />
                </div>
                <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
                  <Send size={14} /> Submit Regularization
                </button>
              </form>

              <hr style={{ border: 'none', borderTop: '1px solid var(--kb-sand)', margin: '14px 0' }} />
              <strong style={{ fontSize: 13 }}>My Regularization Requests</strong>
              {regularizations.map((r) => (
                <div key={r._id} style={{ padding: '6px 0', borderBottom: '1px solid var(--kb-cream-deep)', fontSize: 12.5, display: 'flex', justifyContent: 'space-between' }}>
                  <span>{r.date} • {r.requestType}</span>
                  <span className={`pill ${r.status === 'APPROVED' ? 'pill-success' : r.status === 'REJECTED' ? 'pill-danger' : 'pill-warning'}`}>{r.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="tabs-bar">
        <button type="button" className={`tab-btn ${tab === 'live' ? 'active' : ''}`} onClick={() => setTab('live')}>
          Live Z900 Biometric Feed
        </button>
        <button type="button" className={`tab-btn ${tab === 'daily' ? 'active' : ''}`} onClick={() => setTab('daily')}>
          Daily Floor Time Summary
        </button>
        <button type="button" className={`tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          Punch History &amp; CSV
        </button>
        <button type="button" className={`tab-btn ${tab === 'regularizations' ? 'active' : ''}`} onClick={() => setTab('regularizations')}>
          Regularization Requests
        </button>
        <button type="button" className={`tab-btn ${tab === 'devices' ? 'active' : ''}`} onClick={() => setTab('devices')}>
          Z900 Terminals
        </button>
      </div>

      {tab === 'live' && (
        <LiveAttendancePage
          includeTestData={includeTestData}
          setIncludeTestData={setIncludeTestData}
          systemHealth={systemHealth}
        />
      )}

      {tab === 'history' && <HistoryPage includeTestData={includeTestData} />}

      {tab === 'devices' && <DevicesPage />}

      {tab === 'daily' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Company-Wide Daily Attendance Summary</h3>
            <div className="filters-bar" style={{ marginBottom: 0 }}>
              <input className="input" type="date" value={summaryDate} onChange={(e) => setSummaryDate(e.target.value)} />
              <input className="input" placeholder="Department..." value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} />
              <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Status</option>
                <option value="PRESENT">PRESENT</option>
                <option value="MISSING_PUNCH">MISSING_PUNCH</option>
                <option value="ABSENT">ABSENT</option>
              </select>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Employee</th><th>Dept / Designation</th><th>First IN</th><th>Last OUT</th><th>Punches</th><th>Time on Floor</th><th>Outside / Break</th><th>Floor Status</th><th>Status</th></tr>
              </thead>
              <tbody>
                {dailyRows.length === 0 ? (
                  <tr><td colSpan={9} className="empty-state">No records matching filter.</td></tr>
                ) : (
                  dailyRows.map((r) => {
                    const isExpanded = expandedEmpId === r.employeeId;
                    const hasSessions = (r.sessions || []).length > 0;
                    return (
                      <React.Fragment key={r.employeeId}>
                        <tr>
                          <td><strong>{r.employeeName}</strong><div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{r.employeeId}</div></td>
                          <td>{r.department} • {r.designation}</td>
                          <td>{r.firstInDisplay}</td>
                          <td>{r.lastOutDisplay}</td>
                          <td>
                            {hasSessions ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: '2px 8px', fontSize: 11.5 }}
                                onClick={() => setExpandedEmpId(isExpanded ? null : r.employeeId)}
                                title="View IN/OUT floor intervals"
                              >
                                {r.totalPunches} {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                            ) : (
                              r.totalPunches
                            )}
                          </td>
                          <td><strong>{r.floorHoursFormatted || r.workingHoursFormatted}</strong></td>
                          <td style={{ color: 'var(--kb-text-muted)' }}>{r.outsideHoursFormatted || '0h 0m'}</td>
                          <td>
                            {r.floorState === 'ON_FLOOR' ? (
                              <span className="pill pill-success">On Floor Now</span>
                            ) : r.floorState === 'CHECKED_OUT' ? (
                              <span className="pill pill-info">Outside / Checked Out</span>
                            ) : (
                              <span className="pill pill-neutral">--</span>
                            )}
                          </td>
                          <td><span className={`pill ${r.status === 'PRESENT' ? 'pill-success' : r.status === 'ABSENT' ? 'pill-danger' : 'pill-warning'}`}>{r.status}</span></td>
                        </tr>
                        {isExpanded && hasSessions && (
                          <tr style={{ background: 'var(--kb-cream-deep)' }}>
                            <td colSpan={9} style={{ padding: '10px 16px' }}>
                              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--kb-text)' }}>
                                Paired Floor Sessions ({r.sessions.length}) — Net Time on Floor: {r.floorHoursFormatted}
                              </div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {r.sessions.map((s, idx) => (
                                  <span
                                    key={`${r.employeeId}-sess-${idx}`}
                                    className={`pill ${s.isLive ? 'pill-success' : 'pill-info'}`}
                                    style={{ fontSize: 11.5, padding: '4px 9px' }}
                                  >
                                    #{idx + 1}: {s.inTimeDisplay} → {s.outTimeDisplay} ({s.durationFormatted})
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'regularizations' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Attendance Regularization Approvals</h3></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Employee</th><th>Date</th><th>Type</th><th>Requested IN/OUT</th><th>Reason</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {regularizations.length === 0 ? (
                  <tr><td colSpan={7} className="empty-state">No regularization requests yet.</td></tr>
                ) : (
                  regularizations.map((r) => (
                    <tr key={r._id}>
                      <td><strong>{r.employeeName}</strong><div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{r.employeeId}</div></td>
                      <td>{r.date}</td>
                      <td>{r.requestType}</td>
                      <td>{r.requestedInTime || '--'} / {r.requestedOutTime || '--'}</td>
                      <td>{r.reason}</td>
                      <td><span className={`pill ${r.status === 'APPROVED' ? 'pill-success' : r.status === 'REJECTED' ? 'pill-danger' : 'pill-warning'}`}>{r.status}</span></td>
                      <td>
                        {r.status === 'PENDING' ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDecideRegularization(r._id, 'APPROVED')}>
                              <CheckCircle2 size={13} /> Approve
                            </button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDecideRegularization(r._id, 'REJECTED')}>
                              <XCircle size={13} /> Reject
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>By {r.reviewedByName}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
