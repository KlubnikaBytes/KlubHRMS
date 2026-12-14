import React, { useCallback, useEffect, useState } from 'react';
import { UserMinus, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const STAGES = [
  'RESIGNATION_SUBMITTED',
  'HR_REVIEW',
  'MANAGEMENT_REVIEW',
  'NOTICE_PERIOD',
  'HANDOVER_PROCESS',
  'ASSET_CLEARANCE',
  'FINAL_SETTLEMENT',
  'EXIT_INTERVIEW',
];

export default function ResignationPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [resignations, setResignations] = useState([]);
  const [applyOpen, setApplyOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [active, setActive] = useState(null);
  const [file, setFile] = useState(null);

  const [form, setForm] = useState({
    proposedLastWorkingDay: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    noticePeriodDays: 30,
    reason: '',
    detailedRemarks: '',
  });

  const loadData = useCallback(async () => {
    try {
      const res = await api.listResignations();
      setResignations(res.data || []);
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleConfirmSubmit = async () => {
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
      if (file) fd.append('supportingDocument', file);
      await api.submitResignation(fd);
      addToast({ variant: 'info', title: 'Resignation Submitted', message: 'Resignation process initiated.' });
      setConfirmOpen(false);
      setApplyOpen(false);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const openDetail = async (r) => {
    const res = await api.getResignationDetail(r.resignationCode);
    setActive(res.data);
    setDetailOpen(true);
  };

  const handleMgmtDecision = async (decision) => {
    const approvedLastWorkingDay = window.prompt(
      'Approved Last Working Day (YYYY-MM-DD):',
      active.resignation.proposedLastWorkingDay
    );
    const remarks = window.prompt(`Remarks for ${decision}:`, '') ?? '';
    try {
      await api.managementDecisionResignation(active.resignation.resignationCode, {
        decision,
        approvedLastWorkingDay,
        remarks,
      });
      addToast({ variant: 'live', title: `Resignation ${decision}`, message: 'Updated.' });
      openDetail(active.resignation);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const toggleChecklist = async (key, completed) => {
    try {
      await api.updateResignationWorkflow(active.resignation.resignationCode, {
        exitChecklist: [{ key, completed }],
      });
      openDetail(active.resignation);
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleStageChange = async (stage) => {
    try {
      await api.updateResignationWorkflow(active.resignation.resignationCode, { stage });
      openDetail(active.resignation);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleFinalize = async () => {
    if (!window.confirm('Complete separation? Historical attendance, payroll & documents remain preserved.')) return;
    try {
      await api.finalizeSeparation(active.resignation.resignationCode, { revokeAccess: true });
      addToast({ variant: 'live', title: 'Separation Completed', message: 'Exit finalized.' });
      openDetail(active.resignation);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const handleWithdraw = async (r) => {
    const reason = window.prompt('Reason for withdrawing resignation:', '') ?? '';
    try {
      await api.withdrawResignation(r.resignationCode, { reason });
      addToast({ variant: 'info', title: 'Withdrawn', message: 'Resignation withdrawn.' });
      loadData();
      if (detailOpen) setDetailOpen(false);
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserMinus size={17} />
            <h3 className="card-title">Resignation &amp; Exit Lifecycle</h3>
          </div>
          {user?.employeeId && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setApplyOpen(true)}>
              Initiate Resignation
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Code</th><th>Employee</th><th>Submitted</th><th>Proposed LWD</th><th>Approved LWD</th><th>Stage</th><th>Mgmt Decision</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {resignations.length === 0 ? (
                <tr><td colSpan={8} className="empty-state">No resignation applications.</td></tr>
              ) : (
                resignations.map((r) => (
                  <tr key={r._id}>
                    <td><code>{r.resignationCode}</code></td>
                    <td><strong>{r.employeeName}</strong><div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{r.employeeId}</div></td>
                    <td>{r.submissionDate}</td>
                    <td>{r.proposedLastWorkingDay}</td>
                    <td>{r.approvedLastWorkingDay || '--'}</td>
                    <td><span className="pill pill-info">{r.stage}</span></td>
                    <td><span className={`pill ${r.managementDecision === 'APPROVED' ? 'pill-success' : r.managementDecision === 'REJECTED' ? 'pill-danger' : 'pill-warning'}`}>{r.managementDecision}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDetail(r)}>Workflow</button>
                        {r.managedByDelegatedRm && !r.canManage && (
                          <span className="pill pill-neutral" style={{ fontSize: 11 }} title={r.approvalRestrictionReason || ''}>
                            View Only (RM: {r.reportingManagerName || r.reportingManagerId})
                          </span>
                        )}
                        {r.employeeId === user?.employeeId && r.stage !== 'RESIGNATION_COMPLETED' && r.stage !== 'WITHDRAWN' && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleWithdraw(r)}>Withdraw</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Initiate Resignation">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setConfirmOpen(true);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div className="form-grid">
            <div className="form-field">
              <label>Employee</label>
              <input className="input" disabled value={`${user?.name || ''} (${user?.employeeId || ''})`} />
            </div>
            <div className="form-field">
              <label>Proposed Last Working Day *</label>
              <input className="input" type="date" required value={form.proposedLastWorkingDay} onChange={(e) => setForm((p) => ({ ...p, proposedLastWorkingDay: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Notice Period (Days)</label>
              <input className="input" type="number" min={0} value={form.noticePeriodDays} onChange={(e) => setForm((p) => ({ ...p, noticePeriodDays: Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>Supporting Document (optional)</label>
              <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <div className="form-field">
            <label>Reason for Resignation *</label>
            <input className="input" required value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} />
          </div>
          <div className="form-field">
            <label>Detailed Remarks</label>
            <textarea className="input" rows={3} value={form.detailedRemarks} onChange={(e) => setForm((p) => ({ ...p, detailedRemarks: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setApplyOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-danger">Continue to Confirmation</button>
          </div>
        </form>
      </Modal>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm Formal Resignation">
        <div className="banner banner-warning">
          <AlertTriangle size={18} />
          <span>Submitting this form will formally initiate the Klubnika Bytes resignation and exit clearance process. You will remain active during your approved notice period.</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmOpen(false)}>Go Back</button>
          <button type="button" className="btn btn-danger" onClick={handleConfirmSubmit}>Confirm &amp; Submit Resignation</button>
        </div>
      </Modal>

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={active ? `Resignation ${active.resignation.resignationCode}` : 'Workflow'}>
        {active && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13 }}>
              <strong>{active.resignation.employeeName}</strong> ({active.resignation.employeeId}) • Stage: <span className="pill pill-info">{active.resignation.stage}</span>
            </div>

            {active.resignation.managedByDelegatedRm && !active.resignation.canManage && (
              <div className="banner banner-info" style={{ marginBottom: 0 }}>
                <span>
                  <strong>View-Only Oversight:</strong> {active.resignation.approvalRestrictionReason || `Managed by Reporting Manager ${active.resignation.reportingManagerName}.`}
                </span>
              </div>
            )}

            {active.resignation.canManage && active.resignation.managementDecision === 'PENDING' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleMgmtDecision('APPROVED')}>
                  <CheckCircle2 size={13} /> Approve Resignation
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => handleMgmtDecision('REJECTED')}>
                  <XCircle size={13} /> Reject Resignation
                </button>
              </div>
            )}

            {active.resignation.canManage && active.resignation.stage !== 'RESIGNATION_COMPLETED' && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select className="select" value={active.resignation.stage} onChange={(e) => handleStageChange(e.target.value)}>
                  {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button type="button" className="btn btn-danger btn-sm" onClick={handleFinalize}>
                  Finalize Separation
                </button>
              </div>
            )}

            <div>
              <strong style={{ fontSize: 13 }}>Exit Clearance Checklist</strong>
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(active.resignation.exitChecklist || []).map((item) => (
                  <label key={item.key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 8px', background: 'var(--kb-cream-deep)', borderRadius: 6 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        disabled={!active.resignation.canManage}
                        checked={item.completed}
                        onChange={(e) => toggleChecklist(item.key, e.target.checked)}
                      />
                      {item.label}
                    </span>
                    <span className="pill pill-info">{item.ownerTeam}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
