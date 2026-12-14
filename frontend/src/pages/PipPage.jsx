import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertOctagon,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Mail,
  MessageSquare,
  MinusCircle,
  Plus,
  Search,
  ShieldAlert,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const REASON_CATEGORIES = [
  'Productivity & Delivery',
  'Attendance & Punctuality',
  'Code / Work Quality',
  'Communication & Collaboration',
  'Target / SLA Miss',
  'Policy & Conduct',
  'Other',
];

const PIP_STATUS_PILL = {
  ACTIVE: 'pill-danger',
  EXTENDED: 'pill-warning',
  COMPLETED_PASSED: 'pill-success',
  FAILED_ESCALATED: 'pill-danger',
  CANCELLED: 'pill-neutral',
};

const PIP_STATUS_LABEL = {
  ACTIVE: 'ON PIP (Active)',
  EXTENDED: 'EXTENDED PIP',
  COMPLETED_PASSED: 'RECOVERED / PASSED',
  FAILED_ESCALATED: 'FAILED / ESCALATED',
  CANCELLED: 'CANCELLED',
};

export default function PipPage() {
  const { role } = useAuth();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [myPips, setMyPips] = useState([]);
  const [myStats, setMyStats] = useState(null);
  const [teamPips, setTeamPips] = useState([]);
  const [teamStats, setTeamStats] = useState(null);
  const [employeeSummary, setEmployeeSummary] = useState([]);
  const [eligibleTargets, setEligibleTargets] = useState([]);

  const [viewTab, setViewTab] = useState('cases');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    employeeId: '',
    reasonCategory: 'Productivity & Delivery',
    reasonSummary: '',
    detailedGapsText: '',
    recoveryPlan: '',
    actionItemTitle: '',
    actionItemMetric: '',
    actionItems: [],
    startDate: new Date().toISOString().slice(0, 10),
    workingDaysDuration: 5,
    sendEmailNotification: true,
  });

  const [detailOpen, setDetailOpen] = useState(false);
  const [activePip, setActivePip] = useState(null);
  const [checkInNote, setCheckInNote] = useState('');
  const [checkInVisibility, setCheckInVisibility] = useState('PUBLIC');
  const [checkInProgress, setCheckInProgress] = useState('');
  const [selectedActionItemId, setSelectedActionItemId] = useState('');
  const [selectedActionItemStatus, setSelectedActionItemStatus] = useState('IN_PROGRESS');
  const [outcomeRemarks, setOutcomeRemarks] = useState('');
  const [reduceDaysInput, setReduceDaysInput] = useState(1);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getPipDashboard({
        status: statusFilter || undefined,
        search: searchQuery.trim() || undefined,
      });
      const d = res.data || {};
      setCanManage(Boolean(d.canManage));
      setMyPips(d.myPips || []);
      setMyStats(d.myStats || null);
      setTeamPips(d.teamPips || []);
      setTeamStats(d.teamStats || null);
      setEmployeeSummary(d.employeeSummary || []);
      setEligibleTargets(d.eligibleTargets || []);
    } catch (err) {
      addToast({ variant: 'error', title: 'PIP Load Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery, addToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleAddGoalToForm = () => {
    const title = form.actionItemTitle.trim();
    if (!title) return;
    setForm((prev) => ({
      ...prev,
      actionItems: [...prev.actionItems, { title, targetMetric: prev.actionItemMetric.trim() }],
      actionItemTitle: '',
      actionItemMetric: '',
    }));
  };

  const handleCreatePip = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const pendingGoal = form.actionItemTitle.trim()
        ? [{ title: form.actionItemTitle.trim(), targetMetric: form.actionItemMetric.trim() }]
        : [];
      const res = await api.createPip({
        employeeId: form.employeeId,
        reasonCategory: form.reasonCategory,
        reasonSummary: form.reasonSummary,
        detailedGaps: form.detailedGapsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        recoveryPlan: form.recoveryPlan,
        actionItems: [...form.actionItems, ...pendingGoal],
        startDate: form.startDate,
        workingDaysDuration: Number(form.workingDaysDuration) || 5,
        sendEmailNotification: form.sendEmailNotification,
      });
      addToast({
        variant: 'live',
        title: 'PIP Initiated & Email Sent',
        message: `${res.data.pipCode} created for ${res.data.employeeName} (${res.data.startDate} → ${res.data.endDate}).`,
      });
      setCreateOpen(false);
      setForm({
        employeeId: eligibleTargets[0]?.employeeId || '',
        reasonCategory: 'Productivity & Delivery',
        reasonSummary: '',
        detailedGapsText: '',
        recoveryPlan: '',
        actionItemTitle: '',
        actionItemMetric: '',
        actionItems: [],
        startDate: new Date().toISOString().slice(0, 10),
        workingDaysDuration: 5,
        sendEmailNotification: true,
      });
      loadDashboard();
    } catch (err) {
      addToast({ variant: 'error', title: 'Create PIP Failed', message: err.message });
    } finally {
      setCreating(false);
    }
  };

  const openPipDetailByCode = useCallback(async (pipCode) => {
    try {
      const res = await api.getPipDetail(pipCode);
      setActivePip(res.data);
      setOutcomeRemarks(res.data.outcomeRemarks || '');
      setCheckInNote('');
      setCheckInProgress('');
      setSelectedActionItemId('');
      setReduceDaysInput(1);
      setDetailOpen(true);
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  }, [addToast]);

  const openPipDetail = async (pip) => {
    await openPipDetailByCode(pip.pipCode);
  };

  useEffect(() => {
    const deepLinkPip = searchParams.get('pip');
    if (deepLinkPip) {
      openPipDetailByCode(deepLinkPip);
    }
  }, [searchParams, openPipDetailByCode]);

  const handleCloseDetail = () => {
    setDetailOpen(false);
    if (searchParams.has('pip')) {
      const next = new URLSearchParams(searchParams);
      next.delete('pip');
      setSearchParams(next, { replace: true });
    }
  };

  const handleSendWeeklyReminder = async () => {
    if (!activePip) return;
    setSubmittingAction(true);
    try {
      const res = await api.sendPipWeeklyReminder(activePip.pipCode);
      setActivePip(res.data);
      addToast({
        variant: 'live',
        title: 'Weekly Update Reminder Sent',
        message: `Email & in-app notification with direct link sent for ${activePip.pipCode}.`,
      });
      loadDashboard();
    } catch (err) {
      addToast({ variant: 'error', title: 'Reminder Failed', message: err.message });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleAcknowledge = async (pipCode) => {
    setSubmittingAction(true);
    try {
      const res = await api.acknowledgePip(pipCode);
      setActivePip(res.data);
      addToast({ variant: 'live', title: 'PIP Acknowledged', message: 'Your acknowledgement has been recorded.' });
      loadDashboard();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSubmitCheckIn = async (e) => {
    e.preventDefault();
    if (!activePip || !checkInNote.trim()) return;
    setSubmittingAction(true);
    try {
      const res = await api.addPipCheckIn(activePip.pipCode, {
        note: checkInNote.trim(),
        visibility: activePip.canManage ? checkInVisibility : 'PUBLIC',
        progressPercent: checkInProgress !== '' ? Number(checkInProgress) : undefined,
        actionItemId: selectedActionItemId || undefined,
        actionItemStatus: selectedActionItemId ? selectedActionItemStatus : undefined,
      });
      setActivePip(res.data);
      setCheckInNote('');
      setCheckInProgress('');
      addToast({ variant: 'live', title: 'Update Recorded', message: 'Check-in note saved.' });
      loadDashboard();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleUpdateOutcome = async (payload, toastTitle) => {
    if (!activePip) return;
    setSubmittingAction(true);
    try {
      const res = await api.updatePip(activePip.pipCode, {
        ...payload,
        outcomeRemarks,
      });
      setActivePip(res.data);
      addToast({ variant: 'live', title: toastTitle, message: `${activePip.pipCode} updated.` });
      loadDashboard();
    } catch (err) {
      addToast({ variant: 'error', title: 'Action Failed', message: err.message });
    } finally {
      setSubmittingAction(false);
    }
  };

  const ongoingMyPip = myPips.find((p) => p.status === 'ACTIVE' || p.status === 'EXTENDED');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {ongoingMyPip && (
        <div
          className="card"
          style={{
            background: 'linear-gradient(135deg, var(--kb-espresso) 0%, var(--kb-danger) 100%)',
            color: 'var(--kb-white)',
            border: '1px solid var(--kb-strawberry)',
          }}
        >
          <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
            <div style={{ maxWidth: 760 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertOctagon size={20} color="var(--kb-coral)" />
                <strong style={{ fontSize: 16 }}>
                  ACTIVE PIP STATUS ({ongoingMyPip.pipCode}) — Day {ongoingMyPip.progress?.currentWorkingDay || 1} of{' '}
                  {ongoingMyPip.progress?.totalWorkingDays || ongoingMyPip.workingDaysDuration} Working Days
                </strong>
              </div>
              <div style={{ fontSize: 13, color: 'var(--kb-cream-deep)', marginTop: 6 }}>
                <strong>Window:</strong> {ongoingMyPip.startDate} to {ongoingMyPip.endDate} ({ongoingMyPip.progress?.remainingWorkingDays ?? 0} working days remaining)
              </div>
              <div style={{ fontSize: 13, color: 'var(--kb-cream)', marginTop: 4 }}>
                <strong>Why:</strong> [{ongoingMyPip.reasonCategory}] {ongoingMyPip.reasonSummary}
              </div>
              <div style={{ fontSize: 13, color: 'var(--kb-coral)', marginTop: 4 }}>
                <strong>How to Recover:</strong> {ongoingMyPip.recoveryPlan}
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPipDetail(ongoingMyPip)}>
              Open Plan &amp; Post Progress
            </button>
          </div>
        </div>
      )}

      {/* Personal PIP History & Reasons Dashboard (visible to ALL employees, HR, Managers) */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={17} color="var(--kb-strawberry)" />
            <h3 className="card-title">My PIP History, Count &amp; Reasons</h3>
          </div>
          {myStats && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className="pill pill-info">Total PIPs Received: {myStats.total}</span>
              <span className={`pill ${myStats.active > 0 ? 'pill-danger' : 'pill-success'}`}>
                {myStats.active > 0 ? `Currently ON PIP (${myStats.active})` : 'Not Currently on PIP'}
              </span>
              <span className="pill pill-success">Recovered / Passed: {myStats.passed}</span>
            </div>
          )}
        </div>
        <div className="card-body">
          {loading ? (
            <div className="loading-state">Loading PIP records...</div>
          ) : myPips.length === 0 ? (
            <div className="empty-state" style={{ padding: '16px 0' }}>
              You have 0 Performance Improvement Plans (PIPs) on record.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {myStats?.reasons && Object.keys(myStats.reasons).length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 12.5 }}>
                  <strong style={{ color: 'var(--kb-text-muted)' }}>Reasons Summary:</strong>
                  {Object.entries(myStats.reasons).map(([cat, cnt]) => (
                    <span key={cat} className="pill pill-warning">{cat}: {cnt}</span>
                  ))}
                </div>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>PIP ID</th>
                      <th>1-Week Window (Working Days)</th>
                      <th>Reason (Why)</th>
                      <th>How to Recover</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myPips.map((p) => (
                      <tr key={p._id}>
                        <td><code>{p.pipCode}</code></td>
                        <td>
                          <div>{p.startDate} → {p.endDate}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                            Day {p.progress?.currentWorkingDay || 1} / {p.progress?.totalWorkingDays || p.workingDaysDuration} working days
                          </div>
                        </td>
                        <td style={{ maxWidth: 260 }}>
                          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{p.reasonCategory}</div>
                          <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{p.reasonSummary}</div>
                        </td>
                        <td style={{ maxWidth: 260, fontSize: 12, color: 'var(--kb-success)' }}>{p.recoveryPlan}</td>
                        <td>
                          <span className={`pill ${PIP_STATUS_PILL[p.status] || 'pill-info'}`}>
                            {PIP_STATUS_LABEL[p.status] || p.status}
                          </span>
                        </td>
                        <td>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => openPipDetail(p)}>
                            <MessageSquare size={12} /> View / Update
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Management / HR Operations PIP Dashboard */}
      {canManage && (
        <>
          <div className="card card-hero">
            <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ClipboardCheck size={20} color="var(--kb-coral)" />
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--kb-white)' }}>
                    PIP Management Dashboard (1-Week / 5-Working-Day Plans)
                  </h2>
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--kb-cream-deep)' }}>
                  {role === 'hr'
                    ? 'Monitor employee PIPs, issue 5-working-day recovery plans, and track daily progress. Note: HR team PIPs are restricted to Manager & CEO oversight.'
                    : 'Oversee all company PIPs (including HR personnel), send official recovery emails, monitor 5-working-day checkpoints, and record outcomes.'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setForm((p) => ({
                    ...p,
                    employeeId: eligibleTargets[0]?.employeeId || '',
                  }));
                  setCreateOpen(true);
                }}
                disabled={eligibleTargets.length === 0}
              >
                <Plus size={14} /> Place Employee on PIP
              </button>
            </div>
          </div>

          {teamStats && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <div className="card kpi-card-accent">
                <div className="card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 12, color: 'var(--kb-cream)', display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                    <span>Active PIP People</span>
                    <AlertOctagon size={14} color="var(--kb-coral)" />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-coral)' }}>{teamStats.activeCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--kb-taupe)' }}>{teamStats.dueSoonCount} ending within 1 working day</div>
                </div>
              </div>
              <div className="card">
                <div className="card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Total PIPs Issued</span>
                    <Users size={14} color="var(--kb-strawberry)" />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-strawberry)' }}>{teamStats.totalIssued}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Cumulative records visible</div>
                </div>
              </div>
              <div className="card">
                <div className="card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Recovered / Passed</span>
                    <CheckCircle2 size={14} color="var(--kb-success)" />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-success)' }}>{teamStats.passedCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Successfully cleared</div>
                </div>
              </div>
              <div className="card">
                <div className="card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Extended (+5 Days)</span>
                    <Clock size={14} color="var(--kb-warning)" />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-warning)' }}>{teamStats.extendedCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Active extensions</div>
                </div>
              </div>
              <div className="card">
                <div className="card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Failed / Escalated</span>
                    <XCircle size={14} color="var(--kb-danger)" />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-danger)' }}>{teamStats.failedCount}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Did not meet targets</div>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div className="tabs-bar" style={{ marginBottom: 0 }}>
                <button type="button" className={`tab-btn ${viewTab === 'cases' ? 'active' : ''}`} onClick={() => setViewTab('cases')}>
                  All PIP Cases ({teamPips.length})
                </button>
                <button type="button" className={`tab-btn ${viewTab === 'summary' ? 'active' : ''}`} onClick={() => setViewTab('summary')}>
                  Employee PIP Count &amp; Reasons ({employeeSummary.length})
                </button>
              </div>
              {viewTab === 'cases' && (
                <div className="filters-bar" style={{ marginBottom: 0 }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--kb-taupe)' }} />
                    <input
                      className="input"
                      style={{ paddingLeft: 30, minWidth: 210 }}
                      placeholder="Search employee, PIP ID, reason..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="">All Statuses</option>
                    <option value="ONGOING">Active / Extended Only</option>
                    <option value="COMPLETED_PASSED">Recovered / Passed</option>
                    <option value="FAILED_ESCALATED">Failed / Escalated</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              )}
            </div>

            {viewTab === 'cases' ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>PIP ID</th>
                      <th>Employee</th>
                      <th>1-Week Timeline</th>
                      <th>Reason Category &amp; Summary</th>
                      <th>Status</th>
                      <th>Ack / Email</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamPips.length === 0 ? (
                      <tr><td colSpan={7} className="empty-state">No PIP records found.</td></tr>
                    ) : (
                      teamPips.map((p) => (
                        <tr key={p._id}>
                          <td><code>{p.pipCode}</code></td>
                          <td>
                            <strong>{p.employeeName}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                              {p.employeeId} • {p.department || '--'} ({p.targetRole?.toUpperCase()})
                            </div>
                          </td>
                          <td>
                            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{p.startDate} → {p.endDate}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                              Day {p.progress?.currentWorkingDay || 1} of {p.progress?.totalWorkingDays || p.workingDaysDuration} working days
                            </div>
                          </td>
                          <td style={{ maxWidth: 280 }}>
                            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{p.reasonCategory}</div>
                            <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{p.reasonSummary}</div>
                          </td>
                          <td>
                            <span className={`pill ${PIP_STATUS_PILL[p.status] || 'pill-info'}`}>
                              {PIP_STATUS_LABEL[p.status] || p.status}
                            </span>
                          </td>
                          <td style={{ fontSize: 11.5 }}>
                            <div>{p.acknowledgedByEmployee ? 'Ack: Yes' : 'Ack: Pending'}</div>
                            <div style={{ color: p.emailSent ? 'var(--kb-success)' : 'var(--kb-text-muted)' }}>
                              {p.emailSent ? 'Email Sent' : 'In-App Only'}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => openPipDetail(p)}>
                                {p.canManage ? 'Review / Conclude' : 'View'}
                              </button>
                              {p.managedByDelegatedRm && !p.canManage && (
                                <span className="pill pill-neutral" style={{ fontSize: 10.5 }} title={p.approvalRestrictionReason || ''}>
                                  RM View-Only ({p.reportingManagerName || p.reportingManagerId})
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Department / Role</th>
                      <th>Current Status</th>
                      <th>Total PIPs Received</th>
                      <th>Reasons History</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeeSummary.length === 0 ? (
                      <tr><td colSpan={5} className="empty-state">No PIP history logged yet.</td></tr>
                    ) : (
                      employeeSummary.map((row) => (
                        <tr key={row.employeeId}>
                          <td>
                            <strong>{row.employeeName}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{row.employeeId}</div>
                          </td>
                          <td>
                            {row.department || '--'}
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{row.designation}</div>
                          </td>
                          <td>
                            {row.isCurrentlyOnPip ? (
                              <span className="pill pill-danger">ON PIP (Ends {row.activeEndDate})</span>
                            ) : (
                              <span className="pill pill-neutral">Normal</span>
                            )}
                          </td>
                          <td><strong>{row.totalPips}</strong></td>
                          <td style={{ maxWidth: 360 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {row.reasons.map((r) => (
                                <div key={r.pipCode} style={{ fontSize: 12 }}>
                                  <code>{r.pipCode}</code> • <strong>{r.category}:</strong> {r.summary}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Initiate PIP Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Place Employee on 1-Week (5 Working Days) PIP" maxWidth={720}>
        <form onSubmit={handleCreatePip} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Employee *</label>
              <select
                className="select"
                required
                value={form.employeeId}
                onChange={(e) => setForm((p) => ({ ...p, employeeId: e.target.value }))}
              >
                <option value="">-- Select Employee --</option>
                {eligibleTargets.map((emp) => (
                  <option key={emp.employeeId} value={emp.employeeId}>
                    {emp.employeeName} ({emp.employeeId} • {emp.resolvedRole?.toUpperCase()} • {emp.department})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Reason Category *</label>
              <select
                className="select"
                value={form.reasonCategory}
                onChange={(e) => setForm((p) => ({ ...p, reasonCategory: e.target.value }))}
              >
                {REASON_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Start Date *</label>
              <input
                className="input"
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Duration (Working Days)</label>
              <input
                className="input"
                type="number"
                min={1}
                max={30}
                value={form.workingDaysDuration}
                onChange={(e) => setForm((p) => ({ ...p, workingDaysDuration: e.target.value }))}
              />
              <span style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Default: 5 working days (1 work week, weekends skipped)</span>
            </div>
          </div>

          <div className="form-field">
            <label>Why Employee Is Placed on PIP (Clear Reason) *</label>
            <textarea
              className="input"
              rows={2}
              required
              placeholder="Explain specific performance gaps, missed targets, or policy issues..."
              value={form.reasonSummary}
              onChange={(e) => setForm((p) => ({ ...p, reasonSummary: e.target.value }))}
            />
          </div>

          <div className="form-field">
            <label>Specific Performance Gaps Observed (one per line, optional)</label>
            <textarea
              className="input"
              rows={2}
              placeholder="e.g. Missed sprint deadlines 3 times in Nov&#10;Incomplete unit test coverage below 70%"
              value={form.detailedGapsText}
              onChange={(e) => setForm((p) => ({ ...p, detailedGapsText: e.target.value }))}
            />
          </div>

          <div className="form-field">
            <label>How to Recover (Expected Actions &amp; Success Criteria) *</label>
            <textarea
              className="input"
              rows={2}
              required
              placeholder="Clearly explain step-by-step how the employee can pass this 5-day PIP..."
              value={form.recoveryPlan}
              onChange={(e) => setForm((p) => ({ ...p, recoveryPlan: e.target.value }))}
            />
          </div>

          <div style={{ background: 'var(--kb-cream-deep)', padding: 10, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
            <strong style={{ fontSize: 12.5 }}>Measurable 5-Day Recovery Deliverables (Optional Checklist)</strong>
            {form.actionItems.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '6px 0' }}>
                {form.actionItems.map((it, idx) => (
                  <div key={`${it.title}-${idx}`} style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', background: 'var(--kb-white)', padding: '4px 8px', borderRadius: 6, border: '1px solid var(--kb-sand)' }}>
                    <span><strong>{idx + 1}. {it.title}</strong> {it.targetMetric ? `— ${it.targetMetric}` : ''}</span>
                    <button
                      type="button"
                      style={{ border: 'none', background: 'transparent', color: 'var(--kb-danger)', cursor: 'pointer', fontSize: 12 }}
                      onClick={() => setForm((p) => ({ ...p, actionItems: p.actionItems.filter((_, i) => i !== idx) }))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ flex: 2, minWidth: 180 }}
                placeholder="Goal title (e.g. Daily standup update by 10 AM)"
                value={form.actionItemTitle}
                onChange={(e) => setForm((p) => ({ ...p, actionItemTitle: e.target.value }))}
              />
              <input
                className="input"
                style={{ flex: 1, minWidth: 140 }}
                placeholder="Target metric (e.g. 5/5 days)"
                value={form.actionItemMetric}
                onChange={(e) => setForm((p) => ({ ...p, actionItemMetric: e.target.value }))}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddGoalToForm}>
                + Add Goal
              </button>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={form.sendEmailNotification}
              onChange={(e) => setForm((p) => ({ ...p, sendEmailNotification: e.target.checked }))}
            />
            <Mail size={14} /> Send official PIP email explaining why &amp; how to recover
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? 'Initiating PIP...' : 'Initiate 5-Day PIP'}
            </button>
          </div>
        </form>
      </Modal>

      {/* PIP Detail, Progress & Resolution Modal */}
      <Modal
        open={detailOpen}
        onClose={handleCloseDetail}
        title={activePip ? `${activePip.pipCode}: ${activePip.employeeName}` : 'PIP Details'}
        maxWidth={780}
      >
        {activePip && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span className={`pill ${PIP_STATUS_PILL[activePip.status] || 'pill-info'}`}>
                {PIP_STATUS_LABEL[activePip.status] || activePip.status}
              </span>
              <span className="pill pill-info">
                <Calendar size={11} /> {activePip.startDate} → {activePip.endDate} ({activePip.workingDaysDuration} working days)
              </span>
              <span className="pill pill-neutral">
                Day {activePip.progress?.currentWorkingDay || 1} of {activePip.progress?.totalWorkingDays || activePip.workingDaysDuration}
              </span>
              {activePip.weeklyReminderCount > 0 && (
                <span className="pill pill-warning">
                  <Bell size={11} /> Weekly Reminders: {activePip.weeklyReminderCount}
                </span>
              )}
              {activePip.reductionCount > 0 && (
                <span className="pill pill-neutral">
                  Days Reduced {activePip.reductionCount}×
                </span>
              )}
              {activePip.acknowledgedByEmployee && (
                <span className="pill pill-success">Acknowledged by Employee</span>
              )}
            </div>

            {activePip.workingDates?.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
                <strong style={{ color: 'var(--kb-text-muted)' }}>Working Days Schedule:</strong>
                {activePip.workingDates.map((dt, idx) => (
                  <span key={dt} className="pill pill-neutral">Day {idx + 1}: {dt}</span>
                ))}
              </div>
            )}

            <div style={{ background: 'var(--kb-danger-soft)', border: '1px solid var(--kb-danger-border)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontWeight: 700, color: 'var(--kb-danger)', fontSize: 13 }}>
                Why Placed on PIP ({activePip.reasonCategory})
              </div>
              <div style={{ fontSize: 13, color: 'var(--kb-text)', marginTop: 4 }}>{activePip.reasonSummary}</div>
              {activePip.detailedGaps?.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--kb-text-muted)' }}>
                  {activePip.detailedGaps.map((g, i) => <li key={i}>{g}</li>)}
                </ul>
              )}
            </div>

            <div style={{ background: 'var(--kb-success-soft)', border: '1px solid var(--kb-success-border)', borderRadius: 8, padding: 12 }}>
              <div style={{ fontWeight: 700, color: 'var(--kb-success)', fontSize: 13 }}>How to Recover &amp; Success Plan</div>
              <div style={{ fontSize: 13, color: 'var(--kb-text)', marginTop: 4 }}>{activePip.recoveryPlan}</div>
              {activePip.actionItems?.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  {activePip.actionItems.map((item) => (
                    <div key={item._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--kb-white)', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--kb-success-soft)', fontSize: 12.5 }}>
                      <div>
                        <strong>{item.title}</strong>
                        {item.targetMetric && <span style={{ color: 'var(--kb-text-muted)' }}> • Target: {item.targetMetric}</span>}
                      </div>
                      <span className={`pill ${item.status === 'COMPLETED' ? 'pill-success' : item.status === 'IN_PROGRESS' ? 'pill-warning' : 'pill-neutral'}`}>
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {activePip.outcomeRemarks && (
              <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 10, fontSize: 13 }}>
                <strong>Review Outcome Remarks:</strong> {activePip.outcomeRemarks}
              </div>
            )}

            {!activePip.canManage && !activePip.acknowledgedByEmployee && (activePip.status === 'ACTIVE' || activePip.status === 'EXTENDED') && (
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={submittingAction}
                  onClick={() => handleAcknowledge(activePip.pipCode)}
                >
                  Acknowledge Receipt of PIP &amp; Recovery Plan
                </button>
              </div>
            )}

            {/* Check-ins & Progress Log */}
            <div>
              <strong style={{ fontSize: 13 }}>Daily Working-Day Check-ins &amp; Progress Updates</strong>
              <div style={{ maxHeight: 190, overflowY: 'auto', margin: '8px 0', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 8 }}>
                {(!activePip.checkIns || activePip.checkIns.length === 0) ? (
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>No check-in notes logged yet.</div>
                ) : (
                  activePip.checkIns.map((c) => (
                    <div key={c._id} style={{ padding: '6px 0', borderBottom: '1px solid var(--kb-cream-deep)', fontSize: 12.5 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{c.actorName}</strong>
                        <span className={`pill ${c.actorType === 'EMPLOYEE' ? 'pill-info' : c.visibility === 'INTERNAL' ? 'pill-warning' : 'pill-neutral'}`} style={{ fontSize: 10, padding: '1px 5px' }}>
                          {c.actorType === 'EMPLOYEE' ? 'Employee Update' : c.visibility}
                        </span>
                        {c.progressPercent !== null && c.progressPercent !== undefined && (
                          <span className="pill pill-success" style={{ fontSize: 10, padding: '1px 5px' }}>{c.progressPercent}%</span>
                        )}
                      </div>
                      <div style={{ marginTop: 2, color: 'var(--kb-text)' }}>{c.note}</div>
                    </div>
                  ))
                )}
              </div>

              {(activePip.status === 'ACTIVE' || activePip.status === 'EXTENDED') && (
                <form onSubmit={handleSubmitCheckIn} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      className="input"
                      style={{ flex: 2, minWidth: 200 }}
                      required
                      placeholder={activePip.canManage ? 'Write reviewer check-in note...' : 'Post your recovery progress update...'}
                      value={checkInNote}
                      onChange={(e) => setCheckInNote(e.target.value)}
                    />
                    <input
                      className="input"
                      style={{ width: 95 }}
                      type="number"
                      min={0}
                      max={100}
                      placeholder="% done"
                      value={checkInProgress}
                      onChange={(e) => setCheckInProgress(e.target.value)}
                    />
                    {activePip.canManage && (
                      <select className="select" value={checkInVisibility} onChange={(e) => setCheckInVisibility(e.target.value)}>
                        <option value="PUBLIC">Visible to Employee</option>
                        <option value="INTERNAL">Internal Only</option>
                      </select>
                    )}
                    <button type="submit" className="btn btn-primary btn-sm" disabled={submittingAction}>
                      Post Update
                    </button>
                  </div>
                  {activePip.actionItems?.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
                      <span>Update Goal (optional):</span>
                      <select className="select" value={selectedActionItemId} onChange={(e) => setSelectedActionItemId(e.target.value)}>
                        <option value="">-- None --</option>
                        {activePip.actionItems.map((it) => (
                          <option key={it._id} value={it._id}>{it.title}</option>
                        ))}
                      </select>
                      {selectedActionItemId && (
                        <select className="select" value={selectedActionItemStatus} onChange={(e) => setSelectedActionItemStatus(e.target.value)}>
                          <option value="PENDING">PENDING</option>
                          <option value="IN_PROGRESS">IN_PROGRESS</option>
                          <option value="COMPLETED">COMPLETED</option>
                        </select>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Handler Actions (Manager / CEO / HR on Employee PIP; Manager / CEO on HR PIP) */}
            {activePip.canManage && (
              <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                  <ShieldAlert size={15} color="var(--kb-strawberry)" /> Review Decision &amp; Outcome Controls
                </div>
                <textarea
                  className="input"
                  rows={2}
                  placeholder="Enter final review / extension / recovery outcome remarks..."
                  value={outcomeRemarks}
                  onChange={(e) => setOutcomeRemarks(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
                  {activePip.canReduceDays && (activePip.status === 'ACTIVE' || activePip.status === 'EXTENDED') ? (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {activePip.workingDaysDuration > 1 && (
                        <>
                          <input
                            className="input"
                            type="number"
                            min={1}
                            max={Math.max(1, (activePip.workingDaysDuration || 1) - 1)}
                            value={reduceDaysInput}
                            onChange={(e) => setReduceDaysInput(Math.max(1, Number(e.target.value) || 1))}
                            style={{ width: 68 }}
                            title="Working days to reduce"
                          />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={submittingAction}
                            onClick={() =>
                              handleUpdateOutcome(
                                { action: 'REDUCE', reduceWorkingDays: reduceDaysInput },
                                `PIP Reduced (-${reduceDaysInput} Working Day${reduceDaysInput > 1 ? 's' : ''})`
                              )
                            }
                          >
                            <MinusCircle size={14} /> Reduce Days
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={submittingAction}
                        onClick={handleSendWeeklyReminder}
                        title="Send weekly progress update reminder with direct PIP link"
                      >
                        <Bell size={14} /> Send Weekly Update Reminder
                      </button>
                    </div>
                  ) : (
                    <div />
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {(activePip.status === 'ACTIVE' || activePip.status === 'EXTENDED') && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={submittingAction}
                        onClick={() => handleUpdateOutcome({ action: 'EXTEND', extraWorkingDays: 5 }, 'PIP Extended (+5 Working Days)')}
                      >
                        Extend +5 Working Days
                      </button>
                    )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={submittingAction}
                    onClick={() => handleUpdateOutcome({ status: 'COMPLETED_PASSED' }, 'PIP Passed / Recovered')}
                  >
                    <CheckCircle2 size={14} /> Mark Recovered / Passed
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={submittingAction}
                    onClick={() => handleUpdateOutcome({ status: 'FAILED_ESCALATED' }, 'PIP Marked Failed / Escalated')}
                  >
                    Mark Failed / Escalate
                  </button>
                    {(activePip.status === 'ACTIVE' || activePip.status === 'EXTENDED') && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={submittingAction}
                        onClick={() => handleUpdateOutcome({ status: 'CANCELLED' }, 'PIP Cancelled')}
                      >
                        Cancel PIP
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
