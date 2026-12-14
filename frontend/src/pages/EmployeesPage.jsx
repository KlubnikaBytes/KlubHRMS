import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus, Link2, Edit2, Trash2, Search, Building2, Eye, EyeOff, Copy, KeyRound, RefreshCw, X, Plus, Headphones, LifeBuoy, Check } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const IT_TAG_REGEX = /(\bit\b|it\s*support|it\s*help\s*desk|it\s*admin|sysadmin|system\s*admin|^(?!.*\bhr\b).*help\s*desk)/i;
const HR_TAG_REGEX = /(\bhr\b|hr\s*support|hr\s*helpdesk|human\s*resources?|people\s*ops|people\s*operations)/i;

function normalizeTagList(primary, list) {
  const seen = new Set();
  const out = [];
  const raw = [...(Array.isArray(list) ? list : []), ...(primary ? [primary] : [])];
  for (const item of raw) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function hasItSupportRoleTags(departments = [], designations = []) {
  return [...departments, ...designations].some((t) => IT_TAG_REGEX.test(String(t || '').trim()));
}

function hasHrSupportRoleTags(departments = [], designations = []) {
  return [...departments, ...designations].some((t) => HR_TAG_REGEX.test(String(t || '').trim()));
}

const EMPTY_EMP_FORM = {
  employeeId: '',
  employeeName: '',
  personalEmail: '',
  officialEmail: '',
  mobileNumber: '',
  dateOfBirth: '',
  gender: '',
  presentAddress: '',
  permanentAddress: '',
  department: 'Engineering',
  departments: ['Engineering'],
  designation: 'Software Engineer',
  designations: ['Software Engineer'],
  isItHelpdeskAgent: false,
  isHrHelpdeskAgent: false,
  branch: 'HQ-MAIN',
  employmentType: 'Full-Time',
  joiningDate: new Date().toISOString().slice(0, 10),
  reportingManagerId: '',
  workLocation: 'Office',
  probationPeriodDays: 90,
  workSchedule: 'Mon-Fri (10:00 - 18:00)',
  deviceUserId: '',
  deviceId: '',
  status: 'active',
  shiftStart: '10:00',
  shiftEnd: '18:00',
  autoClassifyPunch: false,
  assignedRole: 'employee',
  loginEmail: '',
  username: '',
  initialPassword: '',
  createLoginAccount: true,
  sendActivationEmail: false,
};

export default function EmployeesPage() {
  const { isSuperAdmin, isManagement } = useAuth();
  const { addToast } = useToast();
  const [tab, setTab] = useState('employees');
  const [employees, setEmployees] = useState([]);
  const [devices, setDevices] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [orgMeta, setOrgMeta] = useState({ departments: [], designations: [], shifts: [] });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [empForm, setEmpForm] = useState(EMPTY_EMP_FORM);
  const [deptInput, setDeptInput] = useState('');
  const [desigInput, setDesigInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [mapForm, setMapForm] = useState({ employeeId: '', deviceId: '', deviceUserId: '' });
  const [generatedCreds, setGeneratedCreds] = useState(null);
  const [showOnboardPassword, setShowOnboardPassword] = useState(true);

  const [loginModalEmp, setLoginModalEmp] = useState(null);
  const [loginForm, setLoginForm] = useState({ email: '', username: '', password: '', role: 'employee' });
  const [showSetupPassword, setShowSetupPassword] = useState(true);
  const [savingLogin, setSavingLogin] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState({});
  const [revealingEmpId, setRevealingEmpId] = useState(null);
  const [loginHasExistingSavedPw, setLoginHasExistingSavedPw] = useState(false);

  const makeReadablePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let out = 'Kb@';
    for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  };

  const [deptName, setDeptName] = useState('');
  const [desigTitle, setDesigTitle] = useState('');
  const [editingDeptId, setEditingDeptId] = useState(null);
  const [editingDeptValue, setEditingDeptValue] = useState('');
  const [editingDesigId, setEditingDesigId] = useState(null);
  const [editingDesigValue, setEditingDesigValue] = useState('');
  const [savingOrgId, setSavingOrgId] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, devRes, mapRes, orgRes] = await Promise.all([
        api.listEmployees({ search, status: statusFilter }),
        api.listDevices(),
        api.listMappings(),
        api.getOrgMetadata(),
      ]);
      setEmployees(empRes.data || []);
      setDevices(devRes.data || []);
      setMappings(mapRes.data || []);
      setOrgMeta(orgRes.data || { departments: [], designations: [], shifts: [] });
    } catch (err) {
      addToast({ variant: 'error', title: 'Load Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, addToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreateModal = () => {
    const defaultDept = orgMeta.departments[0]?.name || 'Engineering';
    const defaultDesig = orgMeta.designations[0]?.title || 'Software Engineer';
    setEditingEmployee(null);
    setDeptInput('');
    setDesigInput('');
    setEmpForm({
      ...EMPTY_EMP_FORM,
      deviceId: devices[0]?.deviceId || '',
      department: defaultDept,
      departments: [defaultDept],
      designation: defaultDesig,
      designations: [defaultDesig],
      isItHelpdeskAgent: hasItSupportRoleTags([defaultDept], [defaultDesig]),
      isHrHelpdeskAgent: hasHrSupportRoleTags([defaultDept], [defaultDesig]),
    });
    setEmpModalOpen(true);
  };

  const openEditModal = (emp) => {
    const empDepts = normalizeTagList(emp.department, emp.departments);
    const empDesigs = normalizeTagList(emp.designation, emp.designations);
    setEditingEmployee(emp);
    setDeptInput('');
    setDesigInput('');
    setEmpForm({
      ...EMPTY_EMP_FORM,
      employeeId: emp.employeeId,
      employeeName: emp.employeeName,
      personalEmail: emp.personalEmail || '',
      officialEmail: emp.officialEmail || '',
      mobileNumber: emp.mobileNumber || '',
      dateOfBirth: emp.dateOfBirth ? String(emp.dateOfBirth).slice(0, 10) : '',
      gender: emp.gender || '',
      presentAddress: emp.presentAddress || '',
      permanentAddress: emp.permanentAddress || '',
      department: empDepts[0] || emp.department || 'General',
      departments: empDepts.length ? empDepts : ['General'],
      designation: empDesigs[0] || emp.designation || 'Staff',
      designations: empDesigs.length ? empDesigs : ['Staff'],
      isItHelpdeskAgent: Boolean(emp.isItHelpdeskAgent || hasItSupportRoleTags(empDepts, empDesigs)),
      isHrHelpdeskAgent: Boolean(emp.isHrHelpdeskAgent || hasHrSupportRoleTags(empDepts, empDesigs)),
      branch: emp.branch,
      employmentType: emp.employmentType || 'Full-Time',
      joiningDate: emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : '',
      reportingManagerId: emp.reportingManagerId || '',
      workLocation: emp.workLocation || 'Office',
      probationPeriodDays: emp.probationPeriodDays ?? 90,
      workSchedule: emp.workSchedule || '',
      deviceUserId: emp.deviceUserId || '',
      status: emp.status,
      shiftStart: emp.shiftConfig?.shiftStart || '10:00',
      shiftEnd: emp.shiftConfig?.shiftEnd || '18:00',
      autoClassifyPunch: Boolean(emp.shiftConfig?.autoClassifyPunch),
      assignedRole: emp.loginAccount?.role || emp.assignedRole || 'employee',
      createLoginAccount: false,
    });
    setEmpModalOpen(true);
  };

  const addOrgTag = (field, rawVal) => {
    const clean = String(rawVal || '').trim();
    if (!clean) return;
    setEmpForm((prev) => {
      const current = Array.isArray(prev[field]) ? prev[field] : [];
      if (current.some((item) => item.toLowerCase() === clean.toLowerCase())) return prev;
      const updated = [...current, clean];
      const nextDepts = field === 'departments' ? updated : prev.departments;
      const nextDesigs = field === 'designations' ? updated : prev.designations;
      return {
        ...prev,
        [field]: updated,
        department: nextDepts[0] || 'General',
        designation: nextDesigs[0] || 'Staff',
        isItHelpdeskAgent: prev.isItHelpdeskAgent || hasItSupportRoleTags(nextDepts, nextDesigs),
        isHrHelpdeskAgent: prev.isHrHelpdeskAgent || hasHrSupportRoleTags(nextDepts, nextDesigs),
      };
    });
    if (field === 'departments') setDeptInput('');
    if (field === 'designations') setDesigInput('');
  };

  const removeOrgTag = (field, valToRemove) => {
    setEmpForm((prev) => {
      const current = Array.isArray(prev[field]) ? prev[field] : [];
      if (current.length <= 1) {
        addToast({ variant: 'error', title: 'Required', message: `Keep at least one ${field === 'departments' ? 'department' : 'designation'}.` });
        return prev;
      }
      const updated = current.filter((item) => item !== valToRemove);
      const nextDepts = field === 'departments' ? updated : prev.departments;
      const nextDesigs = field === 'designations' ? updated : prev.designations;
      return {
        ...prev,
        [field]: updated,
        department: nextDepts[0] || 'General',
        designation: nextDesigs[0] || 'Staff',
        isItHelpdeskAgent: hasItSupportRoleTags(nextDepts, nextDesigs),
        isHrHelpdeskAgent: hasHrSupportRoleTags(nextDepts, nextDesigs),
      };
    });
  };

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const finalDepts = normalizeTagList('', [...(empForm.departments || []), deptInput]);
      const finalDesigs = normalizeTagList('', [...(empForm.designations || []), desigInput]);
      if (!finalDepts.length || !finalDesigs.length) {
        addToast({ variant: 'error', title: 'Required', message: 'Assign at least one department and one designation.' });
        setSaving(false);
        return;
      }
      const payload = {
        employeeId: empForm.employeeId || undefined,
        employeeName: empForm.employeeName,
        personalEmail: empForm.personalEmail,
        officialEmail: empForm.officialEmail,
        mobileNumber: empForm.mobileNumber,
        dateOfBirth: empForm.dateOfBirth || null,
        gender: empForm.gender,
        presentAddress: empForm.presentAddress,
        permanentAddress: empForm.permanentAddress,
        department: finalDepts[0],
        departments: finalDepts,
        designation: finalDesigs[0],
        designations: finalDesigs,
        isItHelpdeskAgent: Boolean(empForm.isItHelpdeskAgent || hasItSupportRoleTags(finalDepts, finalDesigs)),
        isHrHelpdeskAgent: Boolean(empForm.isHrHelpdeskAgent || hasHrSupportRoleTags(finalDepts, finalDesigs)),
        branch: empForm.branch,
        employmentType: empForm.employmentType,
        joiningDate: empForm.joiningDate || null,
        reportingManagerId: empForm.reportingManagerId || null,
        workLocation: empForm.workLocation,
        probationPeriodDays: Number(empForm.probationPeriodDays),
        workSchedule: empForm.workSchedule,
        deviceUserId: empForm.deviceUserId || null,
        deviceId: empForm.deviceId || null,
        status: empForm.status,
        shiftConfig: {
          shiftStart: empForm.shiftStart,
          shiftEnd: empForm.shiftEnd,
          autoClassifyPunch: empForm.autoClassifyPunch,
        },
        ...(editingEmployee
          ? isManagement
            ? { assignedRole: empForm.assignedRole }
            : {}
          : {
              assignedRole: empForm.assignedRole,
              loginEmail: empForm.loginEmail || empForm.officialEmail,
              username: empForm.username,
              initialPassword: empForm.initialPassword,
              createLoginAccount: empForm.createLoginAccount,
              sendActivationEmail: empForm.sendActivationEmail,
            }),
      };

      if (editingEmployee) {
        await api.updateEmployee(editingEmployee.employeeId, payload);
        addToast({ variant: 'live', title: 'Employee Updated', message: `${empForm.employeeName} updated.` });
      } else {
        const res = await api.createEmployee(payload);
        addToast({ variant: 'live', title: 'Member Onboarded', message: `${empForm.employeeName} created.` });
        if (res?.data?.generatedCredentials) {
          setGeneratedCreds({
            name: empForm.employeeName,
            ...res.data.generatedCredentials,
          });
        }
      }
      setEmpModalOpen(false);
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (emp) => {
    if (!window.confirm(`Deactivate ${emp.employeeName} (${emp.employeeId})?`)) return;
    try {
      await api.deleteEmployee(emp.employeeId, 'deactivate');
      addToast({ variant: 'info', title: 'Employee Deactivated', message: `${emp.employeeName} deactivated.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Action Failed', message: err.message });
    }
  };

  const handleCreateMapping = async (e) => {
    e.preventDefault();
    try {
      await api.createMapping(mapForm);
      addToast({ variant: 'live', title: 'Mapping Created', message: `Device PIN ${mapForm.deviceUserId} mapped.` });
      setMapModalOpen(false);
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Mapping Failed', message: err.message });
    }
  };

  const handleDeleteMapping = async (id) => {
    try {
      await api.deleteMapping(id);
      addToast({ variant: 'info', title: 'Mapping Removed', message: 'Device mapping deactivated.' });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const canManageEmployeeLogin = (emp) => {
    const targetRole = emp.loginAccount?.role || emp.assignedRole || 'employee';
    return !['super_admin', 'ceo', 'manager'].includes(targetRole) || isSuperAdmin;
  };

  const handleToggleRevealPassword = async (emp) => {
    const empId = emp.employeeId;
    if (revealedPasswords[empId]) {
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[empId];
        return next;
      });
      return;
    }

    setRevealingEmpId(empId);
    try {
      const res = await api.getEmployeeCredentials(empId);
      const savedPw = res?.data?.password;
      if (!savedPw) {
        addToast({
          variant: 'info',
          title: 'Password Not Stored Yet',
          message: 'Click View / Reset PW once to set and save a viewable password for this member.',
        });
        await openLoginSetupModal(emp);
        return;
      }
      setRevealedPasswords((prev) => ({ ...prev, [empId]: savedPw }));
    } catch (err) {
      addToast({ variant: 'error', title: 'Cannot View Password', message: err.message });
    } finally {
      setRevealingEmpId(null);
    }
  };

  const openLoginSetupModal = async (emp) => {
    const suggestedEmail =
      emp.officialEmail ||
      emp.loginAccount?.email ||
      `${emp.employeeName.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')}@klubnikabytes.com`;

    let currentPassword = '';
    let hasSaved = false;
    if (emp.loginAccount?.hasSavedPassword) {
      try {
        const res = await api.getEmployeeCredentials(emp.employeeId);
        if (res?.data?.password) {
          currentPassword = res.data.password;
          hasSaved = true;
          setRevealedPasswords((prev) => ({ ...prev, [emp.employeeId]: res.data.password }));
        }
      } catch {
        // Fallback to generating a fresh readable password below
      }
    }

    const looksLikeHr =
      /\bhr\b|human resource/i.test(emp.designation || '') ||
      /\bhr\b|human resource/i.test(emp.department || '');
    const currentAssigned = emp.loginAccount?.role || emp.assignedRole || 'employee';
    const inferredRole =
      currentAssigned === 'employee' && looksLikeHr && isManagement ? 'hr' : currentAssigned;

    setLoginHasExistingSavedPw(hasSaved);
    setLoginModalEmp(emp);
    setLoginForm({
      email: suggestedEmail,
      username: emp.loginAccount?.username || emp.employeeId.toLowerCase(),
      password: currentPassword || makeReadablePassword(),
      role: inferredRole,
    });
    setShowSetupPassword(true);
  };

  const handleSaveEmployeeLogin = async (e) => {
    e.preventDefault();
    if (!loginModalEmp) return;
    setSavingLogin(true);
    try {
      const res = await api.setupEmployeeLogin(loginModalEmp.employeeId, loginForm);
      addToast({
        variant: 'live',
        title: 'Login Credentials Ready',
        message: `Configured login for ${loginModalEmp.employeeName}.`,
      });
      if (res?.data?.generatedCredentials?.password) {
        setRevealedPasswords((prev) => ({
          ...prev,
          [loginModalEmp.employeeId]: res.data.generatedCredentials.password,
        }));
      }
      setGeneratedCreds({
        name: loginModalEmp.employeeName,
        ...res.data.generatedCredentials,
      });
      setLoginModalEmp(null);
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Login Setup Failed', message: err.message });
    } finally {
      setSavingLogin(false);
    }
  };

  const handleAddDepartment = async (e) => {
    e.preventDefault();
    try {
      await api.createDepartment({ name: deptName });
      setDeptName('');
      addToast({ variant: 'live', title: 'Department Added', message: `${deptName.trim()} added.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const handleSaveDepartmentEdit = async (dept) => {
    const clean = editingDeptValue.trim();
    if (!clean) return;
    setSavingOrgId(dept._id);
    try {
      await api.updateDepartment(dept._id, { name: clean });
      setEditingDeptId(null);
      setEditingDeptValue('');
      addToast({ variant: 'live', title: 'Department Updated', message: `${dept.name} renamed to ${clean}.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Update Failed', message: err.message });
    } finally {
      setSavingOrgId(null);
    }
  };

  const handleDeleteDepartment = async (dept) => {
    if (!window.confirm(`Delete department "${dept.name}"? Any assigned employees will be updated automatically.`)) return;
    setSavingOrgId(dept._id);
    try {
      await api.deleteDepartment(dept._id);
      if (editingDeptId === dept._id) setEditingDeptId(null);
      addToast({ variant: 'info', title: 'Department Deleted', message: `${dept.name} removed.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    } finally {
      setSavingOrgId(null);
    }
  };

  const handleAddDesignation = async (e) => {
    e.preventDefault();
    try {
      await api.createDesignation({ title: desigTitle });
      setDesigTitle('');
      addToast({ variant: 'live', title: 'Designation Added', message: `${desigTitle.trim()} added.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Failed', message: err.message });
    }
  };

  const handleSaveDesignationEdit = async (desig) => {
    const clean = editingDesigValue.trim();
    if (!clean) return;
    setSavingOrgId(desig._id);
    try {
      await api.updateDesignation(desig._id, { title: clean });
      setEditingDesigId(null);
      setEditingDesigValue('');
      addToast({ variant: 'live', title: 'Designation Updated', message: `${desig.title} renamed to ${clean}.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Update Failed', message: err.message });
    } finally {
      setSavingOrgId(null);
    }
  };

  const handleDeleteDesignation = async (desig) => {
    if (!window.confirm(`Delete designation "${desig.title}"? Any assigned employees will be updated automatically.`)) return;
    setSavingOrgId(desig._id);
    try {
      await api.deleteDesignation(desig._id);
      if (editingDesigId === desig._id) setEditingDesigId(null);
      addToast({ variant: 'info', title: 'Designation Deleted', message: `${desig.title} removed.` });
      loadAll();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    } finally {
      setSavingOrgId(null);
    }
  };

  return (
    <div>
      <div className="tabs-bar">
        <button type="button" className={`tab-btn ${tab === 'employees' ? 'active' : ''}`} onClick={() => setTab('employees')}>
          Employees Directory
        </button>
        <button type="button" className={`tab-btn ${tab === 'mappings' ? 'active' : ''}`} onClick={() => setTab('mappings')}>
          Z900 Device Mappings
        </button>
        <button type="button" className={`tab-btn ${tab === 'org' ? 'active' : ''}`} onClick={() => setTab('org')}>
          <Building2 size={14} /> Departments &amp; Designations
        </button>
      </div>

      {tab === 'employees' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Klubnika Bytes Employees ({employees.length})</h3>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                setMapForm({ employeeId: employees[0]?.employeeId || '', deviceId: devices[0]?.deviceId || '', deviceUserId: '' });
                setMapModalOpen(true);
              }}>
                <Link2 size={14} /> Map Z900 ID
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
                <UserPlus size={14} /> Onboard Employee
              </button>
            </div>
          </div>

          <div className="card-body" style={{ paddingBottom: 0 }}>
            <div className="filters-bar">
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--kb-taupe)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, minWidth: 240 }}
                  placeholder="Search name, ID, email, Z900 PIN..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="notice_period">Notice Period</option>
                <option value="inactive">Inactive</option>
                <option value="separated">Separated</option>
              </select>
            </div>
          </div>

          <div className="table-wrap">
            {loading ? (
              <div className="loading-state">Loading employees...</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department / Role</th>
                    <th>Official Email</th>
                    <th>Z900 PIN</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp) => {
                    const empDepts = normalizeTagList(emp.department, emp.departments);
                    const empDesigs = normalizeTagList(emp.designation, emp.designations);
                    const isItAgent = Boolean(emp.isItHelpdeskAgent || hasItSupportRoleTags(empDepts, empDesigs));
                    const isHrAgent = Boolean(emp.isHrHelpdeskAgent || hasHrSupportRoleTags(empDepts, empDesigs) || emp.assignedRole === 'hr');
                    return (
                    <tr key={emp._id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{emp.employeeName}</strong>
                          {emp.activePip && (
                            <Link
                              to="/pip"
                              className="pill pill-danger"
                              style={{ fontSize: 10, padding: '1px 6px', textDecoration: 'none' }}
                              title={`Active PIP ${emp.activePip.pipCode} until ${emp.activePip.endDate} (${emp.activePip.reasonCategory})`}
                            >
                              ON PIP
                            </Link>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                          {emp.employeeId}
                          {emp.pipCount > 0 && ` • PIPs: ${emp.pipCount}`}
                        </div>
                        {emp.reportingManagerId && (
                          <div style={{ fontSize: 11.5, color: 'var(--kb-umber)', marginTop: 2 }}>
                            Reports to: <strong>{emp.reportingManagerName || emp.reportingManagerId}</strong> ({emp.reportingManagerId})
                          </div>
                        )}
                        {(() => {
                          const directCount = employees.filter((x) => x.reportingManagerId === emp.employeeId).length;
                          return directCount > 0 ? (
                            <div style={{ marginTop: 3 }}>
                              <span className="pill pill-info" style={{ fontSize: 10.5, padding: '1px 7px' }}>
                                Manages {directCount} {directCount === 1 ? 'report' : 'reports'}
                              </span>
                            </div>
                          ) : null;
                        })()}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {empDepts.map((d) => (
                            <span key={d} style={{ fontSize: 12, fontWeight: 600, color: 'var(--kb-cocoa)', background: 'var(--kb-cream-deep)', padding: '1px 7px', borderRadius: 999 }}>
                              {d}
                            </span>
                          ))}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                          {empDesigs.map((desig) => (
                            <span key={desig} style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', background: 'var(--kb-cream-deep)', padding: '1px 7px', borderRadius: 999 }}>
                              {desig}
                            </span>
                          ))}
                          {isItAgent && (
                            <span className="pill pill-info" style={{ fontSize: 10.5, padding: '1px 7px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Headphones size={10} /> IT Helpdesk
                            </span>
                          )}
                          {isHrAgent && (
                            <span className="pill pill-success" style={{ fontSize: 10.5, padding: '1px 7px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <LifeBuoy size={10} /> HR Helpdesk
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div>{emp.officialEmail || emp.personalEmail || <span style={{ color: 'var(--kb-taupe)' }}>Not set</span>}</div>
                        <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                          {emp.loginAccount ? (
                            <>
                              <span className="pill pill-success" style={{ fontSize: 11, padding: '2px 7px' }}>
                                Login Active ({emp.loginAccount.role})
                              </span>
                              {canManageEmployeeLogin(emp) && (
                                revealedPasswords[emp.employeeId] ? (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 6, padding: '1px 6px', fontSize: 11.5 }}>
                                    <code>{revealedPasswords[emp.employeeId]}</code>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard?.writeText(revealedPasswords[emp.employeeId]);
                                        addToast({ variant: 'live', title: 'Copied', message: 'Password copied.' });
                                      }}
                                      title="Copy password"
                                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 1, display: 'inline-flex', color: 'var(--kb-text)' }}
                                    >
                                      <Copy size={11} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleRevealPassword(emp)}
                                      title="Hide password"
                                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 1, display: 'inline-flex', color: 'var(--kb-text-muted)' }}
                                    >
                                      <EyeOff size={11} />
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: '2px 7px', fontSize: 11, height: 'auto', minHeight: 0 }}
                                    disabled={revealingEmpId === emp.employeeId}
                                    onClick={() => handleToggleRevealPassword(emp)}
                                    title={emp.loginAccount.hasSavedPassword ? 'View saved password' : 'Set & save a viewable password'}
                                  >
                                    <Eye size={11} /> {revealingEmpId === emp.employeeId ? '...' : (emp.loginAccount.hasSavedPassword ? 'Show PW' : 'View / Set PW')}
                                  </button>
                                )
                              )}
                            </>
                          ) : (
                            <span className="pill pill-neutral" style={{ fontSize: 11, padding: '2px 7px' }}>
                              No Login
                            </span>
                          )}
                        </div>
                      </td>
                      <td>{emp.deviceUserId ? <span className="pill pill-info">PIN {emp.deviceUserId}</span> : '--'}</td>
                      <td><span className={`pill ${emp.status === 'active' ? 'pill-success' : 'pill-warning'}`}>{emp.status}</span></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Link to={`/profile/${emp.employeeId}`} className="btn btn-secondary btn-sm" title="Full Profile">
                            <Eye size={13} /> Profile
                          </Link>
                          {canManageEmployeeLogin(emp) && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              title="Set, View or Reset Login Password"
                              onClick={() => openLoginSetupModal(emp)}
                            >
                              <KeyRound size={13} /> {emp.loginAccount ? 'Reset PW' : 'Set Login'}
                            </button>
                          )}
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditModal(emp)}>
                            <Edit2 size={13} />
                          </button>
                          {emp.status === 'active' && (
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeactivate(emp)}>
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'mappings' && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Z900 Biometric Device Mappings</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Employee ID</th><th>Device</th><th>Z900 User PIN</th><th>Branch</th><th>Action</th></tr></thead>
              <tbody>
                {mappings.map((m) => (
                  <tr key={m._id}>
                    <td><strong>{m.employeeName}</strong></td>
                    <td>{m.employeeId}</td>
                    <td>{m.deviceId}</td>
                    <td><span className="pill pill-info">{m.deviceUserId}</span></td>
                    <td>{m.branchId}</td>
                    <td>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteMapping(m._id)}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'org' && (
        <div className="two-col-grid">
          <div className="card">
            <div className="card-header"><h3 className="card-title">Departments</h3></div>
            <div className="card-body">
              <form onSubmit={handleAddDepartment} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <input className="input" style={{ flex: 1 }} required placeholder="New department name..." value={deptName} onChange={(e) => setDeptName(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-sm">Add</button>
              </form>
              {orgMeta.departments.map((d) => (
                <div
                  key={d._id}
                  style={{
                    padding: '8px 0',
                    borderBottom: '1px solid var(--kb-cream-deep)',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  {editingDeptId === d._id ? (
                    <>
                      <input
                        className="input"
                        style={{ flex: 1, padding: '5px 10px', fontSize: 13 }}
                        value={editingDeptValue}
                        onChange={(e) => setEditingDeptValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveDepartmentEdit(d);
                          } else if (e.key === 'Escape') {
                            setEditingDeptId(null);
                          }
                        }}
                        autoFocus
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={savingOrgId === d._id || !editingDeptValue.trim()}
                          onClick={() => handleSaveDepartmentEdit(d)}
                          title="Save department name"
                        >
                          <Check size={13} /> Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingDeptId(null)}
                          title="Cancel edit"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span>{d.name}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={savingOrgId === d._id}
                          onClick={() => {
                            setEditingDeptId(d._id);
                            setEditingDeptValue(d.name);
                          }}
                          title={`Edit ${d.name}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={savingOrgId === d._id}
                          onClick={() => handleDeleteDepartment(d)}
                          title={`Delete ${d.name}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-header"><h3 className="card-title">Designations</h3></div>
            <div className="card-body">
              <form onSubmit={handleAddDesignation} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <input className="input" style={{ flex: 1 }} required placeholder="New designation title..." value={desigTitle} onChange={(e) => setDesigTitle(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-sm">Add</button>
              </form>
              {orgMeta.designations.map((d) => (
                <div
                  key={d._id}
                  style={{
                    padding: '8px 0',
                    borderBottom: '1px solid var(--kb-cream-deep)',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  {editingDesigId === d._id ? (
                    <>
                      <input
                        className="input"
                        style={{ flex: 1, padding: '5px 10px', fontSize: 13 }}
                        value={editingDesigValue}
                        onChange={(e) => setEditingDesigValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveDesignationEdit(d);
                          } else if (e.key === 'Escape') {
                            setEditingDesigId(null);
                          }
                        }}
                        autoFocus
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={savingOrgId === d._id || !editingDesigValue.trim()}
                          onClick={() => handleSaveDesignationEdit(d)}
                          title="Save designation title"
                        >
                          <Check size={13} /> Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingDesigId(null)}
                          title="Cancel edit"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span>{d.title}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={savingOrgId === d._id}
                          onClick={() => {
                            setEditingDesigId(d._id);
                            setEditingDesigValue(d.title);
                          }}
                          title={`Edit ${d.title}`}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={savingOrgId === d._id}
                          onClick={() => handleDeleteDesignation(d)}
                          title={`Delete ${d.title}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal open={empModalOpen} onClose={() => setEmpModalOpen(false)} title={editingEmployee ? `Edit ${editingEmployee.employeeName}` : 'Employee Onboarding Form'}>
        <form onSubmit={handleSaveEmployee} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Full Name *</label>
              <input className="input" required value={empForm.employeeName} onChange={(e) => setEmpForm((p) => ({ ...p, employeeName: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Employee ID (auto if blank)</label>
              <input className="input" disabled={Boolean(editingEmployee)} value={empForm.employeeId} onChange={(e) => setEmpForm((p) => ({ ...p, employeeId: e.target.value }))} placeholder="e.g. EMP-010" />
            </div>
            <div className="form-field">
              <label>Official Email</label>
              <input className="input" type="email" value={empForm.officialEmail} onChange={(e) => setEmpForm((p) => ({ ...p, officialEmail: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Personal Email</label>
              <input className="input" type="email" value={empForm.personalEmail} onChange={(e) => setEmpForm((p) => ({ ...p, personalEmail: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Mobile Number</label>
              <input className="input" value={empForm.mobileNumber} onChange={(e) => setEmpForm((p) => ({ ...p, mobileNumber: e.target.value }))} />
            </div>
            <div className="form-field" style={{ gridColumn: '1 / -1' }}>
              <label>Departments * (Add one or more)</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {(empForm.departments || []).map((dept) => (
                  <span
                    key={dept}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      background: 'var(--kb-cream-deep)',
                      color: 'var(--kb-strawberry)',
                      border: '1px solid var(--kb-sand)',
                      borderRadius: 999,
                      padding: '3px 10px',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {dept}
                    <button
                      type="button"
                      onClick={() => removeOrgTag('departments', dept)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--kb-strawberry)', padding: 0, display: 'inline-flex' }}
                      title={`Remove ${dept}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) addOrgTag('departments', e.target.value);
                  }}
                >
                  <option value="">+ Quick add department...</option>
                  {orgMeta.departments.map((d) => (
                    <option key={d._id} value={d.name}>{d.name}</option>
                  ))}
                </select>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 160 }}
                  list="dept-list"
                  placeholder="Or type custom department..."
                  value={deptInput}
                  onChange={(e) => setDeptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addOrgTag('departments', deptInput);
                    }
                  }}
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => addOrgTag('departments', deptInput)}>
                  <Plus size={13} /> Add Dept
                </button>
              </div>
              <datalist id="dept-list">
                {orgMeta.departments.map((d) => <option key={d._id} value={d.name} />)}
              </datalist>
            </div>

            <div className="form-field" style={{ gridColumn: '1 / -1' }}>
              <label>Designations * (Assign dual roles e.g. Software Engineer + IT Helpdesk)</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {(empForm.designations || []).map((desig) => (
                  <span
                    key={desig}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      background: IT_TAG_REGEX.test(desig) ? 'var(--kb-strawberry-tint)' : 'var(--kb-cream-deep)',
                      color: IT_TAG_REGEX.test(desig) ? 'var(--kb-danger)' : 'var(--kb-cocoa)',
                      border: `1px solid ${IT_TAG_REGEX.test(desig) ? 'var(--kb-danger-border)' : 'var(--kb-sand)'}`,
                      borderRadius: 999,
                      padding: '3px 10px',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {desig}
                    <button
                      type="button"
                      onClick={() => removeOrgTag('designations', desig)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', padding: 0, display: 'inline-flex' }}
                      title={`Remove ${desig}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) addOrgTag('designations', e.target.value);
                  }}
                >
                  <option value="">+ Quick add designation...</option>
                  {orgMeta.designations.map((d) => (
                    <option key={d._id} value={d.title}>{d.title}</option>
                  ))}
                  {!orgMeta.designations.some((d) => d.title.toLowerCase() === 'it helpdesk') && (
                    <option value="IT Helpdesk">IT Helpdesk</option>
                  )}
                  {!orgMeta.designations.some((d) => d.title.toLowerCase() === 'hr helpdesk') && (
                    <option value="HR Helpdesk">HR Helpdesk</option>
                  )}
                </select>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 160 }}
                  list="desig-list"
                  placeholder="Or type designation..."
                  value={desigInput}
                  onChange={(e) => setDesigInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addOrgTag('designations', desigInput);
                    }
                  }}
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => addOrgTag('designations', desigInput)}>
                  <Plus size={13} /> Add Role
                </button>
              </div>
              <datalist id="desig-list">
                {orgMeta.designations.map((d) => <option key={d._id} value={d.title} />)}
              </datalist>
            </div>

            <div className="form-field" style={{ gridColumn: '1 / -1', background: 'var(--kb-cream-deep)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13, color: 'var(--kb-cocoa)', margin: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(empForm.isItHelpdeskAgent || hasItSupportRoleTags(empForm.departments, empForm.designations))}
                  onChange={(e) => setEmpForm((p) => ({ ...p, isItHelpdeskAgent: e.target.checked }))}
                />
                <Headphones size={15} />
                Grant IT Helpdesk Dashboard Access (View, Claim &amp; Solve All Company Tickets)
              </label>
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 4 }}>
                Automatically enabled when an employee has an IT Support / IT Helpdesk department or designation alongside any other role (e.g. Software Engineer + IT Helpdesk).
              </div>
            </div>

            <div className="form-field" style={{ gridColumn: '1 / -1', background: 'var(--kb-qualified-soft)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--kb-qualified-border)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13, color: 'var(--kb-qualified)', margin: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(empForm.isHrHelpdeskAgent || hasHrSupportRoleTags(empForm.departments, empForm.designations))}
                  onChange={(e) => setEmpForm((p) => ({ ...p, isHrHelpdeskAgent: e.target.checked }))}
                />
                <LifeBuoy size={15} />
                Grant HR Helpdesk Dashboard Access (View, Claim &amp; Resolve Employee HR Tickets)
              </label>
              <div style={{ fontSize: 11.5, color: 'var(--kb-qualified)', marginTop: 4 }}>
                Automatically enabled for HR / Human Resources / HR Helpdesk assignments or dual-role HR coordinators.
              </div>
            </div>
            {!['super_admin', 'ceo', 'manager', 'branch_manager'].includes(
              String(empForm.assignedRole || editingEmployee?.loginAccount?.role || editingEmployee?.assignedRole || 'employee').toLowerCase()
            ) && (
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>Reporting Manager (Assign under an Existing Employee)</label>
                <select
                  className="select"
                  value={empForm.reportingManagerId || ''}
                  onChange={(e) => setEmpForm((p) => ({ ...p, reportingManagerId: e.target.value }))}
                >
                  <option value="">None (Direct to Main Manager / CEO)</option>
                  {employees
                    .filter((candidate) => {
                      if (candidate.employeeId === editingEmployee?.employeeId) return false;
                      if (candidate.status === 'separated' || candidate.status === 'terminated') return false;
                      const currentTargetRole = String(
                        empForm.assignedRole || editingEmployee?.loginAccount?.role || editingEmployee?.assignedRole || 'employee'
                      ).toLowerCase();
                      const candidateRole = String(
                        candidate.loginAccount?.role || candidate.assignedRole || 'employee'
                      ).toLowerCase();
                      if (currentTargetRole === 'hr' || currentTargetRole === 'hr_admin') {
                        return ['ceo', 'manager', 'branch_manager'].includes(candidateRole);
                      }
                      return true;
                    })
                    .map((candidate) => (
                      <option key={candidate.employeeId} value={candidate.employeeId}>
                        {candidate.employeeName} ({candidate.employeeId} • {candidate.designation || candidate.department})
                      </option>
                    ))}
                </select>
                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 4 }}>
                  If assigned under an existing employee, that Reporting Manager approves their Leaves, Comp-Off, Reimbursement, PIP, and Resignation (while Main Manager, CEO &amp; HR retain view-only oversight).
                </div>
              </div>
            )}
            {editingEmployee && isManagement && !['super_admin', 'ceo', 'manager'].includes(editingEmployee.assignedRole) && (
              <div className="form-field">
                <label>Portal Role</label>
                <select className="select" value={empForm.assignedRole} onChange={(e) => setEmpForm((p) => ({ ...p, assignedRole: e.target.value }))}>
                  <option value="employee">Employee</option>
                  <option value="hr">HR</option>
                  {isSuperAdmin && <option value="manager">Manager</option>}
                  {isSuperAdmin && <option value="ceo">CEO</option>}
                </select>
              </div>
            )}
            <div className="form-field">
              <label>Joining Date</label>
              <input className="input" type="date" value={empForm.joiningDate} onChange={(e) => setEmpForm((p) => ({ ...p, joiningDate: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Employment Type</label>
              <select className="select" value={empForm.employmentType} onChange={(e) => setEmpForm((p) => ({ ...p, employmentType: e.target.value }))}>
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Intern">Intern</option>
              </select>
            </div>
            <div className="form-field">
              <label>Z900 Biometric User ID</label>
              <input className="input" value={empForm.deviceUserId} onChange={(e) => setEmpForm((p) => ({ ...p, deviceUserId: e.target.value }))} placeholder="e.g. 8" />
            </div>
            {!editingEmployee && devices.length > 0 && (
              <div className="form-field">
                <label>Biometric Terminal</label>
                <select className="select" value={empForm.deviceId} onChange={(e) => setEmpForm((p) => ({ ...p, deviceId: e.target.value }))}>
                  <option value="">None</option>
                  {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.deviceName}</option>)}
                </select>
              </div>
            )}
            <div className="form-field">
              <label>Shift Start / End</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input" type="time" value={empForm.shiftStart} onChange={(e) => setEmpForm((p) => ({ ...p, shiftStart: e.target.value }))} />
                <input className="input" type="time" value={empForm.shiftEnd} onChange={(e) => setEmpForm((p) => ({ ...p, shiftEnd: e.target.value }))} />
              </div>
            </div>
          </div>

          {!editingEmployee && (
            <div style={{ background: 'var(--kb-cream-deep)', padding: 12, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
                <input type="checkbox" checked={empForm.createLoginAccount} onChange={(e) => setEmpForm((p) => ({ ...p, createLoginAccount: e.target.checked }))} />
                Create HRMS Login Account for this Employee
              </label>
              {empForm.createLoginAccount && (
                <div className="form-grid" style={{ marginTop: 10 }}>
                  <div className="form-field">
                    <label>Role</label>
                    <select className="select" value={empForm.assignedRole} onChange={(e) => setEmpForm((p) => ({ ...p, assignedRole: e.target.value }))}>
                      <option value="employee">Employee</option>
                      {isManagement && <option value="hr">HR</option>}
                      {isSuperAdmin && <option value="manager">Manager</option>}
                      {isSuperAdmin && <option value="ceo">CEO</option>}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Initial Password (visible — edit or generate)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        type={showOnboardPassword ? 'text' : 'password'}
                        placeholder="Leave blank to auto-generate"
                        value={empForm.initialPassword}
                        onChange={(e) => setEmpForm((p) => ({ ...p, initialPassword: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowOnboardPassword((v) => !v)}
                        title={showOnboardPassword ? 'Hide password' : 'Show password'}
                      >
                        {showOnboardPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEmpForm((p) => ({ ...p, initialPassword: makeReadablePassword() }))}
                        title="Generate random password"
                      >
                        <RefreshCw size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEmpModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Employee'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={mapModalOpen} onClose={() => setMapModalOpen(false)} title="Map Employee to Z900 PIN">
        <form onSubmit={handleCreateMapping} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-field">
            <label>Employee</label>
            <select className="select" required value={mapForm.employeeId} onChange={(e) => setMapForm((p) => ({ ...p, employeeId: e.target.value }))}>
              {employees.map((e) => <option key={e.employeeId} value={e.employeeId}>{e.employeeName} ({e.employeeId})</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>Biometric Device</label>
            <select className="select" required value={mapForm.deviceId} onChange={(e) => setMapForm((p) => ({ ...p, deviceId: e.target.value }))}>
              {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.deviceName}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>Z900 User ID (PIN)</label>
            <input className="input" required value={mapForm.deviceUserId} onChange={(e) => setMapForm((p) => ({ ...p, deviceUserId: e.target.value }))} />
          </div>
          <button type="submit" className="btn btn-primary">Save Mapping</button>
        </form>
      </Modal>

      <Modal open={Boolean(loginModalEmp)} onClose={() => setLoginModalEmp(null)} title={`Set / Reset Login Access: ${loginModalEmp?.employeeName || ''}`}>
        {loginModalEmp && (
          <form onSubmit={handleSaveEmployeeLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner-info" style={{ marginBottom: 0 }}>
              <KeyRound size={16} />
              <span>
                {loginHasExistingSavedPw
                  ? <>Showing the current saved password for <strong>{loginModalEmp.employeeName}</strong> ({loginModalEmp.employeeId}). You can copy it, edit it, or generate a new one.</>
                  : loginModalEmp.loginAccount
                  ? <><strong>{loginModalEmp.employeeName}</strong> ({loginModalEmp.employeeId}) already has a legacy one-way hashed login. Save a password below once to store and view it anytime.</>
                  : <>Configure login email &amp; password for <strong>{loginModalEmp.employeeName}</strong> ({loginModalEmp.employeeId}). Once saved, you can view and copy it anytime.</>}
              </span>
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label>Official Login Email *</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Username</label>
                <input
                  className="input"
                  value={loginForm.username}
                  onChange={(e) => setLoginForm((p) => ({ ...p, username: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Role</label>
                <select
                  className="select"
                  value={loginForm.role}
                  onChange={(e) => setLoginForm((p) => ({ ...p, role: e.target.value }))}
                >
                  <option value="employee">Employee</option>
                  {isManagement && <option value="hr">HR</option>}
                  {isSuperAdmin && <option value="manager">Manager</option>}
                  {isSuperAdmin && <option value="ceo">CEO</option>}
                </select>
              </div>
              <div className="form-field">
                <label>Password (min 8 chars, visible)</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={loginForm.password}
                    onChange={(e) => setLoginForm((p) => ({ ...p, password: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowSetupPassword((v) => !v)}
                    title={showSetupPassword ? 'Hide' : 'Show'}
                  >
                    {showSetupPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setLoginForm((p) => ({ ...p, password: makeReadablePassword() }))}
                    title="Generate new password"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setLoginModalEmp(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={savingLogin}>
                {savingLogin ? 'Saving...' : 'Save Password & Show Credentials'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(generatedCreds)} onClose={() => setGeneratedCreds(null)} title="Member Login Credentials Generated">
        {generatedCreds && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="banner banner-info" style={{ marginBottom: 0 }}>
              <KeyRound size={16} />
              <span>Share these login credentials with <strong>{generatedCreds.name}</strong>. They can sign in using their Employee ID, Username, or Email.</span>
            </div>
            <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 14, fontSize: 13.5, display: 'grid', gap: 6 }}>
              <div><strong>Employee ID (Login ID):</strong> <code>{generatedCreds.employeeId}</code></div>
              <div><strong>Username:</strong> <code>{generatedCreds.username}</code></div>
              <div><strong>Email:</strong> <code>{generatedCreds.email}</code></div>
              <div><strong>Generated Password:</strong> <code>{generatedCreds.password}</code></div>
              <div><strong>Designation:</strong> {generatedCreds.designation} ({generatedCreds.role})</div>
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
