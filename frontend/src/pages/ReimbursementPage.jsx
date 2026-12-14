import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  FileDown,
  Info,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const STATUS_PILL = {
  Pending: 'pill-warning',
  Approved: 'pill-info',
  Paid: 'pill-success',
  Rejected: 'pill-danger',
  Cancelled: 'pill-neutral',
  Overdue: 'pill-danger',
};

const CATEGORIES = [
  'Travel',
  'Food',
  'Internet/Mobile',
  'Office Supplies',
  'Client Meeting',
  'Medical',
  'Other',
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function ReimbursementPage() {
  const { user, role } = useAuth();
  const { addToast } = useToast();
  const nowIst = new Date();

  const [loading, setLoading] = useState(true);
  const [claims, setClaims] = useState([]);
  const [summary, setSummary] = useState(null);
  const [monthRuleNotice, setMonthRuleNotice] = useState('');
  const [employees, setEmployees] = useState([]);
  const [permissions, setPermissions] = useState({
    canClaim: true,
    canActAny: false,
    isViewOnly: false,
    isHrOrManagement: false,
  });

  // Filters
  const [monthFilter, setMonthFilter] = useState(String(nowIst.getMonth() + 1));
  const [yearFilter, setYearFilter] = useState(String(nowIst.getFullYear()));
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Claim / Edit Modal
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [editingClaim, setEditingClaim] = useState(null);
  const [receiptFile, setReceiptFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    category: 'Travel',
    expenseDate: nowIst.toISOString().slice(0, 10),
    claimedAmount: '',
    vendor: '',
    description: '',
  });

  // Detail & Decision Modal
  const [detailClaim, setDetailClaim] = useState(null);
  const [decisionForm, setDecisionForm] = useState({
    approvedAmount: '',
    remarks: '',
  });

  // Mark Paid Modal
  const [payClaim, setPayClaim] = useState(null);
  const [payForm, setPayForm] = useState({
    paymentDate: nowIst.toISOString().slice(0, 10),
    paymentMode: 'NEFT',
    referenceNumber: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listReimbursements({
        month: monthFilter || undefined,
        year: yearFilter || undefined,
        employeeId: employeeFilter || undefined,
        category: categoryFilter || undefined,
        status: statusFilter || undefined,
      });
      const d = res.data || {};
      setClaims(d.claims || []);
      setSummary(d.summary || null);
      setMonthRuleNotice(d.monthRuleNotice || '');
      if (d.permissions) {
        setPermissions(d.permissions);
        if (d.permissions.isHrOrManagement && employees.length === 0) {
          const empRes = await api.listEmployees({ limit: 150 });
          setEmployees(empRes.data || []);
        }
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Reimbursement Load Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [monthFilter, yearFilter, employeeFilter, categoryFilter, statusFilter, employees.length, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visibleClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter(
      (c) =>
        String(c.claimCode || '').toLowerCase().includes(q) ||
        String(c.employeeName || '').toLowerCase().includes(q) ||
        String(c.vendor || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q)
    );
  }, [claims, searchQuery]);

  const openCreateModal = () => {
    setEditingClaim(null);
    setReceiptFile(null);
    setForm({
      category: 'Travel',
      expenseDate: new Date().toISOString().slice(0, 10),
      claimedAmount: '',
      vendor: '',
      description: '',
    });
    setClaimModalOpen(true);
  };

  const openEditModal = (claim) => {
    setEditingClaim(claim);
    setReceiptFile(null);
    setForm({
      category: claim.category,
      expenseDate: claim.expenseDate,
      claimedAmount: String(claim.claimedAmount),
      vendor: claim.vendor,
      description: claim.description,
    });
    setClaimModalOpen(true);
  };

  const handleSaveClaim = async (e) => {
    e.preventDefault();
    if (!editingClaim && !receiptFile) {
      addToast({ variant: 'error', title: 'Receipt Required', message: 'Please upload a PDF, JPG, or PNG bill/receipt.' });
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('category', form.category);
      fd.append('expenseDate', form.expenseDate);
      fd.append('claimedAmount', form.claimedAmount);
      fd.append('vendor', form.vendor.trim());
      fd.append('description', form.description.trim());
      if (receiptFile) fd.append('receipt', receiptFile);

      if (editingClaim) {
        await api.updateReimbursement(editingClaim.claimCode, fd);
        addToast({ variant: 'live', title: 'Claim Updated', message: `${editingClaim.claimCode} updated.` });
      } else {
        const res = await api.submitReimbursement(fd);
        addToast({ variant: 'live', title: 'Reimbursement Claimed', message: `${res.data.claimCode} submitted.` });
      }
      setClaimModalOpen(false);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelClaim = async (claim) => {
    if (!window.confirm(`Cancel Pending claim ${claim.claimCode}?`)) return;
    try {
      await api.cancelReimbursement(claim.claimCode);
      addToast({ variant: 'live', title: 'Cancelled', message: `${claim.claimCode} cancelled.` });
      if (detailClaim?.claimCode === claim.claimCode) setDetailClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Cancel Failed', message: err.message });
    }
  };

  const openDetailModal = async (claim) => {
    try {
      const res = await api.getReimbursementDetail(claim.claimCode);
      setDetailClaim(res.data);
      setDecisionForm({
        approvedAmount: String(res.data.claimedAmount),
        remarks: '',
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Load Error', message: err.message });
    }
  };

  const handleDecision = async (decision) => {
    if (!detailClaim) return;
    const trimmedRemarks = decisionForm.remarks.trim();
    const approvedAmt = Number(decisionForm.approvedAmount);
    if (decision === 'Rejected' && !trimmedRemarks) {
      addToast({ variant: 'error', title: 'Remark Required', message: 'Please enter a remark explaining why this claim is rejected.' });
      return;
    }
    if (decision === 'Approved' && approvedAmt < Number(detailClaim.claimedAmount || 0) && !trimmedRemarks) {
      addToast({
        variant: 'error',
        title: 'Remark Required',
        message: 'Please enter a remark explaining why the approved amount is reduced.',
      });
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.decideReimbursement(detailClaim.claimCode, {
        decision,
        approvedAmount: decision === 'Approved' ? approvedAmt : undefined,
        remarks: trimmedRemarks,
      });
      addToast({
        variant: 'live',
        title: `Reimbursement ${decision}`,
        message: `${res.data.claimCode} (${res.data.status}).`,
      });
      setDetailClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Decision Error', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const openPayModal = (claim) => {
    setPayClaim(claim);
    setPayForm({
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentMode: claim.separatePaymentRequired ? 'NEFT' : 'Payroll',
      referenceNumber: '',
    });
  };

  const handleMarkPaid = async (e) => {
    e.preventDefault();
    if (!payClaim) return;
    setSubmitting(true);
    try {
      const res = await api.markReimbursementPaid(payClaim.claimCode, payForm);
      addToast({
        variant: 'live',
        title: 'Marked as Paid',
        message: `${res.data.claimCode} paid (${payForm.referenceNumber}).`,
      });
      setPayClaim(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Payment Failed', message: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadReceipt = async (claim) => {
    try {
      const blob = await api.getReimbursementReceiptBlob(claim.claimCode);
      const url = URL.createObjectURL(new Blob([blob], { type: claim.receipt?.mimeType || 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = claim.receipt?.originalName || `${claim.claimCode}-receipt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      addToast({ variant: 'error', title: 'Receipt Error', message: err.message });
    }
  };

  const handleExportCsv = async () => {
    try {
      const blob = await api.exportReimbursementsCsv({
        month: monthFilter || undefined,
        year: yearFilter || undefined,
        employeeId: employeeFilter || undefined,
        category: categoryFilter || undefined,
        status: statusFilter || undefined,
      });
      const url = URL.createObjectURL(new Blob([blob], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `reimbursements-${yearFilter || 'all'}-${monthFilter || 'all'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      addToast({ variant: 'error', title: 'CSV Export Error', message: err.message });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Strict Approval-Month Banner */}
      <div className="banner banner-warning">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Info size={17} style={{ flexShrink: 0 }} />
          <span>
            <strong>Strict Approval-Month Rule:</strong>{' '}
            {monthRuleNotice ||
              'Approved reimbursements apply ONLY to the calendar month in which they are approved (IST), never to the expense month or next month.'}
          </span>
        </div>
        {permissions.isViewOnly && (
          <span className="pill pill-neutral">
            <ShieldCheck size={12} /> {role === 'hr' ? 'HR View-Only (Receipts Allowed)' : 'Super Admin View-Only'}
          </span>
        )}
      </div>

      {/* Monthly Totals KPI Cards */}
      {summary && (
        <div className="kpi-grid" style={{ marginBottom: 2 }}>
          <div className="kpi-card kpi-card-accent">
            <div className="kpi-top">
              <span>Approved ({MONTHS[(Number(summary.targetMonth) || 1) - 1]} {summary.targetYear})</span>
              <Receipt size={16} color="var(--kb-coral)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 23 }}>{formatInr(summary.monthlyApprovedTotal)}</div>
            <div className="kpi-sub">{summary.pendingCount} pending claim(s)</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Paid This Month</span>
              <Banknote size={16} color="var(--kb-success)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 23, color: 'var(--kb-cocoa)' }}>{formatInr(summary.monthlyPaidTotal)}</div>
            <div className="kpi-sub">Settled payouts</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Separate Payment Required</span>
              <Info size={16} color="var(--kb-warning)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 23, color: 'var(--kb-cocoa)' }}>{formatInr(summary.separatePaymentPendingTotal)}</div>
            <div className="kpi-sub">Approved after month payroll finalized</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Overdue (Unpaid Month End)</span>
              <AlertTriangle size={16} color="var(--kb-strawberry)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 23 }}>{formatInr(summary.overdueTotal)}</div>
            <div className="kpi-sub">Never shifted silently to next month</div>
          </div>
        </div>
      )}

      {/* Main Card with Filters, Export & Claims Table */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            <Receipt size={17} color="var(--kb-strawberry)" /> Expense Reimbursements ({summary?.totalClaims ?? visibleClaims.length})
          </h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
              <Download size={14} /> Export CSV
            </button>
            {permissions.canClaim && (
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
                <Plus size={14} /> New Claim
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div
          style={{
            borderBottom: '1px solid var(--kb-sand)',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            padding: '12px 20px',
            background: 'var(--kb-cream)',
          }}
        >
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--kb-text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 28, width: 185 }}
              placeholder="Search ID, vendor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="select" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
            <option value="">All Months</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1)}>{m}</option>
            ))}
          </select>
          <input
            className="input"
            style={{ width: 84 }}
            type="number"
            min={2020}
            max={2100}
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
          />
          {(permissions.isHrOrManagement || permissions.isReportingManager) && (
            <select className="select" value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)}>
              <option value="">All Employees</option>
              {employees.map((emp) => (
                <option key={emp.employeeId} value={emp.employeeId}>
                  {emp.employeeName} ({emp.employeeId})
                </option>
              ))}
            </select>
          )}
          <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Paid">Paid</option>
            <option value="Overdue">Overdue</option>
            <option value="Rejected">Rejected</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading reimbursements...</div>
          ) : visibleClaims.length === 0 ? (
            <div className="empty-state">No reimbursement claims match the selected filters.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Claim ID &amp; Date</th>
                  {(permissions.isHrOrManagement || permissions.isReportingManager) && <th>Employee</th>}
                  <th>Category &amp; Vendor</th>
                  <th>Claimed / Approved</th>
                  <th>Status &amp; Payment</th>
                  <th>Receipt &amp; Flags</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleClaims.map((c) => (
                  <tr key={c.claimCode}>
                    <td>
                      <strong>{c.claimCode}</strong>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>Exp: {c.expenseDate}</div>
                      {c.approvalYear && c.approvalMonth && (
                        <div style={{ fontSize: 11, color: 'var(--kb-text)' }}>
                          Payroll Month: {c.approvalYear}-{String(c.approvalMonth).padStart(2, '0')}
                        </div>
                      )}
                    </td>
                    {(permissions.isHrOrManagement || permissions.isReportingManager) && (
                      <td>
                        <strong>{c.employeeName}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                          {c.employeeId} ({c.applicantRole})
                        </div>
                      </td>
                    )}
                    <td>
                      <strong>{c.category}</strong>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{c.vendor}</div>
                      {c.reviewRemarks && (
                        <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                          Note: {c.reviewRemarks.slice(0, 60)}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>Claimed: <strong>{formatInr(c.claimedAmount)}</strong></div>
                      {c.status !== 'Pending' && (
                        <div style={{ fontSize: 12 }}>
                          Approved: <strong>{formatInr(c.approvedAmount)}</strong>
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${STATUS_PILL[c.status] || 'pill-neutral'}`}>{c.status}</span>
                      {c.separatePaymentRequired && c.status !== 'Paid' && (
                        <div style={{ marginTop: 4 }}>
                          <span className="pill pill-warning" style={{ fontSize: 10.5 }}>
                            Separate Payment Required
                          </span>
                        </div>
                      )}
                      {c.status === 'Paid' && c.paymentDetails?.referenceNumber && (
                        <div style={{ fontSize: 11, color: 'var(--kb-text-muted)', marginTop: 3 }}>
                          {c.paymentDetails.paymentDate} • {c.paymentDetails.paymentMode} ({c.paymentDetails.referenceNumber})
                        </div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDownloadReceipt(c)}
                      >
                        <FileDown size={12} /> Receipt
                      </button>
                      {c.duplicateWarnings?.length > 0 && (
                        <div style={{ marginTop: 4 }}>
                          <span className="pill pill-danger" style={{ fontSize: 10.5 }}>
                            <AlertTriangle size={10} /> Possible Duplicate
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openDetailModal(c)}
                        >
                          <Eye size={13} /> {c.canApproveReject ? 'Review' : 'View'}
                        </button>
                        {c.managedByDelegatedRm && !c.canAct && ['Pending', 'Approved', 'Overdue'].includes(c.status) && (
                          <span className="pill pill-neutral" style={{ fontSize: 10.5 }} title={c.approvalRestrictionReason || ''}>
                            View Only (RM: {c.reportingManagerName || c.reportingManagerId})
                          </span>
                        )}
                        {c.canMarkPaid && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => openPayModal(c)}
                          >
                            <Banknote size={13} /> Mark Paid
                          </button>
                        )}
                        {c.canEditOrCancel && (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEditModal(c)}
                            >
                              <Edit2 size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleCancelClaim(c)}
                            >
                              <XCircle size={12} /> Cancel
                            </button>
                          </>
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

      {/* Create / Edit Reimbursement Modal */}
      <Modal
        open={claimModalOpen}
        onClose={() => setClaimModalOpen(false)}
        title={editingClaim ? `Edit Reimbursement ${editingClaim.claimCode}` : 'Submit Expense Reimbursement'}
        maxWidth={560}
      >
        <form onSubmit={handleSaveClaim} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Category *</label>
              <select
                className="select"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Expense Date *</label>
              <input
                className="input"
                type="date"
                required
                max={new Date().toISOString().slice(0, 10)}
                value={form.expenseDate}
                onChange={(e) => setForm((p) => ({ ...p, expenseDate: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Amount (INR) *</label>
              <input
                className="input"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="e.g. 1250"
                value={form.claimedAmount}
                onChange={(e) => setForm((p) => ({ ...p, claimedAmount: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Vendor / Merchant *</label>
              <input
                className="input"
                required
                placeholder="e.g. Uber, Airtel, Amazon"
                value={form.vendor}
                onChange={(e) => setForm((p) => ({ ...p, vendor: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-field">
            <label>Description *</label>
            <textarea
              className="input"
              rows={2}
              required
              placeholder="Explain the business purpose of this expense..."
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          <div className="form-field">
            <label>
              Bill / Receipt Upload (PDF, JPG, PNG; max 5MB){' '}
              {editingClaim ? '(Optional to replace)' : '*'}
            </label>
            <input
              className="input"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              required={!editingClaim}
              onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setClaimModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
              {editingClaim ? 'Save Changes' : 'Submit Claim'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Review / Detail Modal */}
      <Modal
        open={Boolean(detailClaim)}
        onClose={() => setDetailClaim(null)}
        title={detailClaim ? `${detailClaim.claimCode} — ${detailClaim.employeeName}` : 'Reimbursement Detail'}
        maxWidth={640}
      >
        {detailClaim && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className={`pill ${STATUS_PILL[detailClaim.status] || 'pill-neutral'}`}>{detailClaim.status}</span>
              <span className="pill pill-info">{detailClaim.category}</span>
              <span className="pill pill-neutral">Expense Date: {detailClaim.expenseDate}</span>
              {detailClaim.separatePaymentRequired && (
                <span className="pill pill-warning">Separate Payment Required</span>
              )}
            </div>

            {detailClaim.duplicateWarnings?.length > 0 && (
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
                <strong>
                  <AlertTriangle size={14} style={{ verticalAlign: 'middle' }} /> Potential Duplicate Detected:
                </strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {detailClaim.duplicateWarnings.map((w, idx) => (
                    <li key={idx}>
                      Matches <strong>{w.matchedClaimCode}</strong>: {w.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Claimed Amount</div>
                <strong>{formatInr(detailClaim.claimedAmount)}</strong>
              </div>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Approved Amount</div>
                <strong>{formatInr(detailClaim.approvedAmount)}</strong>
              </div>
              <div className="card" style={{ padding: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Applicable Month (IST)</div>
                <strong>
                  {detailClaim.approvalYear && detailClaim.approvalMonth
                    ? `${detailClaim.approvalYear}-${String(detailClaim.approvalMonth).padStart(2, '0')}`
                    : 'Pending Approval'}
                </strong>
              </div>
            </div>

            <div style={{ fontSize: 13 }}>
              <div><strong>Vendor:</strong> {detailClaim.vendor}</div>
              <div style={{ marginTop: 4 }}><strong>Description:</strong> {detailClaim.description}</div>
              {detailClaim.reviewRemarks && (
                <div style={{ marginTop: 6, padding: 8, background: 'var(--kb-cream-deep)', borderRadius: 6 }}>
                  <strong>Approver Remarks ({detailClaim.reviewedByName}):</strong> {detailClaim.reviewRemarks}
                </div>
              )}
              {detailClaim.receipt?.originalName && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => handleDownloadReceipt(detailClaim)}
                >
                  <FileDown size={13} /> Download Receipt ({detailClaim.receipt.originalName})
                </button>
              )}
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
                <strong style={{ fontSize: 13 }}>Manager / CEO Approval Controls</strong>
                <div className="form-field">
                  <label>Approved Amount (INR, Max: {formatInr(detailClaim.claimedAmount)})</label>
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={detailClaim.claimedAmount}
                    value={decisionForm.approvedAmount}
                    onChange={(e) => setDecisionForm((p) => ({ ...p, approvedAmount: e.target.value }))}
                  />
                </div>
                <div className="form-field">
                  <label>
                    Remarks{' '}
                    <span style={{ fontWeight: 400, color: 'var(--kb-text-muted)' }}>
                      (Required when rejecting or reducing approved amount)
                    </span>
                  </label>
                  <textarea
                    className="input"
                    rows={2}
                    placeholder="Enter remarks..."
                    value={decisionForm.remarks}
                    onChange={(e) => setDecisionForm((p) => ({ ...p, remarks: e.target.value }))}
                  />
                  {Number(decisionForm.approvedAmount) < Number(detailClaim.claimedAmount || 0) &&
                    !decisionForm.remarks.trim() && (
                      <div style={{ fontSize: 12, color: 'var(--kb-danger)', fontWeight: 600, marginTop: 4 }}>
                        Remark is required because Approved Amount is lower than Claimed Amount.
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
                    <CheckCircle2 size={14} /> Approve
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Mark Paid Modal */}
      <Modal
        open={Boolean(payClaim)}
        onClose={() => setPayClaim(null)}
        title={payClaim ? `Mark Paid — ${payClaim.claimCode}` : 'Mark Reimbursement Paid'}
        maxWidth={460}
      >
        {payClaim && (
          <form onSubmit={handleMarkPaid} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13 }}>
              Employee: <strong>{payClaim.employeeName}</strong> • Amount:{' '}
              <strong>{formatInr(payClaim.approvedAmount)}</strong>
            </div>
            <div className="form-field">
              <label>Payment Date *</label>
              <input
                className="input"
                type="date"
                required
                value={payForm.paymentDate}
                onChange={(e) => setPayForm((p) => ({ ...p, paymentDate: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Payment Mode *</label>
              <select
                className="select"
                value={payForm.paymentMode}
                onChange={(e) => setPayForm((p) => ({ ...p, paymentMode: e.target.value }))}
              >
                <option value="Payroll">Payroll</option>
                <option value="NEFT">NEFT</option>
                <option value="IMPS">IMPS</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
            <div className="form-field">
              <label>Reference / UTR Number *</label>
              <input
                className="input"
                required
                placeholder="e.g. UTR-987654321"
                value={payForm.referenceNumber}
                onChange={(e) => setPayForm((p) => ({ ...p, referenceNumber: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPayClaim(null)}>
                Close
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
                Confirm Payment
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
