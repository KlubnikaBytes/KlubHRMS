import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Save, KeyRound, FileDown } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function EmployeeProfilePage() {
  const { id } = useParams();
  const targetId = id || 'me';
  const { isHrOrManagement } = useAuth();
  const { addToast } = useToast();

  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState('personal');
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({});
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getEmployeeProfile(targetId);
      setProfile(res.data);
      const emp = res.data.employee || {};
      setForm({
        personalEmail: emp.personalEmail || '',
        mobileNumber: emp.mobileNumber || '',
        presentAddress: emp.presentAddress || '',
        permanentAddress: emp.permanentAddress || '',
        designation: emp.designation || '',
        department: emp.department || '',
        workLocation: emp.workLocation || '',
        status: emp.status || 'active',
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Profile Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [targetId, addToast]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await api.updateEmployeeProfile(targetId, form);
      addToast({ variant: 'live', title: 'Profile Updated', message: 'Changes saved.' });
      loadProfile();
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    try {
      await api.changePassword(pwdForm);
      addToast({ variant: 'live', title: 'Password Changed', message: 'Your password was updated.' });
      setPwdForm({ currentPassword: '', newPassword: '' });
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  if (loading) return <div className="card"><div className="loading-state">Loading profile...</div></div>;
  if (!profile) return <div className="card"><div className="empty-state">No employee profile linked to this login account.</div></div>;

  const emp = profile.employee;

  return (
    <div>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>{emp.employeeName}</h2>
            <div style={{ color: 'var(--kb-text-muted)', fontSize: 13.5, marginTop: 4 }}>
              {emp.employeeId} • {emp.designation} • {emp.department} • Z900 PIN: {emp.deviceUserId || 'Unmapped'}
            </div>
          </div>
          <span className={`pill ${emp.status === 'active' ? 'pill-success' : 'pill-warning'}`}>{emp.status}</span>
        </div>
      </div>

      <div className="tabs-bar">
        {['personal', 'attendance', 'leave', 'payroll', 'documents', 'tickets', 'timeline', ...(targetId === 'me' ? ['security'] : [])].map((t) => (
          <button key={t} type="button" className={`tab-btn ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'personal' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Personal &amp; Professional Details</h3></div>
          <div className="card-body">
            <form onSubmit={handleSaveProfile} className="form-grid">
              <div className="form-field">
                <label>Personal Email</label>
                <input className="input" value={form.personalEmail} onChange={(e) => setForm((p) => ({ ...p, personalEmail: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>Mobile Number</label>
                <input className="input" value={form.mobileNumber} onChange={(e) => setForm((p) => ({ ...p, mobileNumber: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>Present Address</label>
                <input className="input" value={form.presentAddress} onChange={(e) => setForm((p) => ({ ...p, presentAddress: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>Permanent Address</label>
                <input className="input" value={form.permanentAddress} onChange={(e) => setForm((p) => ({ ...p, permanentAddress: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>Department</label>
                <input className="input" disabled={!isHrOrManagement} value={form.department} onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>Designation</label>
                <input className="input" disabled={!isHrOrManagement} value={form.designation} onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn btn-primary btn-sm"><Save size={14} /> Save Profile</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Monthly Attendance Summary ({profile.attendanceSummary?.monthly?.presentDays || 0} Present Days)</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>First IN</th><th>Last OUT</th><th>Time on Floor</th><th>Outside / Break</th><th>Status</th></tr></thead>
              <tbody>
                {(profile.attendanceSummary?.dailyRecords || []).map((r) => (
                  <tr key={r.date}><td>{r.date}</td><td>{r.firstInDisplay}</td><td>{r.lastOutDisplay}</td><td><strong>{r.floorHoursFormatted || r.workingHoursFormatted}</strong></td><td>{r.outsideHoursFormatted || '0h 0m'}</td><td>{r.status}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'leave' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Leave Balances &amp; History</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Application ID</th><th>Type</th><th>Dates</th><th>Days</th><th>Status</th></tr></thead>
              <tbody>
                {(profile.leaveApplications || []).map((l) => (
                  <tr key={l._id}><td>{l.applicationId}</td><td>{l.leaveTypeName}</td><td>{l.startDate} → {l.endDate}</td><td>{l.totalDays}</td><td>{l.status}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payroll' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Payslip History</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Payslip #</th><th>Period</th><th>Gross</th><th>Deductions</th><th>Net Salary</th><th>PDF</th></tr></thead>
              <tbody>
                {(profile.payslips || []).length === 0 ? (
                  <tr><td colSpan={6} className="empty-state">No payslips available.</td></tr>
                ) : (
                  (profile.payslips || []).map((p) => (
                    <tr key={p._id}>
                      <td><code>{p.payslipNumber}</code></td>
                      <td>{p.month}/{p.year}</td>
                      <td>₹{Number(p.grossSalary || 0).toLocaleString('en-IN')}</td>
                      <td>₹{Number(p.totalDeductions || 0).toLocaleString('en-IN')}</td>
                      <td><strong>₹{Number(p.netSalary || 0).toLocaleString('en-IN')}</strong></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            try {
                              const rawBlob = await api.getPayslipPdfBlob(p.payslipNumber, true);
                              const pdfBlob = new Blob([rawBlob], { type: 'application/pdf' });
                              const url = URL.createObjectURL(pdfBlob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${p.payslipNumber}.pdf`;
                              document.body.appendChild(a);
                              a.click();
                              a.remove();
                              setTimeout(() => URL.revokeObjectURL(url), 4000);
                            } catch (err) {
                              addToast({ variant: 'error', title: 'Download Error', message: err.message });
                            }
                          }}
                        >
                          <FileDown size={13} /> Download PDF
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Documents</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Title</th><th>Category</th><th>Version</th><th>Verification</th></tr></thead>
              <tbody>
                {(profile.documents || []).map((d) => (
                  <tr key={d._id}><td>{d.title}</td><td>{d.category}</td><td>v{d.currentVersion}</td><td>{d.verificationStatus}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">IT Support Tickets</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ticket #</th><th>Title</th><th>Priority</th><th>Status</th></tr></thead>
              <tbody>
                {(profile.tickets || []).map((t) => (
                  <tr key={t._id}><td>{t.ticketNumber}</td><td>{t.title}</td><td>{t.priority}</td><td>{t.status}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'timeline' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Employee Activity Timeline</h3></div>
          <div className="card-body">
            {(profile.timeline || []).map((ev, i) => (
              <div key={i} style={{ padding: '8px 0', borderBottom: '1px solid var(--kb-cream-deep)', display: 'flex', justifyContent: 'space-between' }}>
                <div><strong>{ev.title}</strong><div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{ev.details}</div></div>
                <span style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{new Date(ev.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Change Password</h3></div>
          <div className="card-body">
            <form onSubmit={handleChangePassword} style={{ maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label>Current Password</label>
                <input className="input" type="password" required value={pwdForm.currentPassword} onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))} />
              </div>
              <div className="form-field">
                <label>New Password (min 8 chars)</label>
                <input className="input" type="password" required minLength={8} value={pwdForm.newPassword} onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))} />
              </div>
              <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}><KeyRound size={14} /> Update Password</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
