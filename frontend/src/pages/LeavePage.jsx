import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus, CheckCircle2, Edit2, Info, Plus, Search, Settings2, Trash2, XCircle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';
import CompOffPage from './CompOffPage';

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export default function LeavePage() {
  const { user, role, isManagement, isHrOrManagement, isReportingManager } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const showTeamLeaveActions = isHrOrManagement || isReportingManager;
  const showMergedCompOff = isManagement || isReportingManager;
  const { addToast } = useToast();
  const initialTab = useMemo(() => {
    const t = searchParams.get('tab');
    if (t === 'comp-off' && (isManagement || isReportingManager)) return 'comp-off';
    if (t === 'balances' || t === 'types' || t === 'applications') return t;
    return 'applications';
  }, [searchParams, isManagement, isReportingManager]);
  const [tab, setTab] = useState(initialTab);
  const [pendingCompOffCount, setPendingCompOffCount] = useState(0);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleTabChange = (nextTab) => {
    setTab(nextTab);
    setSearchParams(nextTab === 'applications' ? {} : { tab: nextTab }, { replace: true });
  };
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [balances, setBalances] = useState([]);
  const [applications, setApplications] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balanceScope, setBalanceScope] = useState('all'); // all | self
  const [applyOpen, setApplyOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({ allocated: 0, carriedForward: 0 });
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({
    leaveTypeCode: 'ANNUAL',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    dayMode: 'FULL_DAY',
    reason: '',
    emergencyContact: '',
    employeeId: '',
  });
  const [newType, setNewType] = useState({ code: '', name: '', defaultAnnualQuota: 5, isPaid: true });
  const [editingType, setEditingType] = useState(null);
  const [editTypeForm, setEditTypeForm] = useState({ code: '', name: '', defaultAnnualQuota: 0, isPaid: true, allowHalfDay: true });

  const loadData = useCallback(async () => {
    try {
      const [typesRes, balRes, appRes] = await Promise.all([
        api.listLeaveTypes(),
        api.listLeaveBalances(),
        api.listLeaveApplications(),
      ]);
      const tList = typesRes.data || [];
      setLeaveTypes(tList);
      setBalances(balRes.data || []);
      setApplications(appRes.data || []);
      if (tList.length > 0) {
        setForm((prev) =>
          tList.some((t) => t.code === prev.leaveTypeCode)
            ? prev
            : { ...prev, leaveTypeCode: tList[0].code }
        );
      }
      if (isHrOrManagement) {
        const empRes = await api.listEmployees({ limit: 100 });
        setEmployees(empRes.data || []);
      }
      if (isManagement || isReportingManager) {
        const coRes = await api.listCompOffClaims({ status: 'Pending' });
        setPendingCompOffCount((coRes.data?.claims || []).length);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Leave Load Error', message: err.message });
    }
  }, [isHrOrManagement, isManagement, isReportingManager, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const myAnnualBalance = useMemo(
    () =>
      balances.find(
        (b) => b.employeeId === user?.employeeId && b.leaveTypeCode === 'ANNUAL'
      ) ||
      balances.find((b) => b.employeeId === user?.employeeId) ||
      null,
    [balances, user?.employeeId]
  );

  const filteredBalances = useMemo(() => {
    const q = balanceSearch.trim().toLowerCase();
    return balances.filter((b) => {
      if (balanceScope === 'self' && user?.employeeId && b.employeeId !== user.employeeId) {
        return false;
      }
      if (!q) return true;
      return (
        String(b.employeeName || '').toLowerCase().includes(q) ||
        String(b.employeeId || '').toLowerCase().includes(q) ||
        String(b.leaveTypeName || '').toLowerCase().includes(q) ||
        String(b.department || '').toLowerCase().includes(q)
      );
    });
  }, [balances, balanceSearch, balanceScope, user?.employeeId]);

  const handleApplyLeave = async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v) fd.append(k, v);
      });
      if (file) fd.append('supportingDocument', file);
      const res = await api.submitLeaveApplication(fd);
      const emailMsg = res.emailResult?.sent ? ' Email sent.' : '';
      addToast({ variant: 'live', title: 'Leave Applied', message: `Application ${res.data.applicationId} submitted.${emailMsg}` });
      setApplyOpen(false);
      setForm((p) => ({ ...p, reason: '' }));
      setFile(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Leave Error', message: err.message });
    }
  };

  const handleDecision = async (id, decision) => {
    const remarks = window.prompt(`Enter remarks for ${decision}:`, '') ?? '';
    try {
      await api.decideLeaveApplication(id, { decision, remarks });
      addToast({ variant: 'live', title: `Leave ${decision}`, message: `Application ${decision.toLowerCase()}.` });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Decision Failed', message: err.message });
    }
  };

  const handleWithdraw = async (id) => {
    if (!window.confirm('Withdraw this leave application and restore your balance?')) return;
    try {
      await api.withdrawLeaveApplication(id, { reason: 'Withdrawn by user' });
      addToast({ variant: 'info', title: 'Leave Withdrawn', message: 'Application cancelled and balance restored.' });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Withdraw Failed', message: err.message });
    }
  };

  const handleAddType = async (e) => {
    e.preventDefault();
    try {
      await api.createLeaveType(newType);
      addToast({ variant: 'live', title: 'Leave Type Added', message: `${newType.name} (${newType.code.toUpperCase()}) saved.` });
      setNewType({ code: '', name: '', defaultAnnualQuota: 5, isPaid: true });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const openEditType = (t) => {
    setEditingType(t);
    setEditTypeForm({
      code: t.code,
      name: t.name,
      defaultAnnualQuota: t.defaultAnnualQuota ?? 0,
      isPaid: Boolean(t.isPaid),
      allowHalfDay: t.allowHalfDay !== false,
    });
  };

  const handleSaveEditType = async (e) => {
    e.preventDefault();
    if (!editingType) return;
    try {
      await api.updateLeaveType(editingType._id, {
        ...editTypeForm,
        defaultAnnualQuota: Number(editTypeForm.defaultAnnualQuota || 0),
      });
      addToast({ variant: 'live', title: 'Leave Type Updated', message: `${editTypeForm.name} updated.` });
      setEditingType(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Update Failed', message: err.message });
    }
  };

  const handleDeleteType = async (t) => {
    if (!window.confirm(`Delete leave type "${t.name}" (${t.code})?`)) return;
    try {
      await api.deleteLeaveType(t._id);
      addToast({ variant: 'info', title: 'Leave Type Removed', message: `${t.name} removed.` });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      await api.upsertLeaveBalance({
        employeeId: adjustTarget.employeeId,
        leaveTypeCode: adjustTarget.leaveTypeCode,
        year: adjustTarget.year,
        allocated: Number(adjustForm.allocated),
        carriedForward: Number(adjustForm.carriedForward),
      });
      addToast({ variant: 'live', title: 'Balance Updated', message: `Updated ${adjustTarget.employeeName || adjustTarget.employeeId}.` });
      setAdjustTarget(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Update Failed', message: err.message });
    }
  };

  const pendingLeavesCount = useMemo(
    () => applications.filter((a) => a.status === 'PENDING').length,
    [applications]
  );

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div className="tabs-bar" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
          <button type="button" className={`tab-btn ${tab === 'applications' ? 'active' : ''}`} onClick={() => handleTabChange('applications')}>
            Leave Applications{pendingLeavesCount > 0 ? ` (${pendingLeavesCount})` : ''}
          </button>
          {showMergedCompOff && (
            <button type="button" className={`tab-btn ${tab === 'comp-off' ? 'active' : ''}`} onClick={() => handleTabChange('comp-off')}>
              Comp-Off{pendingCompOffCount > 0 ? ` (${pendingCompOffCount})` : ''}
            </button>
          )}
          <button type="button" className={`tab-btn ${tab === 'balances' ? 'active' : ''}`} onClick={() => handleTabChange('balances')}>
            Leave Balances
          </button>
          {isHrOrManagement && (
            <button type="button" className={`tab-btn ${tab === 'types' ? 'active' : ''}`} onClick={() => handleTabChange('types')}>
              Configure Leave Types
            </button>
          )}
        </div>
        {tab !== 'comp-off' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setApplyOpen(true)}>
            <CalendarPlus size={14} /> Apply for Leave
          </button>
        )}
      </div>

      {tab === 'comp-off' && showMergedCompOff && (
        <CompOffPage embedded onPendingCountChange={setPendingCompOffCount} />
      )}

      {role === 'hr' && (
        <div className="banner banner-info" style={{ marginBottom: 4 }}>
          <Info size={16} />
          <span>
            <strong>HR View-Only (CC Copy):</strong> All leave applications and decisions are copied to HR for visibility. Only CEO, Main Manager, or an employee&apos;s assigned Reporting Manager can approve or reject leaves.
          </span>
        </div>
      )}

      {tab === 'applications' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Leave Applications</h3></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>ID</th><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Reason</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {applications.length === 0 ? (
                  <tr><td colSpan={8} className="empty-state">No leave applications found.</td></tr>
                ) : (
                  applications.map((a) => {
                    const todayYmd = new Intl.DateTimeFormat('en-CA', {
                      timeZone: 'Asia/Kolkata',
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                    }).format(new Date());
                    const isMine = Boolean(user?.employeeId && a.employeeId === user.employeeId);
                    const canWithdraw =
                      isMine &&
                      (a.status === 'PENDING' || (a.status === 'APPROVED' && a.startDate >= todayYmd));
                    return (
                      <tr key={a._id}>
                        <td><code>{a.applicationId}</code></td>
                        <td><strong>{a.employeeName}</strong><div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{a.employeeId}</div></td>
                        <td>{a.leaveTypeName}</td>
                        <td>{a.startDate} → {a.endDate}</td>
                        <td>{a.totalDays} ({a.dayMode === 'HALF_DAY' ? 'Half' : 'Full'})</td>
                        <td>{a.reason}</td>
                        <td>
                          <span className={`pill ${a.status === 'APPROVED' ? 'pill-success' : a.status === 'REJECTED' ? 'pill-danger' : a.status === 'CANCELLED' ? 'pill-neutral' : 'pill-warning'}`}>{a.status}</span>
                          {a.reviewedByName && <div style={{ fontSize: 11, color: 'var(--kb-text-muted)', marginTop: 2 }}>By {a.reviewedByName}</div>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {showTeamLeaveActions && a.status === 'PENDING' && (
                              a.canDecide ? (
                                <>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDecision(a.applicationId, 'APPROVED')}>
                                    <CheckCircle2 size={13} /> Approve
                                  </button>
                                  <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDecision(a.applicationId, 'REJECTED')}>
                                    <XCircle size={13} /> Reject
                                  </button>
                                </>
                              ) : a.managedByDelegatedRm ? (
                                <span className="pill pill-neutral" title={a.approvalRestrictionReason || ''}>
                                  View Only (RM: {a.reportingManagerName || a.reportingManagerId})
                                </span>
                              ) : role === 'hr' ? (
                                <span className="pill pill-neutral">View Only (HR CC)</span>
                              ) : (
                                <span className="pill pill-neutral">Pending Review</span>
                              )
                            )}
                            {canWithdraw && (
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleWithdraw(a.applicationId)}>
                                Withdraw
                              </button>
                            )}
                            {!canWithdraw && (!showTeamLeaveActions || a.status !== 'PENDING') && '--'}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'balances' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="banner banner-info" style={{ marginBottom: 0 }}>
            <Info size={16} />
            <span>
              <strong>Monthly Leave Accrual Policy:</strong> All employees (except CEO) earn <strong>14 paid leaves per year</strong>, credited monthly at <strong>14 ÷ 12 = 1.17 days/month</strong> into the leave bucket rather than all 14 upfront. Every year resets and starts fresh from the beginning (no carry-forward).
            </span>
          </div>

          {user?.employeeId && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-top"><span>My Annual Policy</span></div>
                <div className="kpi-value" style={{ fontSize: 22 }}>
                  {role === 'ceo' ? 'Exempt' : '14 / yr'}
                </div>
                <div className="kpi-sub">
                  {role === 'ceo' ? 'CEO is exempt from 14-day leave quota' : 'Credited monthly at +1.17 leaves/mo'}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-top"><span>Added to My Bucket</span></div>
                <div className="kpi-value" style={{ color: 'var(--kb-strawberry)' }}>
                  {myAnnualBalance?.exempt ? '--' : round2(myAnnualBalance?.allocated || 0)}
                </div>
                <div className="kpi-sub">
                  {myAnnualBalance?.exempt
                    ? 'Executive Account'
                    : `${myAnnualBalance?.monthsCredited || 0} month(s) credited × 1.17`}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-top"><span>My Used / Pending</span></div>
                <div className="kpi-value" style={{ fontSize: 22 }}>
                  {round2(myAnnualBalance?.used || 0)} / {round2(myAnnualBalance?.pending || 0)}
                </div>
                <div className="kpi-sub">Approved Used • Pending Approval</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-top"><span>Leaves Left (Available)</span></div>
                <div className="kpi-value" style={{ color: 'var(--kb-success)' }}>
                  {myAnnualBalance?.exempt
                    ? '--'
                    : round2(
                        myAnnualBalance?.available ??
                          Math.max(
                            0,
                            (myAnnualBalance?.allocated || 0) +
                              (myAnnualBalance?.carriedForward || 0) -
                              (myAnnualBalance?.used || 0) -
                              (myAnnualBalance?.pending || 0)
                          )
                      )}
                </div>
                <div className="kpi-sub">Remaining paid leave days</div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <h3 className="card-title">
                {isHrOrManagement ? 'Employee & Self Leave Balances (1.17 / Month Accrual)' : 'My Leave Balances'}
              </h3>
              {isHrOrManagement && (
                <div className="filters-bar" style={{ marginBottom: 0 }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--kb-taupe)' }} />
                    <input
                      className="input"
                      style={{ paddingLeft: 30, minWidth: 200 }}
                      placeholder="Search name, ID, role..."
                      value={balanceSearch}
                      onChange={(e) => setBalanceSearch(e.target.value)}
                    />
                  </div>
                  {user?.employeeId && (
                    <select className="select" value={balanceScope} onChange={(e) => setBalanceScope(e.target.value)}>
                      <option value="all">All Employees + Myself</option>
                      <option value="self">Myself Only</option>
                    </select>
                  )}
                </div>
              )}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Leave Type</th>
                    <th>Monthly Add</th>
                    <th>Credited So Far</th>
                    <th>Used</th>
                    <th>Pending</th>
                    <th>Leaves Left</th>
                    {isHrOrManagement && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredBalances.length === 0 ? (
                    <tr><td colSpan={isHrOrManagement ? 8 : 7} className="empty-state">No leave balances found.</td></tr>
                  ) : (
                    filteredBalances.map((b) => {
                      const remaining = round2(
                        b.available ??
                          Math.max(0, (b.allocated || 0) + (b.carriedForward || 0) - (b.used || 0) - (b.pending || 0))
                      );
                      const isPaidAnnual = b.leaveTypeCode === 'ANNUAL';
                      return (
                        <tr key={b._id}>
                          <td>
                            <strong>{b.employeeName || b.employeeId}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                              {b.employeeId} {b.designation ? `• ${b.designation}` : ''}
                            </div>
                          </td>
                          <td>
                            <strong>{b.leaveTypeName}</strong> ({b.leaveTypeCode})
                            {b.exempt && (
                              <div style={{ fontSize: 11, color: 'var(--kb-warning)', fontWeight: 600 }}>CEO (Exempt)</div>
                            )}
                          </td>
                          <td>
                            {b.exempt ? (
                              <span className="pill pill-neutral">Exempt</span>
                            ) : isPaidAnnual ? (
                              <span>+{b.monthlyRate || 1.17} / mo ({b.monthsCredited || 0} mo)</span>
                            ) : (
                              '--'
                            )}
                          </td>
                          <td><strong>{b.exempt ? '--' : round2(b.allocated)}</strong></td>
                          <td>{round2(b.used)}</td>
                          <td>{round2(b.pending)}</td>
                          <td>
                            <strong style={{ color: b.exempt ? 'var(--kb-text-muted)' : 'var(--kb-success)' }}>
                              {b.exempt ? 'Exempt' : remaining}
                            </strong>
                          </td>
                          {isHrOrManagement && (
                            <td>
                              {!b.exempt && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setAdjustTarget(b);
                                    setAdjustForm({ allocated: b.allocated || 0, carriedForward: b.carriedForward || 0 });
                                  }}
                                >
                                  <Settings2 size={12} /> Adjust
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'types' && isHrOrManagement && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Leave Types Configuration</h3></div>
          <div className="card-body">
            <form onSubmit={handleAddType} className="filters-bar">
              <input className="input" required placeholder="Code (e.g. ML)" value={newType.code} onChange={(e) => setNewType((p) => ({ ...p, code: e.target.value }))} />
              <input className="input" required placeholder="Name (e.g. Maternity Leave)" value={newType.name} onChange={(e) => setNewType((p) => ({ ...p, name: e.target.value }))} />
              <input className="input" type="number" min={0} placeholder="Annual Quota" value={newType.defaultAnnualQuota} onChange={(e) => setNewType((p) => ({ ...p, defaultAnnualQuota: Number(e.target.value) }))} />
              <select className="select" value={newType.isPaid ? 'true' : 'false'} onChange={(e) => setNewType((p) => ({ ...p, isPaid: e.target.value === 'true' }))}>
                <option value="true">Paid</option>
                <option value="false">Unpaid</option>
              </select>
              <button type="submit" className="btn btn-primary btn-sm"><Plus size={14} /> Add Leave Type</button>
            </form>
            <table>
              <thead><tr><th>Code</th><th>Name</th><th>Annual Quota</th><th>Monthly Rate</th><th>Paid</th><th>Actions</th></tr></thead>
              <tbody>
                {leaveTypes.map((t) => (
                  <tr key={t._id}>
                    <td><code>{t.code}</code></td>
                    <td>{t.name}</td>
                    <td>{t.defaultAnnualQuota}</td>
                    <td>{t.isPaid && t.defaultAnnualQuota > 0 ? `${round2(t.defaultAnnualQuota / 12)} / mo` : '--'}</td>
                    <td>{t.isPaid ? 'Yes' : 'Unpaid'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditType(t)} title="Edit leave type">
                          <Edit2 size={13} /> Edit
                        </button>
                        {t.code !== 'LWP' && (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteType(t)} title="Delete leave type">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Leave Application Form">
        <form onSubmit={handleApplyLeave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isHrOrManagement && employees.length > 0 && (
            <div className="form-field">
              <label>Employee (leave blank for self)</label>
              <select className="select" value={form.employeeId} onChange={(e) => setForm((p) => ({ ...p, employeeId: e.target.value }))}>
                <option value="">Myself</option>
                {employees.map((e) => <option key={e.employeeId} value={e.employeeId}>{e.employeeName} ({e.employeeId})</option>)}
              </select>
            </div>
          )}
          <div className="form-grid">
            <div className="form-field">
              <label>Leave Type</label>
              <select className="select" value={form.leaveTypeCode} onChange={(e) => setForm((p) => ({ ...p, leaveTypeCode: e.target.value }))}>
                {leaveTypes.map((lt) => <option key={lt.code} value={lt.code}>{lt.name} ({lt.code})</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Duration</label>
              <select className="select" value={form.dayMode} onChange={(e) => setForm((p) => ({ ...p, dayMode: e.target.value }))}>
                <option value="FULL_DAY">Full Day</option>
                <option value="HALF_DAY">Half Day (0.5)</option>
              </select>
            </div>
            <div className="form-field">
              <label>Start Date</label>
              <input className="input" type="date" required value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>End Date</label>
              <input className="input" type="date" required value={form.endDate} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} />
            </div>
          </div>
          <div className="form-field">
            <label>Reason for Leave *</label>
            <textarea className="input" rows={3} required value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} />
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label>Emergency Contact (optional)</label>
              <input className="input" value={form.emergencyContact} onChange={(e) => setForm((p) => ({ ...p, emergencyContact: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Supporting Document (optional)</label>
              <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setApplyOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Submit Application</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(adjustTarget)} onClose={() => setAdjustTarget(null)} title={`Adjust Leave Bucket: ${adjustTarget?.employeeName || adjustTarget?.employeeId || ''}`}>
        {adjustTarget && (
          <form onSubmit={handleSaveAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-grid">
              <div className="form-field">
                <label>Credited / Allocated Days</label>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={adjustForm.allocated}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, allocated: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Carried Forward Days</label>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min={0}
                  value={adjustForm.carriedForward}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, carriedForward: e.target.value }))}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setAdjustTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Adjustment</button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={Boolean(editingType)} onClose={() => setEditingType(null)} title={`Edit Leave Type: ${editingType?.code || ''}`}>
        {editingType && (
          <form onSubmit={handleSaveEditType} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-grid">
              <div className="form-field">
                <label>Code *</label>
                <input
                  className="input"
                  required
                  disabled={editingType.code === 'LWP' || editingType.code === 'ANNUAL'}
                  value={editTypeForm.code}
                  onChange={(e) => setEditTypeForm((p) => ({ ...p, code: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Name *</label>
                <input
                  className="input"
                  required
                  value={editTypeForm.name}
                  onChange={(e) => setEditTypeForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Annual Quota</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step="0.5"
                  value={editTypeForm.defaultAnnualQuota}
                  onChange={(e) => setEditTypeForm((p) => ({ ...p, defaultAnnualQuota: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Paid / Unpaid</label>
                <select
                  className="select"
                  value={editTypeForm.isPaid ? 'true' : 'false'}
                  onChange={(e) => setEditTypeForm((p) => ({ ...p, isPaid: e.target.value === 'true' }))}
                >
                  <option value="true">Yes (Paid)</option>
                  <option value="false">No (Unpaid)</option>
                </select>
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={editTypeForm.allowHalfDay}
                onChange={(e) => setEditTypeForm((p) => ({ ...p, allowHalfDay: e.target.checked }))}
              />
              Allow Half-Day Applications
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setEditingType(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Leave Type</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
