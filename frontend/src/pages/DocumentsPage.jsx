import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Folder,
  FolderLock,
  FolderOpen,
  History,
  Layers,
  RefreshCw,
  Search,
  Upload,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

function getStatusPillClass(status) {
  if (status === 'VERIFIED') return 'pill-success';
  if (status === 'REJECTED') return 'pill-danger';
  return 'pill-warning';
}

function formatBytes(bytes = 0) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function isPreviewable(mimeType = '') {
  return mimeType === 'application/pdf' || String(mimeType).startsWith('image/');
}

export default function DocumentsPage() {
  const { isHrOrManagement } = useAuth();
  const { addToast } = useToast();

  const [docs, setDocs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);

  // Filters & view mode
  const [viewMode, setViewMode] = useState('folders'); // 'folders' | 'list'
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [expandedEmployees, setExpandedEmployees] = useState({});
  const [expandAllEmployees, setExpandAllEmployees] = useState(false);

  // Upload modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({
    employeeId: '',
    category: 'Other Documents',
    title: '',
    description: '',
    issueDate: '',
    expiryDate: '',
    autoVerify: false,
  });

  // Replace version modal state
  const [replaceTarget, setReplaceTarget] = useState(null);
  const [replaceFile, setReplaceFile] = useState(null);
  const [replaceNotes, setReplaceNotes] = useState('');
  const [replacing, setReplacing] = useState(false);

  // Verify / Reject modal state
  const [verifyTarget, setVerifyTarget] = useState(null); // { doc, nextStatus }
  const [verifyRemarks, setVerifyRemarks] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Versions modal state
  const [verOpen, setVerOpen] = useState(false);
  const [versionsData, setVersionsData] = useState(null);

  // Preview modal state
  const [previewData, setPreviewData] = useState(null); // { doc, url, mimeType }

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listDocuments();
      const loadedDocs = res.data || [];
      setDocs(loadedDocs);
      setCategories(res.categories || []);
      if (isHrOrManagement) {
        let empList = Array.isArray(res.employees) ? res.employees : [];
        if (!empList.length) {
          const empRes = await api.listEmployees({ limit: 500 });
          empList = (empRes.data || []).map((e) => ({
            employeeId: e.employeeId,
            employeeName: e.employeeName,
            department: e.department || e.departments?.[0] || 'General',
            departments: e.departments || [e.department || 'General'],
            designation: e.designation || '',
            status: e.status,
          }));
        }
        setEmployees(empList);
        const depts = Array.isArray(res.departments) && res.departments.length
          ? res.departments
          : Array.from(new Set(empList.map((e) => e.department || 'General'))).sort((a, b) =>
              a.localeCompare(b)
            );
        setDepartments(depts);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Document Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [isHrOrManagement, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Cleanup preview ObjectURL
  useEffect(() => {
    return () => {
      if (previewData?.url) {
        URL.revokeObjectURL(previewData.url);
      }
    };
  }, [previewData]);

  const openUploadForEmployee = (employeeId = '') => {
    setFile(null);
    setForm({
      employeeId: employeeId || '',
      category: categories[0] || 'Other Documents',
      title: '',
      description: '',
      issueDate: '',
      expiryDate: '',
      autoVerify: false,
    });
    setUploadOpen(true);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', form.category);
      fd.append('title', form.title);
      if (form.employeeId) fd.append('employeeId', form.employeeId);
      if (form.description) fd.append('description', form.description);
      if (form.issueDate) fd.append('issueDate', form.issueDate);
      if (form.expiryDate) fd.append('expiryDate', form.expiryDate);
      if (isHrOrManagement && form.autoVerify) fd.append('autoVerify', 'true');

      await api.uploadDocument(fd);
      addToast({ variant: 'live', title: 'Document Uploaded', message: 'Stored securely.' });
      setUploadOpen(false);
      setFile(null);
      if (form.employeeId) {
        setExpandedEmployees((prev) => ({ ...prev, [form.employeeId]: true }));
      }
      await loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Upload Failed', message: err.message });
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceSubmit = async (e) => {
    e.preventDefault();
    if (!replaceTarget || !replaceFile) return;
    setReplacing(true);
    try {
      const fd = new FormData();
      fd.append('file', replaceFile);
      if (replaceNotes.trim()) fd.append('changeNotes', replaceNotes.trim());
      await api.replaceDocumentVersion(replaceTarget._id, fd);
      addToast({ variant: 'live', title: 'Version Updated', message: 'New file version uploaded cleanly.' });
      setReplaceTarget(null);
      setReplaceFile(null);
      setReplaceNotes('');
      await loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Replace Failed', message: err.message });
    } finally {
      setReplacing(false);
    }
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setVerifying(true);
    try {
      await api.verifyDocument(verifyTarget.doc._id, {
        verificationStatus: verifyTarget.nextStatus,
        verificationRemarks: verifyRemarks.trim(),
      });
      addToast({
        variant: 'live',
        title: `Document ${verifyTarget.nextStatus}`,
        message: `${verifyTarget.doc.title} marked ${verifyTarget.nextStatus.toLowerCase()}.`,
      });
      setVerifyTarget(null);
      setVerifyRemarks('');
      await loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Verification Failed', message: err.message });
    } finally {
      setVerifying(false);
    }
  };

  const handleDownload = async (doc, version = null) => {
    try {
      const blob = await api.downloadDocumentBlob(doc._id, version);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  const handlePreview = async (doc) => {
    try {
      const blob = await api.downloadDocumentBlob(doc._id);
      const typedBlob = doc.mimeType ? new Blob([blob], { type: doc.mimeType }) : blob;
      const url = URL.createObjectURL(typedBlob);
      setPreviewData({ doc, url, mimeType: doc.mimeType || '' });
    } catch (err) {
      addToast({ variant: 'error', title: 'Preview Failed', message: err.message });
    }
  };

  const closePreview = () => {
    if (previewData?.url) URL.revokeObjectURL(previewData.url);
    setPreviewData(null);
  };

  const openVersions = async (doc) => {
    try {
      const res = await api.getDocumentVersions(doc._id);
      setVersionsData(res.data);
      setVerOpen(true);
    } catch (err) {
      addToast({ variant: 'error', title: 'Versions Error', message: err.message });
    }
  };

  const toggleEmployeeFolder = (employeeId, currentExpanded) => {
    setExpandedEmployees((prev) => ({
      ...prev,
      [employeeId]: !currentExpanded,
    }));
  };

  // Client-side filtered documents (instant filtering)
  const searchLower = searchQuery.trim().toLowerCase();

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (departmentFilter && (d.department || 'General') !== departmentFilter) return false;
      if (categoryFilter && d.category !== categoryFilter) return false;
      if (statusFilter && d.verificationStatus !== statusFilter) return false;
      if (searchLower) {
        const hay = `${d.employeeName || ''} ${d.employeeId || ''} ${d.department || ''} ${d.title || ''} ${d.category || ''} ${d.originalName || ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });
  }, [docs, departmentFilter, categoryFilter, statusFilter, searchLower]);

  // Group docs by employeeId for fast lookup
  const docsByEmployee = useMemo(() => {
    const map = new Map();
    for (const d of filteredDocs) {
      const list = map.get(d.employeeId) || [];
      list.push(d);
      map.set(d.employeeId, list);
    }
    return map;
  }, [filteredDocs]);

  // All unfiltered docs count per department / employee for badge stats
  const allDocsByEmployee = useMemo(() => {
    const map = new Map();
    for (const d of docs) {
      const list = map.get(d.employeeId) || [];
      list.push(d);
      map.set(d.employeeId, list);
    }
    return map;
  }, [docs]);

  // Department -> Employee Folders structure for HR / Management
  const departmentSections = useMemo(() => {
    if (!isHrOrManagement) return [];

    const hasDocLevelFilter = Boolean(categoryFilter || statusFilter);
    const sectionMap = new Map();

    for (const emp of employees) {
      const dept = emp.department || 'General';
      if (departmentFilter && dept !== departmentFilter) continue;

      const empFilteredDocs = docsByEmployee.get(emp.employeeId) || [];
      const empAllDocs = allDocsByEmployee.get(emp.employeeId) || [];

      if (searchLower) {
        const empMatches = `${emp.employeeName || ''} ${emp.employeeId || ''} ${emp.designation || ''} ${dept}`.toLowerCase().includes(searchLower);
        if (!empMatches && empFilteredDocs.length === 0) continue;
      }

      if (hasDocLevelFilter && empFilteredDocs.length === 0) {
        continue;
      }

      let sec = sectionMap.get(dept);
      if (!sec) {
        sec = {
          department: dept,
          employees: [],
          totalDocs: 0,
          verifiedDocs: 0,
          pendingDocs: 0,
        };
        sectionMap.set(dept, sec);
      }

      const displayDocs = hasDocLevelFilter || searchLower ? empFilteredDocs : empAllDocs;
      sec.employees.push({
        ...emp,
        docs: displayDocs,
        verifiedCount: displayDocs.filter((x) => x.verificationStatus === 'VERIFIED').length,
        pendingCount: displayDocs.filter((x) => x.verificationStatus === 'PENDING').length,
        rejectedCount: displayDocs.filter((x) => x.verificationStatus === 'REJECTED').length,
      });
      sec.totalDocs += displayDocs.length;
      sec.verifiedDocs += displayDocs.filter((x) => x.verificationStatus === 'VERIFIED').length;
      sec.pendingDocs += displayDocs.filter((x) => x.verificationStatus === 'PENDING').length;
    }

    return Array.from(sectionMap.values()).sort((a, b) => a.department.localeCompare(b.department));
  }, [
    isHrOrManagement,
    employees,
    docsByEmployee,
    allDocsByEmployee,
    departmentFilter,
    categoryFilter,
    statusFilter,
    searchLower,
  ]);

  // Summary metrics
  const summary = useMemo(() => {
    const verified = docs.filter((d) => d.verificationStatus === 'VERIFIED').length;
    const pending = docs.filter((d) => d.verificationStatus === 'PENDING').length;
    const rejected = docs.filter((d) => d.verificationStatus === 'REJECTED').length;
    const coveredEmployees = new Set(docs.map((d) => d.employeeId)).size;
    return {
      total: docs.length,
      verified,
      pending,
      rejected,
      coveredEmployees,
      totalEmployees: employees.length,
    };
  }, [docs, employees]);

  const deptCounts = useMemo(() => {
    const counts = {};
    for (const emp of employees) {
      const dept = emp.department || 'General';
      counts[dept] = (counts[dept] || 0) + 1;
    }
    return counts;
  }, [employees]);

  const renderDocActions = (doc) => (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {isPreviewable(doc.mimeType) && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handlePreview(doc)}>
          <Eye size={12} /> Preview
        </button>
      )}
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleDownload(doc)}>
        <Download size={12} /> Download
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openVersions(doc)}>
        <History size={12} /> v{doc.currentVersion}
      </button>
      {isHrOrManagement && (
        <>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setReplaceTarget(doc);
              setReplaceFile(null);
              setReplaceNotes('');
            }}
          >
            <Upload size={12} /> Replace
          </button>
          {doc.verificationStatus !== 'VERIFIED' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setVerifyTarget({ doc, nextStatus: 'VERIFIED' });
                setVerifyRemarks(doc.verificationRemarks || '');
              }}
            >
              <CheckCircle2 size={12} /> Verify
            </button>
          )}
          {doc.verificationStatus !== 'REJECTED' && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                setVerifyTarget({ doc, nextStatus: 'REJECTED' });
                setVerifyRemarks(doc.verificationRemarks || '');
              }}
            >
              <XCircle size={12} /> Reject
            </button>
          )}
        </>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top KPI Summary */}
      <div className="kpi-grid" style={{ marginBottom: 0 }}>
        <div className="kpi-card kpi-card-accent">
          <div className="kpi-top">
            <span>{isHrOrManagement ? 'Total Documents' : 'My Documents'}</span>
            <FolderLock size={16} color="var(--kb-coral)" />
          </div>
          <div className="kpi-value">{summary.total}</div>
          <div className="kpi-sub">
            {isHrOrManagement
              ? `${summary.coveredEmployees} / ${summary.totalEmployees} employee(s) with docs`
              : 'Private encrypted files'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>Verified</span>
            <CheckCircle2 size={16} color="var(--kb-success)" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--kb-success)' }}>
            {summary.verified}
          </div>
          <div className="kpi-sub">Approved by HR / Management</div>
        </div>

        <div
          className="kpi-card"
          onClick={() => setStatusFilter((prev) => (prev === 'PENDING' ? '' : 'PENDING'))}
          style={{ cursor: 'pointer' }}
          title="Click to filter Pending verification"
        >
          <div className="kpi-top">
            <span>Pending Verification</span>
            <FileText size={16} color="var(--kb-warning)" />
          </div>
          <div className="kpi-value" style={{ color: 'var(--kb-warning)' }}>
            {summary.pending}
          </div>
          <div className="kpi-sub">
            {statusFilter === 'PENDING' ? 'Showing pending only (click to clear)' : 'Click to filter pending'}
          </div>
        </div>

        {isHrOrManagement && (
          <div className="kpi-card">
            <div className="kpi-top">
              <span>Departments</span>
              <Building2 size={16} color="var(--kb-cocoa)" />
            </div>
            <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>
              {departments.length}
            </div>
            <div className="kpi-sub">Click any department pill below</div>
          </div>
        )}
      </div>

      {/* Filters, Search & View Controls */}
      <div className="card">
        <div className="card-body" style={{ padding: '16px 20px' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              {isHrOrManagement ? (
                <>
                  <button
                    type="button"
                    className={`tab-btn ${viewMode === 'folders' ? 'active' : ''}`}
                    onClick={() => setViewMode('folders')}
                  >
                    <Users size={15} />
                    Department &amp; Employee Folders
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${viewMode === 'list' ? 'active' : ''}`}
                    onClick={() => setViewMode('list')}
                  >
                    <Layers size={15} />
                    All Documents Table ({filteredDocs.length})
                  </button>
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FolderLock size={17} color="var(--kb-strawberry)" />
                  <h3 className="card-title">My Private Documents</h3>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {isHrOrManagement && viewMode === 'folders' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setExpandAllEmployees((p) => !p);
                    setExpandedEmployees({});
                  }}
                >
                  {expandAllEmployees ? 'Collapse All Folders' : 'Expand All Folders'}
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadData} disabled={loading}>
                <RefreshCw size={14} /> Refresh
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openUploadForEmployee('')}
              >
                <Upload size={14} /> Upload Document
              </button>
            </div>
          </div>

          {/* Search & Dropdown Filters */}
          <div className="analytics-filter-grid">
            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                {isHrOrManagement ? 'Employee / Document Search' : 'Search Documents'}
              </label>
              <div style={{ position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--kb-umber)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  className="input"
                  style={{ width: '100%', paddingLeft: 32 }}
                  placeholder={isHrOrManagement ? 'Employee name, EMP-ID, title...' : 'Title, category, filename...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            {isHrOrManagement && (
              <div>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                  Department
                </label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                >
                  <option value="">All Departments ({employees.length})</option>
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept} ({deptCounts[dept] || 0})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                Category
              </label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                Verification Status
              </label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="VERIFIED">Verified</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
          </div>

          {/* Clickable Department Quick-Switch Pills for HR / Management */}
          {isHrOrManagement && departments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
              <button
                type="button"
                className={`toggle-chip ${departmentFilter === '' ? 'active' : ''}`}
                onClick={() => setDepartmentFilter('')}
              >
                All Departments ({employees.length})
              </button>
              {departments.map((dept) => (
                <button
                  key={dept}
                  type="button"
                  className={`toggle-chip ${departmentFilter === dept ? 'active' : ''}`}
                  onClick={() => setDepartmentFilter((prev) => (prev === dept ? '' : dept))}
                >
                  {dept} ({deptCounts[dept] || 0})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      {isHrOrManagement && viewMode === 'folders' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {departmentSections.length === 0 ? (
            <div className="card">
              <div className="empty-state">
                {loading
                  ? 'Loading department and employee document folders...'
                  : 'No employees or documents match the current filters.'}
              </div>
            </div>
          ) : (
            departmentSections.map((sec) => (
              <div key={sec.department} className="card">
                <div className="card-header">
                  <div>
                    <h2 className="card-title card-title-ruled">
                      <Building2 size={16} color="var(--kb-strawberry)" />
                      {sec.department}
                    </h2>
                    <div style={{ marginTop: 6, fontSize: 12, color: 'var(--kb-text-muted)' }}>
                      {sec.employees.length} employee(s) • {sec.totalDocs} document(s)
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <span className="pill pill-success">{sec.verifiedDocs} verified</span>
                    {sec.pendingDocs > 0 && (
                      <span className="pill pill-warning">{sec.pendingDocs} pending</span>
                    )}
                  </div>
                </div>

                <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {sec.employees.map((emp) => {
                    const autoOpen =
                      expandAllEmployees ||
                      Boolean(searchLower) ||
                      Boolean(categoryFilter) ||
                      Boolean(statusFilter);
                    const isExpanded =
                      expandedEmployees[emp.employeeId] !== undefined
                        ? expandedEmployees[emp.employeeId]
                        : autoOpen || emp.docs.length > 0;

                    return (
                      <div
                        key={emp.employeeId}
                        style={{
                          border: '1px solid var(--kb-sand)',
                          borderRadius: 10,
                          overflow: 'hidden',
                          background: 'var(--kb-cream)',
                        }}
                      >
                        {/* Employee Folder Header */}
                        <div
                          onClick={() => toggleEmployeeFolder(emp.employeeId, isExpanded)}
                          style={{
                            padding: '12px 14px',
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            cursor: 'pointer',
                            background: isExpanded ? 'var(--kb-cream-deep)' : 'var(--kb-white)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            {isExpanded ? (
                              <ChevronDown size={16} color="var(--kb-strawberry)" />
                            ) : (
                              <ChevronRight size={16} color="var(--kb-umber)" />
                            )}
                            {emp.docs.length > 0 ? (
                              <FolderOpen size={18} color="var(--kb-strawberry)" />
                            ) : (
                              <Folder size={18} color="var(--kb-umber)" />
                            )}
                            <div>
                              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--kb-cocoa)' }}>
                                {emp.employeeName}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                                {emp.employeeId}
                                {emp.designation ? ` • ${emp.designation}` : ''}
                              </div>
                            </div>
                          </div>

                          <div
                            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className={`pill ${emp.docs.length > 0 ? 'pill-info' : 'pill-neutral'}`}>
                              {emp.docs.length} doc{emp.docs.length === 1 ? '' : 's'}
                            </span>
                            {emp.verifiedCount > 0 && (
                              <span className="pill pill-success">{emp.verifiedCount} verified</span>
                            )}
                            {emp.pendingCount > 0 && (
                              <span className="pill pill-warning">{emp.pendingCount} pending</span>
                            )}
                            {emp.rejectedCount > 0 && (
                              <span className="pill pill-danger">{emp.rejectedCount} rejected</span>
                            )}
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => openUploadForEmployee(emp.employeeId)}
                            >
                              <Upload size={12} /> Upload
                            </button>
                          </div>
                        </div>

                        {/* Employee Documents Drawer */}
                        {isExpanded && (
                          <div style={{ background: 'var(--kb-white)', borderTop: '1px solid var(--kb-sand)' }}>
                            {emp.docs.length === 0 ? (
                              <div
                                style={{
                                  padding: '14px 16px',
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  fontSize: 13,
                                  color: 'var(--kb-text-muted)',
                                }}
                              >
                                <span>No documents uploaded yet for {emp.employeeName}.</span>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openUploadForEmployee(emp.employeeId)}
                                >
                                  <Upload size={12} /> Add First Document
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="analytics-desktop-only table-wrap">
                                  <table className="analytics-table">
                                    <thead>
                                      <tr>
                                        <th>Category</th>
                                        <th>Document Title &amp; File</th>
                                        <th>Dates</th>
                                        <th>Status</th>
                                        <th>Actions</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {emp.docs.map((d) => (
                                        <tr key={d._id}>
                                          <td>
                                            <span className="pill pill-purple">{d.category}</span>
                                          </td>
                                          <td>
                                            <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>{d.title}</div>
                                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                              {d.originalName} • {formatBytes(d.size)}
                                            </div>
                                            {d.description && (
                                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                                                {d.description}
                                              </div>
                                            )}
                                          </td>
                                          <td>
                                            <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                                              Uploaded {new Date(d.createdAt).toLocaleDateString()}
                                            </div>
                                            {d.expiryDate && (
                                              <div style={{ fontSize: 11.5, color: 'var(--kb-warning)' }}>
                                                Exp: {new Date(d.expiryDate).toLocaleDateString()}
                                              </div>
                                            )}
                                          </td>
                                          <td>
                                            <span className={`pill ${getStatusPillClass(d.verificationStatus)}`}>
                                              {d.verificationStatus}
                                            </span>
                                            {d.verificationRemarks && (
                                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 3 }}>
                                                {d.verificationRemarks}
                                              </div>
                                            )}
                                          </td>
                                          <td>{renderDocActions(d)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>

                                {/* Mobile Cards inside Employee Folder */}
                                <div className="analytics-mobile-only" style={{ padding: 12 }}>
                                  {emp.docs.map((d) => (
                                    <div
                                      key={d._id}
                                      style={{
                                        padding: 12,
                                        borderRadius: 8,
                                        border: '1px solid var(--kb-sand)',
                                        background: 'var(--kb-cream)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 8,
                                      }}
                                    >
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                        <div>
                                          <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>{d.title}</div>
                                          <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                            {d.category} • {d.originalName} ({formatBytes(d.size)})
                                          </div>
                                        </div>
                                        <span className={`pill ${getStatusPillClass(d.verificationStatus)}`}>
                                          {d.verificationStatus}
                                        </span>
                                      </div>
                                      {d.verificationRemarks && (
                                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                          Remarks: {d.verificationRemarks}
                                        </div>
                                      )}
                                      {renderDocActions(d)}
                                    </div>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        /* Flat Table View (Employee own documents OR HR "All Documents Table" mode) */
        <div className="card">
          <div className="table-wrap analytics-desktop-only">
            <table className="analytics-table">
              <thead>
                <tr>
                  {isHrOrManagement && <th>Employee &amp; Department</th>}
                  <th>Category</th>
                  <th>Title &amp; File</th>
                  <th>Uploaded</th>
                  <th>Verification</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDocs.length === 0 ? (
                  <tr>
                    <td colSpan={isHrOrManagement ? 6 : 5} className="empty-state">
                      {loading ? 'Loading documents...' : 'No documents match your filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredDocs.map((d) => (
                    <tr key={d._id}>
                      {isHrOrManagement && (
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>{d.employeeName}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                            {d.employeeId} • {d.department || 'General'}
                          </div>
                        </td>
                      )}
                      <td>
                        <span className="pill pill-purple">{d.category}</span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>{d.title}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                          {d.originalName} • {formatBytes(d.size)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                          {new Date(d.createdAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td>
                        <span className={`pill ${getStatusPillClass(d.verificationStatus)}`}>
                          {d.verificationStatus}
                        </span>
                        {d.verificationRemarks && (
                          <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 3 }}>
                            {d.verificationRemarks}
                          </div>
                        )}
                      </td>
                      <td>{renderDocActions(d)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="analytics-mobile-only" style={{ padding: 14 }}>
            {filteredDocs.length === 0 ? (
              <div className="empty-state">
                {loading ? 'Loading documents...' : 'No documents match your filters.'}
              </div>
            ) : (
              filteredDocs.map((d) => (
                <div
                  key={d._id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: '1px solid var(--kb-sand)',
                    background: 'var(--kb-cream)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>{d.title}</div>
                      {isHrOrManagement && (
                        <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                          <User size={11} style={{ display: 'inline', marginRight: 4 }} />
                          {d.employeeName} ({d.employeeId}) • {d.department || 'General'}
                        </div>
                      )}
                      <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                        {d.category} • {d.originalName} ({formatBytes(d.size)})
                      </div>
                    </div>
                    <span className={`pill ${getStatusPillClass(d.verificationStatus)}`}>
                      {d.verificationStatus}
                    </span>
                  </div>
                  {renderDocActions(d)}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Upload Private Document Modal */}
      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Private Employee Document">
        <form onSubmit={handleUpload} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isHrOrManagement && (
            <div className="form-field">
              <label>Employee *</label>
              <select
                className="select"
                required
                value={form.employeeId}
                onChange={(e) => setForm((p) => ({ ...p, employeeId: e.target.value }))}
              >
                <option value="">Select Employee...</option>
                {employees.map((e) => (
                  <option key={e.employeeId} value={e.employeeId}>
                    {e.employeeName} ({e.employeeId}) — {e.department || 'General'}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-grid">
            <div className="form-field">
              <label>Category</label>
              <select
                className="select"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Document Title *</label>
              <input
                className="input"
                required
                placeholder="e.g., Signed Offer Letter"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Issue Date</label>
              <input
                className="input"
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm((p) => ({ ...p, issueDate: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Expiry Date</label>
              <input
                className="input"
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm((p) => ({ ...p, expiryDate: e.target.value }))}
              />
            </div>
          </div>
          <div className="form-field">
            <label>Description</label>
            <input
              className="input"
              placeholder="Optional notes about this document"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label>File (PDF / Image / Office Doc, max 15MB) *</label>
            <input className="input" type="file" required onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
          {isHrOrManagement && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.autoVerify}
                onChange={(e) => setForm((p) => ({ ...p, autoVerify: e.target.checked }))}
              />
              Mark as Verified immediately upon upload
            </label>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Upload Securely'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Replace File Version Modal */}
      <Modal
        open={Boolean(replaceTarget)}
        onClose={() => setReplaceTarget(null)}
        title={replaceTarget ? `Upload New Version — ${replaceTarget.title}` : 'Replace Document'}
      >
        {replaceTarget && (
          <form onSubmit={handleReplaceSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--kb-text-muted)' }}>
              Employee: <strong>{replaceTarget.employeeName}</strong> ({replaceTarget.employeeId}) • Current Version: v{replaceTarget.currentVersion}
            </div>
            <div className="form-field">
              <label>New File *</label>
              <input
                className="input"
                type="file"
                required
                onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="form-field">
              <label>Change Notes</label>
              <input
                className="input"
                placeholder="Reason for updating this file"
                value={replaceNotes}
                onChange={(e) => setReplaceNotes(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setReplaceTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={replacing}>
                {replacing ? 'Uploading...' : `Upload v${(replaceTarget.currentVersion || 1) + 1}`}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Verify / Reject Modal */}
      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title={
          verifyTarget
            ? `${verifyTarget.nextStatus === 'VERIFIED' ? 'Verify' : 'Reject'} Document`
            : 'Document Verification'
        }
      >
        {verifyTarget && (
          <form onSubmit={handleVerifySubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--kb-text-muted)' }}>
              <strong>{verifyTarget.doc.title}</strong> ({verifyTarget.doc.category}) for{' '}
              <strong>{verifyTarget.doc.employeeName}</strong> ({verifyTarget.doc.employeeId})
            </div>
            <div className="form-field">
              <label>Remarks {verifyTarget.nextStatus === 'REJECTED' ? '*' : '(Optional)'}</label>
              <input
                className="input"
                required={verifyTarget.nextStatus === 'REJECTED'}
                placeholder={
                  verifyTarget.nextStatus === 'REJECTED'
                    ? 'Explain why this document needs correction/re-upload'
                    : 'Optional verification note'
                }
                value={verifyRemarks}
                onChange={(e) => setVerifyRemarks(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setVerifyTarget(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className={`btn ${verifyTarget.nextStatus === 'VERIFIED' ? 'btn-primary' : 'btn-danger'}`}
                disabled={verifying}
              >
                {verifying
                  ? 'Saving...'
                  : verifyTarget.nextStatus === 'VERIFIED'
                  ? 'Confirm Verify'
                  : 'Confirm Reject'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Version History Modal */}
      <Modal open={verOpen} onClose={() => setVerOpen(false)} title="Document Version History">
        {versionsData && (
          <div>
            {(versionsData.versions || []).map((v) => (
              <div
                key={v._id}
                style={{
                  padding: '10px 0',
                  borderBottom: '1px solid var(--kb-cream-deep)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div>
                  <strong>Version {v.versionNumber}</strong> — {v.originalName}
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                    By {v.uploadedByName} • {new Date(v.createdAt).toLocaleString()}
                  </div>
                  {v.changeNotes && (
                    <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>Note: {v.changeNotes}</div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleDownload(versionsData.document, v.versionNumber)}
                >
                  <Download size={12} /> Download
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Inline Preview Modal (PDF / Images) */}
      <Modal
        open={Boolean(previewData)}
        onClose={closePreview}
        title={previewData ? `${previewData.doc.title} (${previewData.doc.originalName})` : 'Document Preview'}
      >
        {previewData && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {previewData.mimeType === 'application/pdf' ? (
              <iframe
                title={previewData.doc.title}
                src={previewData.url}
                style={{ width: '100%', height: '65vh', border: '1px solid var(--kb-sand)', borderRadius: 8 }}
              />
            ) : (
              <img
                src={previewData.url}
                alt={previewData.doc.title}
                style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: 8 }}
              />
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={closePreview}>
                Close
              </button>
              <button type="button" className="btn btn-primary" onClick={() => handleDownload(previewData.doc)}>
                <Download size={14} /> Download Original
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
