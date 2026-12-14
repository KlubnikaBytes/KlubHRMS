import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  Info,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  Timer,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const STATUS_PILL = {
  Pending: 'pill-warning',
  Approved: 'pill-success',
  Used: 'pill-info',
  Rejected: 'pill-danger',
  Cancelled: 'pill-neutral',
  Expired: 'pill-danger',
};

const VALIDITY_NOTICE =
  'Comp-off is applicable only in the month it is approved. It will not carry forward.';

export default function CompOffPage({ embedded = false, onPendingCountChange = null }) {
  const { user, role } = useAuth();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [claims, setClaims] = useState([]);
  const [summary, setSummary] = useState(null);
  const [permissions, setPermissions] = useState({
    isCeoExempt: false,
    canClaim: true,
    canApproveOrAdjustAny: false,
    isViewOnly: false,
    isManagerOrAbove: false,
  });

  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeTab, setScopeTab] = useState('all'); // 'all' | 'mine'

  // Claim modal state
  const [claimOpen, setClaimOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [workedDateCheck, setWorkedDateCheck] = useState(null);
  const [checkingDate, setCheckingDate] = useState(false);
  const [dateCheckError, setDateCheckError] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [claimForm, setClaimForm] = useState({
    workedDate: '',
    dayType: 'FULL_DAY',
    hoursWorked: '8',
    reason: '',
  });

  // Detail & Decision modal state
  const [detailClaim, setDetailClaim] = useState(null);
  const [decisionForm, setDecisionForm] = useState({
    approvedDays: 1,
    remarks: '',
    applyAdjustmentNow: false,
    adjustmentDate: '',
    targetType: 'LWP',
    daysUsed: 1,
    leaveApplicationId: '',
  });

  // Post-approval Adjustment modal state
  const [adjustClaim, setAdjustClaim] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    adjustmentDate: '',
    targetType: 'LWP',
    daysUsed: 1,
    leaveApplicationId: '',
    remarks: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listCompOffClaims({
        status: statusFilter || undefined,
      });
      const d = res.data || {};
      const nextClaims = d.claims || [];
      setClaims(nextClaims);
      setSummary(d.summary || null);
      if (d.permissions) setPermissions(d.permissions);
      if (onPendingCountChange && !statusFilter) {
        onPendingCountChange(nextClaims.filter((c) => c.status === 'Pending').length);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Comp-Off Load Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Check worked date eligibility + biometric attendance snapshot when user selects a date
  useEffect(() => {
    if (!claimOpen || !claimForm.workedDate) {
      setWorkedDateCheck(null);
      setDateCheckError('');
      return;
    }
    let cancelled = false;
    setCheckingDate(true);
    setDateCheckError('');
    api
      .checkCompOffDate(claimForm.workedDate, claimForm.hoursWorked)
      .then((res) => {
        if (!cancelled) setWorkedDateCheck(res.data);
      })
      .catch((err) => {
        if (!cancelled) {
          setWorkedDateCheck(null);
          setDateCheckError(err.message);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingDate(false);
      });
    return () => {
      cancelled = true;
    };
  }, [claimOpen, claimForm.workedDate, claimForm.hoursWorked]);

  const visibleClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((c) => {
      if (scopeTab === 'mine' && user?.employeeId && c.employeeId !== user.employeeId) {
        return false;
      }
      if (!q) return true;
      return (
        String(c.claimCode || '').toLowerCase().includes(q) ||
        String(c.employeeName || '').toLowerCase().includes(q) ||
        String(c.employeeId || '').toLowerCase().includes(q) ||
        String(c.workedDate || '').toLowerCase().includes(q) ||
        String(c.reason || '').toLowerCase().includes(q)
      );
    });
  }, [claims, scopeTab, searchQuery, user?.employeeId]);

  const handleSubmitClaim = async (e) => {
    e.preventDefault();
    if (!claimForm.workedDate || dateCheckError) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('workedDate', claimForm.workedDate);
      fd.append('dayType', claimForm.dayType);
      fd.append('hoursWorked', claimForm.hoursWorked);
      fd.append('reason', claimForm.reason.trim());
      if (attachment) fd.append('attachment', attachment);

      const res = await api.submitCompOffClaim(fd);
      addToast({
        variant: 'live',
        title: 'Comp-Off Claimed',
        message: `${res.data.claimCode} submitted for ${res.data.workedDate}.`,
      });
      setClaimOpen(false);
      setClaimForm({ workedDate: '', dayType: 'FULL_DAY', hoursWorked: '8', reason: '' });
      setAttachment(null);
      setWorkedDateCheck(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Comp-Off Claim Error', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelClaim = async (claim) => {
    if (!window.confirm(`Cancel Pending Comp-Off claim ${claim.claimCode} for ${claim.workedDate}?`)) {
      return;
    }
    try {
      await api.cancelCompOffClaim(claim.claimCode);
      addToast({ variant: 'live', title: 'Claim Cancelled', message: `${claim.claimCode} cancelled.` });
      if (detailClaim?.claimCode === claim.claimCode) setDetailClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Cancel Failed', message: err.message });
    }
  };

  const openClaimDetail = async (claim) => {
    try {
      const res = await api.getCompOffDetail(claim.claimCode);
      const fresh = res.data;
      setDetailClaim(fresh);
      const todayMonthDay = new Date().toISOString().slice(0, 10);
      setDecisionForm({
        approvedDays: fresh.claimedDays,
        remarks: '',
        applyAdjustmentNow: false,
        adjustmentDate: todayMonthDay,
        targetType: 'LWP',
        daysUsed: fresh.claimedDays,
        leaveApplicationId: '',
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Load Detail Error', message: err.message });
    }
  };

  const handleDecision = async (decision) => {
    if (!detailClaim) return;
    const trimmedRemarks = decisionForm.remarks.trim();
    const approvedDaysNum = Number(decisionForm.approvedDays);
    if (decision === 'Rejected' && !trimmedRemarks) {
      addToast({ variant: 'error', title: 'Remark Required', message: 'Please enter a remark explaining why this claim is rejected.' });
      return;
    }
    if (decision === 'Approved' && approvedDaysNum < Number(detailClaim.claimedDays || 0) && !trimmedRemarks) {
      addToast({
        variant: 'error',
        title: 'Remark Required',
        message: `Please enter a remark for reducing approved days from ${detailClaim.claimedDays} to ${approvedDaysNum}.`,
      });
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        decision,
        remarks: trimmedRemarks,
      };
      if (decision === 'Approved') {
        payload.approvedDays = approvedDaysNum;
        if (decisionForm.applyAdjustmentNow && decisionForm.adjustmentDate) {
          payload.adjustments = [
            {
              adjustmentDate: decisionForm.adjustmentDate,
              targetType: decisionForm.targetType,
              daysUsed: Number(decisionForm.daysUsed),
              leaveApplicationId: decisionForm.leaveApplicationId.trim(),
              remarks: decisionForm.remarks.trim(),
            },
          ];
        }
      }
      const res = await api.decideCompOffClaim(detailClaim.claimCode, payload);
      addToast({
        variant: 'live',
        title: `Comp-Off ${decision}`,
        message: `${res.data.claimCode} marked ${res.data.status}.`,
      });
      setDetailClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Decision Failed', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const openAdjustModal = (claim) => {
    const monthPrefix = claim.expiryDateStr ? claim.expiryDateStr.slice(0, 7) : '';
    const todayStr = new Date().toISOString().slice(0, 10);
    const defaultDate = monthPrefix && todayStr.startsWith(monthPrefix) ? todayStr : `${monthPrefix}-01`;
    setAdjustClaim(claim);
    setAdjustForm({
      adjustmentDate: defaultDate,
      targetType: 'LWP',
      daysUsed: Number(claim.remainingDays || 0.5) >= 1 ? 1 : 0.5,
      leaveApplicationId: '',
      remarks: '',
    });
  };

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustClaim) return;
    setSubmitting(true);
    try {
      const res = await api.adjustCompOffClaim(adjustClaim.claimCode, {
        ...adjustForm,
        daysUsed: Number(adjustForm.daysUsed),
      });
      addToast({
        variant: 'live',
        title: 'Comp-Off Adjusted',
        message: `${adjustForm.daysUsed} day(s) applied against ${adjustForm.targetType} on ${adjustForm.adjustmentDate}. Remaining: ${res.data.remainingDays}.`,
      });
      setAdjustClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Adjustment Failed', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadAttachment = async (claim) => {
    try {
      const blob = await api.getCompOffAttachmentBlob(claim.claimCode);
      const url = URL.createObjectURL(new Blob([blob]));
      const a = document.createElement('a');
      a.href = url;
      a.download = claim.attachment?.originalName || `${claim.claimCode}-attachment`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Mandatory Validity & Expiry Notice Banner */}
      <div className="banner banner-warning">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Info size={17} style={{ flexShrink: 0 }} />
          <div>
            <strong>{VALIDITY_NOTICE}</strong>{' '}
            <span style={{ opacity: 0.9 }}>
              Separate from the 14-day paid leave quota. Expires at 23:59:59 IST on the last day of the approval month.
            </span>
          </div>
        </div>
        {permissions.isViewOnly && (
          <span className="pill pill-neutral">
            <ShieldCheck size={12} /> {role === 'hr' ? 'HR View-Only Mode' : 'Super Admin View-Only Mode'}
          </span>
        )}
      </div>

      {/* CEO Exempt Banner */}
      {permissions.isCeoExempt && (
        <div className="banner banner-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Info size={17} style={{ flexShrink: 0 }} />
            <span>
              <strong>CEO Exemption:</strong> The CEO role is exempt from submitting Comp-Off claims. You can review, approve, reject, and adjust team claims below.
            </span>
          </div>
        </div>
      )}

      {/* Personal Summary KPI Cards (shown for all non-CEO roles) */}
      {!permissions.isCeoExempt && summary && (
        <div className="kpi-grid" style={{ marginBottom: 2 }}>
          <div className="kpi-card kpi-card-accent">
            <div className="kpi-top">
              <span>Remaining Comp-Off Days</span>
              <CalendarCheck2 size={16} color="var(--kb-coral)" />
            </div>
            <div className="kpi-value">{summary.remainingDays}</div>
            <div className="kpi-sub">Available to adjust this month</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Approved Days</span>
              <CheckCircle2 size={16} color="var(--kb-success)" />
            </div>
            <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>{summary.approvedDays}</div>
            <div className="kpi-sub">{summary.pendingCount} pending claim(s)</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Used Days</span>
              <Repeat size={16} color="var(--kb-umber)" />
            </div>
            <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>{summary.usedDays}</div>
            <div className="kpi-sub">Adjusted vs Leave / Absent / LWP</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Month Expiry (IST)</span>
              <Timer size={16} color="var(--kb-strawberry)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 17, paddingTop: 4 }}>{summary.currentMonthExpiryDate}</div>
            <div className="kpi-sub">Expired historical: {summary.expiredDays} day(s)</div>
          </div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 className="card-title">
              <CalendarDays size={17} color="var(--kb-strawberry)" /> Compensatory Off Claims
            </h3>
            {(permissions.isManagerOrAbove || permissions.isReportingManager) && !permissions.isCeoExempt && (
              <div className="tabs-bar" style={{ marginBottom: 0 }}>
                <button
                  type="button"
                  className={`tab-btn ${scopeTab === 'all' ? 'active' : ''}`}
                  onClick={() => setScopeTab('all')}
                >
                  {permissions.isManagerOrAbove ? 'All Claims' : 'Team & My Claims'}
                </button>
                <button
                  type="button"
                  className={`tab-btn ${scopeTab === 'mine' ? 'active' : ''}`}
                  onClick={() => setScopeTab('mine')}
                >
                  My Claims
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--kb-text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 28, width: 200 }}
                placeholder="Search ID, name, date..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Used">Used</option>
              <option value="Rejected">Rejected</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Expired">Expired</option>
            </select>
            {permissions.canClaim && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setClaimOpen(true)}
              >
                <Plus size={14} /> Claim Comp-Off
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading Comp-Off records...</div>
          ) : visibleClaims.length === 0 ? (
            <div className="empty-state">No Comp-Off claims match the selected filters.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Claim &amp; Worked Date</th>
                  {(permissions.isManagerOrAbove || permissions.isReportingManager) && <th>Employee</th>}
                  <th>Claimed / Hours</th>
                  <th>Biometric Attendance</th>
                  <th>Credit &amp; Expiry</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleClaims.map((c) => (
                  <tr key={c.claimCode}>
                    <td>
                      <strong>{c.claimCode}</strong>
                      <div style={{ fontSize: 12, color: 'var(--kb-text)' }}>{c.workedDate}</div>
                      <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                        {c.workedDayLabel || c.workedDayKind}
                      </div>
                    </td>
                    {(permissions.isManagerOrAbove || permissions.isReportingManager) && (
                      <td>
                        <strong>{c.employeeName}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                          {c.employeeId} • {c.applicantRole}
                        </div>
                      </td>
                    )}
                    <td>
                      <strong>{c.claimedDays} Day</strong> ({c.dayType === 'HALF_DAY' ? 'Half Day' : 'Full Day'})
                      <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                        {c.hoursWorked} hrs worked
                      </div>
                    </td>
                    <td>
                      {c.attendanceSnapshot?.punchMissing ? (
                        <span className="pill pill-warning" style={{ fontSize: 11 }}>
                          <AlertTriangle size={11} /> Punch Missing ({c.attendanceSnapshot?.totalPunches || 0})
                        </span>
                      ) : (
                        <div style={{ fontSize: 11.5 }}>
                          <div>
                            <strong>IN:</strong> {c.attendanceSnapshot?.firstInDisplay || '--'} •{' '}
                            <strong>OUT:</strong> {c.attendanceSnapshot?.lastOutDisplay || '--'}
                          </div>
                          <div style={{ color: 'var(--kb-text-muted)' }}>
                            Floor: {c.attendanceSnapshot?.floorHoursFormatted || '0h 0m'}
                          </div>
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontSize: 12 }}>
                        Approved: <strong>{c.approvedDays}</strong> | Used: <strong>{c.usedDays}</strong> | Rem:{' '}
                        <strong>{c.remainingDays}</strong>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                        {c.expiryDateStr ? `Expires: ${c.expiryDateStr} 23:59:59 IST` : 'Expires end of approval month'}
                      </div>
                    </td>
                    <td>
                      <span className={`pill ${STATUS_PILL[c.status] || 'pill-neutral'}`}>{c.status}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openClaimDetail(c)}
                        >
                          <Eye size={13} /> {c.canApproveReject ? 'Review' : 'View'}
                        </button>
                        {c.managedByDelegatedRm && !c.canAct && c.status === 'Pending' && (
                          <span className="pill pill-neutral" style={{ fontSize: 10.5 }} title={c.approvalRestrictionReason || ''}>
                            View Only (RM: {c.reportingManagerName || c.reportingManagerId})
                          </span>
                        )}
                        {c.canAdjust && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openAdjustModal(c)}
                          >
                            <Repeat size={13} /> Adjust
                          </button>
                        )}
                        {c.canCancel && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleCancelClaim(c)}
                          >
                            <XCircle size={13} /> Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Claim Comp-Off Modal */}
      <Modal
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        title="Claim Compensatory Off (Comp-Off)"
        maxWidth={560}
      >
        <form onSubmit={handleSubmitClaim} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              background: 'var(--kb-warning-soft)',
              border: '1px solid var(--kb-warning-border)',
              borderRadius: 8,
              padding: 10,
              fontSize: 12.5,
              color: 'var(--kb-warning)',
              fontWeight: 600,
            }}
          >
            {VALIDITY_NOTICE}
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label>Worked Date (Weekly Off, Holiday, or &gt;8h Workday) *</label>
              <input
                className="input"
                type="date"
                required
                max={new Date().toISOString().slice(0, 10)}
                value={claimForm.workedDate}
                onChange={(e) => setClaimForm((p) => ({ ...p, workedDate: e.target.value }))}
              />
            </div>

            <div className="form-field">
              <label>Day Type *</label>
              <select
                className="select"
                value={claimForm.dayType}
                onChange={(e) => setClaimForm((p) => ({ ...p, dayType: e.target.value }))}
              >
                <option value="FULL_DAY">Full Day (1.0 day)</option>
                <option value="HALF_DAY">Half Day (0.5 day)</option>
              </select>
            </div>
          </div>

          {checkingDate && (
            <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
              Checking calendar eligibility &amp; Z900 punches...
            </div>
          )}
          {dateCheckError && (
            <div
              style={{
                background: 'var(--kb-danger-soft)',
                border: '1px solid var(--kb-danger-border)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12.5,
                color: 'var(--kb-danger)',
              }}
            >
              {dateCheckError}
            </div>
          )}
          {workedDateCheck && (
            <div
              style={{
                background: 'var(--kb-cream-deep)',
                border: '1px solid var(--kb-sand)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12.5,
              }}
            >
              <div>
                <strong>Eligible Date:</strong> {workedDateCheck.workedDayLabel}
              </div>
              <div style={{ marginTop: 4 }}>
                {workedDateCheck.attendanceSnapshot?.punchMissing ? (
                  <span style={{ color: 'var(--kb-warning)', fontWeight: 600 }}>
                    <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} /> Missing biometric punch on {workedDateCheck.workedDate} (claim allowed — will be flagged to Manager/CEO).
                  </span>
                ) : (
                  <span>
                    <Clock size={13} style={{ verticalAlign: 'middle' }} /> First IN:{' '}
                    <strong>{workedDateCheck.attendanceSnapshot?.firstInDisplay}</strong> • Last OUT:{' '}
                    <strong>{workedDateCheck.attendanceSnapshot?.lastOutDisplay}</strong> • Time on Floor:{' '}
                    <strong>{workedDateCheck.attendanceSnapshot?.floorHoursFormatted}</strong>
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="form-field">
              <label>Hours Worked *</label>
              <input
                className="input"
                type="number"
                step="0.5"
                min="0.5"
                max="24"
                required
                value={claimForm.hoursWorked}
                onChange={(e) => setClaimForm((p) => ({ ...p, hoursWorked: e.target.value }))}
              />
            </div>

            <div className="form-field">
              <label>Optional Proof Attachment</label>
              <input
                className="input"
                type="file"
                onChange={(e) => setAttachment(e.target.files?.[0] || null)}
              />
            </div>
          </div>

          <div className="form-field">
            <label>Reason / Work Done *</label>
            <textarea
              className="input"
              rows={3}
              required
              placeholder="Describe the release support, deployment, client task, or deliverable completed..."
              value={claimForm.reason}
              onChange={(e) => setClaimForm((p) => ({ ...p, reason: e.target.value }))}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setClaimOpen(false)}>
              Close
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting || checkingDate || Boolean(dateCheckError)}
            >
              Submit Claim
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail / Approval Modal */}
      <Modal
        open={Boolean(detailClaim)}
        onClose={() => setDetailClaim(null)}
        title={detailClaim ? `${detailClaim.claimCode} — ${detailClaim.employeeName}` : 'Comp-Off Details'}
        maxWidth={680}
      >
        {detailClaim && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className={`pill ${STATUS_PILL[detailClaim.status] || 'pill-neutral'}`}>
                {detailClaim.status}
              </span>
              <span className="pill pill-info">
                Worked: {detailClaim.workedDate} ({detailClaim.workedDayLabel})
              </span>
              <span className="pill pill-neutral">
                Claimed: {detailClaim.claimedDays}d ({detailClaim.hoursWorked} hrs)
              </span>
              {detailClaim.expiryDateStr && (
                <span className="pill pill-warning">
                  Expires: {detailClaim.expiryDateStr} 23:59:59 IST
                </span>
              )}
            </div>

            <div
              style={{
                background: 'var(--kb-warning-soft)',
                border: '1px solid var(--kb-warning-border)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12.5,
                color: 'var(--kb-warning)',
                fontWeight: 600,
              }}
            >
              {VALIDITY_NOTICE}
            </div>

            {/* Biometric Attendance Snapshot for Approver */}
            <div
              style={{
                background: detailClaim.attendanceSnapshot?.punchMissing ? 'var(--kb-warning-soft)' : 'var(--kb-cream-deep)',
                border: `1px solid ${detailClaim.attendanceSnapshot?.punchMissing ? 'var(--kb-warning-border)' : 'var(--kb-sand)'}`,
                borderRadius: 8,
                padding: 12,
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                Biometric Attendance on {detailClaim.workedDate}
              </div>
              {detailClaim.attendanceSnapshot?.punchMissing ? (
                <div style={{ color: 'var(--kb-warning)', fontWeight: 600 }}>
                  <AlertTriangle size={14} style={{ verticalAlign: 'middle' }} /> Punches missing or incomplete ({detailClaim.attendanceSnapshot?.totalPunches || 0} punches). Flagged for manual verification before approval.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                  <span>First IN: <strong>{detailClaim.attendanceSnapshot?.firstInDisplay || '--'}</strong></span>
                  <span>Last OUT: <strong>{detailClaim.attendanceSnapshot?.lastOutDisplay || '--'}</strong></span>
                  <span>Time on Floor: <strong>{detailClaim.attendanceSnapshot?.floorHoursFormatted || '0h 0m'}</strong></span>
                  <span>Total Punches: <strong>{detailClaim.attendanceSnapshot?.totalPunches || 0}</strong></span>
                </div>
              )}
            </div>

            <div style={{ fontSize: 13 }}>
              <strong>Work Done / Reason:</strong>
              <div style={{ marginTop: 4, color: 'var(--kb-text)' }}>{detailClaim.reason}</div>
              {detailClaim.attachment?.originalName && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => handleDownloadAttachment(detailClaim)}
                >
                  <FileDown size={13} /> Download Attachment ({detailClaim.attachment.originalName})
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Approved Days</div>
                <strong style={{ fontSize: 16 }}>{detailClaim.approvedDays}</strong>
              </div>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Used Days</div>
                <strong style={{ fontSize: 16 }}>{detailClaim.usedDays}</strong>
              </div>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Remaining Days</div>
                <strong style={{ fontSize: 16 }}>{detailClaim.remainingDays}</strong>
              </div>
            </div>

            {detailClaim.managedByDelegatedRm && !detailClaim.canAct && (
              <div className="banner banner-info" style={{ marginBottom: 0 }}>
                <span>
                  <strong>View-Only Oversight:</strong>{' '}
                  {detailClaim.approvalRestrictionReason ||
                    `Managed by Reporting Manager ${detailClaim.reportingManagerName}.`}
                </span>
              </div>
            )}

            {detailClaim.reviewRemarks && (
              <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 10, fontSize: 12.5 }}>
                <strong>Reviewer Remarks ({detailClaim.reviewedByName}):</strong> {detailClaim.reviewRemarks}
              </div>
            )}

            {detailClaim.adjustments?.length > 0 && (
              <div>
                <strong style={{ fontSize: 13 }}>Adjustment History (Used Dates)</strong>
                <div style={{ marginTop: 6, border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 8 }}>
                  {detailClaim.adjustments.map((a) => (
                    <div key={a._id} style={{ fontSize: 12.5, padding: '4px 0', borderBottom: '1px solid var(--kb-cream-deep)' }}>
                      <strong>{a.adjustmentDate}</strong> — {a.daysUsed} day(s) vs <strong>{a.targetType}</strong>
                      {a.leaveApplicationId ? ` (${a.leaveApplicationId})` : ''} • by {a.adjustedByName}
                      {a.remarks ? ` — ${a.remarks}` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Approval / Rejection Controls (Strictly Manager or CEO on Pending non-self claims) */}
            {detailClaim.canApproveReject && (
              <div
                style={{
                  background: 'var(--kb-cream-deep)',
                  border: '1px solid var(--kb-sand)',
                  borderRadius: 10,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <strong style={{ fontSize: 13 }}>Manager / CEO Approval Decision</strong>
                <div className="form-grid">
                  <div className="form-field">
                    <label>Approved Days (Max: {detailClaim.claimedDays})</label>
                    <select
                      className="select"
                      value={decisionForm.approvedDays}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setDecisionForm((p) => ({
                          ...p,
                          approvedDays: val,
                          daysUsed: Math.min(p.daysUsed, val),
                        }));
                      }}
                    >
                      {detailClaim.claimedDays >= 1 && <option value={1}>1.0 Day (Full)</option>}
                      <option value={0.5}>0.5 Day (Half)</option>
                    </select>
                  </div>
                  <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={decisionForm.applyAdjustmentNow}
                        onChange={(e) =>
                          setDecisionForm((p) => ({ ...p, applyAdjustmentNow: e.target.checked }))
                        }
                      />
                      Adjust against same-month Leave / Absent / LWP now
                    </label>
                  </div>
                </div>

                {decisionForm.applyAdjustmentNow && (
                  <div className="form-grid">
                    <div className="form-field">
                      <label>Date in Approval Month *</label>
                      <input
                        className="input"
                        type="date"
                        value={decisionForm.adjustmentDate}
                        onChange={(e) =>
                          setDecisionForm((p) => ({ ...p, adjustmentDate: e.target.value }))
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label>Adjust Against</label>
                      <select
                        className="select"
                        value={decisionForm.targetType}
                        onChange={(e) =>
                          setDecisionForm((p) => ({ ...p, targetType: e.target.value }))
                        }
                      >
                        <option value="LWP">LWP Date</option>
                        <option value="ABSENT">Absent Date</option>
                        <option value="LEAVE">Leave Date</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label>Days to Use Now</label>
                      <select
                        className="select"
                        value={decisionForm.daysUsed}
                        onChange={(e) =>
                          setDecisionForm((p) => ({ ...p, daysUsed: Number(e.target.value) }))
                        }
                      >
                        {decisionForm.approvedDays >= 1 && <option value={1}>1.0 Day</option>}
                        <option value={0.5}>0.5 Day</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="form-field">
                  <label>
                    Remarks{' '}
                    <span style={{ color: 'var(--kb-text-muted)', fontWeight: 400 }}>
                      (Required when rejecting or reducing days)
                    </span>
                  </label>
                  <textarea
                    className="input"
                    rows={2}
                    placeholder="Enter approval, reduction, or rejection remarks..."
                    value={decisionForm.remarks}
                    onChange={(e) => setDecisionForm((p) => ({ ...p, remarks: e.target.value }))}
                  />
                  {Number(decisionForm.approvedDays) < Number(detailClaim.claimedDays || 0) &&
                    !decisionForm.remarks.trim() && (
                      <div style={{ fontSize: 12, color: 'var(--kb-danger)', fontWeight: 600, marginTop: 4 }}>
                        Remark is required because Approved Days ({decisionForm.approvedDays}) is lower than Claimed Days ({detailClaim.claimedDays}).
                      </div>
                    )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={submitting}
                    onClick={() => handleDecision('Rejected')}
                  >
                    <XCircle size={14} /> Reject
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={submitting}
                    onClick={() => handleDecision('Approved')}
                  >
                    <CheckCircle2 size={14} /> Approve ({decisionForm.approvedDays}d)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Post-Approval Adjustment Modal */}
      <Modal
        open={Boolean(adjustClaim)}
        onClose={() => setAdjustClaim(null)}
        title={adjustClaim ? `Adjust Comp-Off ${adjustClaim.claimCode}` : 'Adjust Comp-Off'}
        maxWidth={500}
      >
        {adjustClaim && (
          <form onSubmit={handleAdjustSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13 }}>
              Employee: <strong>{adjustClaim.employeeName}</strong> • Remaining:{' '}
              <strong>{adjustClaim.remainingDays} day(s)</strong> • Expires:{' '}
              <strong>{adjustClaim.expiryDateStr} 23:59:59 IST</strong>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Adjustment Date ({adjustClaim.expiryDateStr?.slice(0, 7)}) *</label>
                <input
                  className="input"
                  type="date"
                  required
                  min={`${adjustClaim.expiryDateStr?.slice(0, 7)}-01`}
                  max={adjustClaim.expiryDateStr}
                  value={adjustForm.adjustmentDate}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, adjustmentDate: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Target Type *</label>
                <select
                  className="select"
                  value={adjustForm.targetType}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, targetType: e.target.value }))}
                >
                  <option value="LWP">LWP</option>
                  <option value="ABSENT">Absent</option>
                  <option value="LEAVE">Leave</option>
                </select>
              </div>
              <div className="form-field">
                <label>Days Used *</label>
                <select
                  className="select"
                  value={adjustForm.daysUsed}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, daysUsed: Number(e.target.value) }))}
                >
                  {Number(adjustClaim.remainingDays) >= 1 && <option value={1}>1.0 Day</option>}
                  <option value={0.5}>0.5 Day</option>
                </select>
              </div>
              <div className="form-field">
                <label>Leave Application ID (Optional)</label>
                <input
                  className="input"
                  placeholder="e.g. LV-2026-..."
                  value={adjustForm.leaveApplicationId}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, leaveApplicationId: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-field">
              <label>Remarks</label>
              <input
                className="input"
                placeholder="Optional note..."
                value={adjustForm.remarks}
                onChange={(e) => setAdjustForm((p) => ({ ...p, remarks: e.target.value }))}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdjustClaim(null)}>
                Close
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
                Apply Adjustment
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
