import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, UserPlus, Settings, Copy, KeyRound } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

export default function HrManagementPage({ defaultTab = 'users' }) {
  const { isSuperAdmin, isManagement } = useAuth();
  const { addToast } = useToast();
  const [tab, setTab] = useState(defaultTab);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [settingsData, setSettingsData] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [generatedCreds, setGeneratedCreds] = useState(null);

  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    username: '',
    password: '',
    role: 'employee',
    designation: 'Staff',
    department: 'General',
    employeeId: '',
  });

  const loadData = useCallback(async () => {
    try {
      const uRes = await api.listUsers();
      setUsers(uRes.data || []);

      if (tab === 'audit' && isSuperAdmin) {
        const aRes = await api.getAuditLogs();
        setAuditLogs(aRes.data || []);
      }
      if (tab === 'emails') {
        const eRes = await api.getEmailLogs();
        setEmailLogs(eRes.data || []);
      }
      if (tab === 'settings') {
        const sRes = await api.getCompanySettings();
        setSettingsData(sRes.data);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  }, [tab, isSuperAdmin, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      const res = await api.createUser(userForm);
      addToast({ variant: 'live', title: 'Account Created', message: `${userForm.name} (${userForm.role}) created.` });
      setCreateOpen(false);
      if (res?.data?.generatedCredentials) {
        setGeneratedCreds({
          name: userForm.name,
          ...res.data.generatedCredentials,
        });
      }
      setUserForm({
        name: '',
        email: '',
        username: '',
        password: '',
        role: 'employee',
        designation: 'Staff',
        department: 'General',
        employeeId: '',
      });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const toggleActive = async (u) => {
    try {
      await api.updateUser(u._id, { isActive: !u.isActive });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      await api.updateCompanySettings(settingsData.settings);
      addToast({ variant: 'live', title: 'Settings Saved', message: 'Company settings updated.' });
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    }
  };

  return (
    <div>
      <div className="tabs-bar">
        <button type="button" className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          <ShieldCheck size={14} /> User &amp; Role Accounts
        </button>
        <button type="button" className={`tab-btn ${tab === 'emails' ? 'active' : ''}`} onClick={() => setTab('emails')}>
          SMTP Email Logs
        </button>
        {isSuperAdmin && (
          <>
            <button type="button" className={`tab-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
              Audit Logs
            </button>
            <button type="button" className={`tab-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
              <Settings size={14} /> Company Settings &amp; Permissions
            </button>
          </>
        )}
      </div>

      {tab === 'users' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Organization Login Accounts</h3>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <UserPlus size={14} /> Create Account
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email / Username</th><th>Employee ID</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u._id}>
                    <td><strong>{u.name}</strong></td>
                    <td>{u.email}{u.username ? ` (${u.username})` : ''}</td>
                    <td>{u.employeeId || '--'}</td>
                    <td><span className="pill pill-info">{u.role}</span></td>
                    <td><span className={`pill ${u.isActive ? 'pill-success' : 'pill-danger'}`}>{u.isActive ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      {(isSuperAdmin ||
                        (isManagement && ['hr', 'employee'].includes(u.role)) ||
                        (!isManagement && u.role === 'employee')) ? (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleActive(u)}>
                          {u.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--kb-taupe)' }}>Restricted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'emails' && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">SMTP Email Delivery Logs</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Channel</th><th>To</th><th>Subject</th><th>Status</th><th>Error</th><th>Time</th></tr></thead>
              <tbody>
                {emailLogs.map((l) => (
                  <tr key={l._id}>
                    <td>{l.channel}</td>
                    <td>{l.to}</td>
                    <td>{l.subject}</td>
                    <td><span className={`pill ${l.status === 'SENT' ? 'pill-success' : 'pill-danger'}`}>{l.status}</span></td>
                    <td style={{ fontSize: 12, color: 'var(--kb-danger)' }}>{l.errorMessage || '--'}</td>
                    <td>{new Date(l.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && isSuperAdmin && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Security &amp; Action Audit Trail</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Actor</th><th>Role</th><th>Action</th><th>Resource</th></tr></thead>
              <tbody>
                {auditLogs.map((a) => (
                  <tr key={a._id}>
                    <td>{new Date(a.createdAt).toLocaleString()}</td>
                    <td>{a.actorEmail || 'System'}</td>
                    <td>{a.actorRole || '--'}</td>
                    <td><strong>{a.action}</strong></td>
                    <td>{a.resourceType} {a.resourceId || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'settings' && isSuperAdmin && settingsData && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Company Settings &amp; Role Permissions Matrix</h3></div>
          <div className="card-body">
            <form onSubmit={handleSaveSettings} className="form-grid" style={{ marginBottom: 20 }}>
              <div className="form-field">
                <label>Company Name</label>
                <input className="input" value={settingsData.settings.companyName} onChange={(e) => setSettingsData((p) => ({ ...p, settings: { ...p.settings, companyName: e.target.value } }))} />
              </div>
              <div className="form-field">
                <label>Brand Name</label>
                <input className="input" value={settingsData.settings.brandName} onChange={(e) => setSettingsData((p) => ({ ...p, settings: { ...p.settings, brandName: e.target.value } }))} />
              </div>
              <div className="form-field">
                <label>Default Notice Period (Days)</label>
                <input className="input" type="number" value={settingsData.settings.defaultNoticePeriodDays} onChange={(e) => setSettingsData((p) => ({ ...p, settings: { ...p.settings, defaultNoticePeriodDays: Number(e.target.value) } }))} />
              </div>
              <div className="form-field">
                <label>Authorized Signatory (Payslips)</label>
                <input className="input" value={settingsData.settings.authorizedSignatoryName} onChange={(e) => setSettingsData((p) => ({ ...p, settings: { ...p.settings, authorizedSignatoryName: e.target.value } }))} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn btn-primary btn-sm">Save Company Settings</button>
              </div>
            </form>

            <strong style={{ fontSize: 13 }}>Role Permission Matrix (CEO &amp; Manager share identical permissions)</strong>
            <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              {Object.entries(settingsData.rolePermissions || {}).map(([r, perms]) => (
                <div key={r} style={{ border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 10 }}>
                  <strong style={{ textTransform: 'uppercase', fontSize: 12 }}>{r} ({perms.length})</strong>
                  <div style={{ fontSize: 11, color: 'var(--kb-text-muted)', marginTop: 6 }}>{perms.join(', ')}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Role Account">
        <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Full Name *</label>
              <input className="input" required value={userForm.name} onChange={(e) => setUserForm((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Email (auto-generated if blank)</label>
              <input className="input" type="email" placeholder="Leave blank to auto-generate" value={userForm.email} onChange={(e) => setUserForm((p) => ({ ...p, email: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Username (auto if blank)</label>
              <input className="input" value={userForm.username} onChange={(e) => setUserForm((p) => ({ ...p, username: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Role *</label>
              <select className="select" value={userForm.role} onChange={(e) => setUserForm((p) => ({ ...p, role: e.target.value }))}>
                <option value="employee">Employee</option>
                {isManagement && <option value="hr">HR</option>}
                {isSuperAdmin && <option value="manager">Manager</option>}
                {isSuperAdmin && <option value="ceo">CEO</option>}
              </select>
            </div>
            <div className="form-field">
              <label>Designation</label>
              <input className="input" value={userForm.designation} onChange={(e) => setUserForm((p) => ({ ...p, designation: e.target.value }))} placeholder="e.g. Software Engineer, HR Manager" />
            </div>
            <div className="form-field">
              <label>Department</label>
              <input className="input" value={userForm.department} onChange={(e) => setUserForm((p) => ({ ...p, department: e.target.value }))} placeholder="e.g. Engineering, HR" />
            </div>
            <div className="form-field">
              <label>Employee ID (auto-generated if blank)</label>
              <input className="input" placeholder="Leave blank to auto-generate" value={userForm.employeeId} onChange={(e) => setUserForm((p) => ({ ...p, employeeId: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Password (auto-generated if blank)</label>
              <input className="input" type="password" placeholder="Leave blank to auto-generate" value={userForm.password} onChange={(e) => setUserForm((p) => ({ ...p, password: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Create &amp; Generate ID/Password</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(generatedCreds)} onClose={() => setGeneratedCreds(null)} title="Account Credentials Generated">
        {generatedCreds && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner-info" style={{ marginBottom: 0 }}>
              <KeyRound size={16} />
              <span>Credentials generated for <strong>{generatedCreds.name}</strong> ({generatedCreds.designation}).</span>
            </div>
            <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 14, fontSize: 13.5, display: 'grid', gap: 6 }}>
              <div><strong>Employee ID (Login ID):</strong> <code>{generatedCreds.employeeId}</code></div>
              <div><strong>Username:</strong> <code>{generatedCreds.username}</code></div>
              <div><strong>Email:</strong> <code>{generatedCreds.email}</code></div>
              <div><strong>Generated Password:</strong> <code>{generatedCreds.password}</code></div>
              <div><strong>Designation / Role:</strong> {generatedCreds.designation} ({generatedCreds.role})</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const text = `KlubHRMS — a Klubnika Bytes (KB) Product Login Credentials (${generatedCreds.name})\nEmployee ID: ${generatedCreds.employeeId}\nUsername: ${generatedCreds.username}\nEmail: ${generatedCreds.email}\nPassword: ${generatedCreds.password}\nDesignation: ${generatedCreds.designation}`;
                  navigator.clipboard?.writeText(text);
                  addToast({ variant: 'live', title: 'Copied', message: 'Credentials copied to clipboard.' });
                }}
              >
                <Copy size={14} /> Copy All
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setGeneratedCreds(null)}>Done</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
