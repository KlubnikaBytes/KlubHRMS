import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  FileText,
  FolderOpen,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function PoliciesPage() {
  const { user, isHrOrManagement } = useAuth();
  const { addToast } = useToast();

  const [sections, setSections] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [selectedSubsectionId, setSelectedSubsectionId] = useState('');
  const [expandedSections, setExpandedSections] = useState({});

  // Section / Subsection modal
  const [sectionModal, setSectionModal] = useState(null); // { mode: 'createSection'|'editSection'|'createSub'|'editSub', sectionId, subId, name, description }
  const [savingSection, setSavingSection] = useState(false);

  // Policy Upload / Edit modal
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyFile, setPolicyFile] = useState(null);
  const [policyForm, setPolicyForm] = useState({
    title: '',
    description: '',
    contentText: '',
    sectionId: '',
    subsectionId: '',
    version: 'v1.0',
    effectiveDate: new Date().toISOString().slice(0, 10),
    isPublished: true,
    notifyEmployees: true,
  });

  // Quick inline creation inside Upload Modal
  const [quickAddMode, setQuickAddMode] = useState(''); // '' | 'section' | 'subsection'
  const [quickAddName, setQuickAddName] = useState('');

  // Preview & Ack modals
  const [previewData, setPreviewData] = useState(null);
  const [ackListPolicy, setAckListPolicy] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [secRes, polRes] = await Promise.all([
        api.listPolicySections(),
        api.listPolicies({
          sectionId: selectedSectionId || undefined,
          subsectionId: selectedSubsectionId || undefined,
          search: search || undefined,
        }),
      ]);
      const secs = secRes.data || [];
      setSections(secs);
      setPolicies(polRes.data || []);
      setExpandedSections((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const next = {};
        secs.forEach((s) => {
          next[s._id] = true;
        });
        return next;
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Policies Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [selectedSectionId, selectedSubsectionId, search, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      if (previewData?.url) URL.revokeObjectURL(previewData.url);
    };
  }, [previewData]);

  const totalPolicyCount = useMemo(
    () => sections.reduce((sum, s) => sum + Number(s.policyCount || 0), 0),
    [sections]
  );

  const activeSection = useMemo(
    () => sections.find((s) => String(s._id) === String(selectedSectionId)) || null,
    [sections, selectedSectionId]
  );

  const activeSubsection = useMemo(
    () =>
      activeSection?.subsections?.find(
        (sub) => String(sub._id) === String(selectedSubsectionId)
      ) || null,
    [activeSection, selectedSubsectionId]
  );

  const formSubsections = useMemo(() => {
    const sec = sections.find((s) => String(s._id) === String(policyForm.sectionId));
    return sec?.subsections || [];
  }, [sections, policyForm.sectionId]);

  const openUploadModal = (policy = null) => {
    setQuickAddMode('');
    setQuickAddName('');
    setPolicyFile(null);
    if (policy) {
      setEditingPolicy(policy);
      setPolicyForm({
        title: policy.title || '',
        description: policy.description || '',
        contentText: policy.contentText || '',
        sectionId: policy.sectionId || sections[0]?._id || '',
        subsectionId: policy.subsectionId || '',
        version: policy.version || 'v1.0',
        effectiveDate: policy.effectiveDate
          ? new Date(policy.effectiveDate).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10),
        isPublished: policy.isPublished !== false,
        notifyEmployees: false,
      });
    } else {
      setEditingPolicy(null);
      setPolicyForm({
        title: '',
        description: '',
        contentText: '',
        sectionId: selectedSectionId || sections[0]?._id || '',
        subsectionId: selectedSubsectionId || '',
        version: 'v1.0',
        effectiveDate: new Date().toISOString().slice(0, 10),
        isPublished: true,
        notifyEmployees: true,
      });
    }
    setPolicyModalOpen(true);
  };

  const handleSaveSectionModal = async (e) => {
    e.preventDefault();
    if (!sectionModal) return;
    setSavingSection(true);
    try {
      const payload = {
        name: sectionModal.name,
        description: sectionModal.description || '',
      };
      if (sectionModal.mode === 'createSection') {
        await api.createPolicySection(payload);
        addToast({ variant: 'live', title: 'Section Created', message: `${payload.name} added.` });
      } else if (sectionModal.mode === 'editSection') {
        await api.updatePolicySection(sectionModal.sectionId, payload);
        addToast({ variant: 'live', title: 'Section Updated', message: `${payload.name} saved.` });
      } else if (sectionModal.mode === 'createSub') {
        await api.addPolicySubsection(sectionModal.sectionId, payload);
        addToast({ variant: 'live', title: 'Subsection Created', message: `${payload.name} added.` });
        setExpandedSections((p) => ({ ...p, [sectionModal.sectionId]: true }));
      } else if (sectionModal.mode === 'editSub') {
        await api.updatePolicySubsection(sectionModal.sectionId, sectionModal.subId, payload);
        addToast({ variant: 'live', title: 'Subsection Updated', message: `${payload.name} saved.` });
      }
      setSectionModal(null);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Section Error', message: err.message });
    } finally {
      setSavingSection(false);
    }
  };

  const handleDeleteSection = async (sec) => {
    const hasItems = Number(sec.policyCount || 0) > 0;
    const msg = hasItems
      ? `Section "${sec.name}" has ${sec.policyCount} policy item(s). Delete the section AND all policies inside it?`
      : `Delete policy section "${sec.name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await api.deletePolicySection(sec._id, hasItems);
      addToast({ variant: 'info', title: 'Section Deleted', message: `${sec.name} removed.` });
      if (selectedSectionId === sec._id) {
        setSelectedSectionId('');
        setSelectedSubsectionId('');
      }
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const handleDeleteSubsection = async (sec, sub) => {
    if (!window.confirm(`Remove subsection "${sub.name}" from "${sec.name}"? Any policies inside it will stay in "${sec.name}".`)) {
      return;
    }
    try {
      await api.deletePolicySubsection(sec._id, sub._id);
      addToast({ variant: 'info', title: 'Subsection Removed', message: `${sub.name} removed.` });
      if (selectedSubsectionId === sub._id) setSelectedSubsectionId('');
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const handleQuickAddInsidePolicyModal = async () => {
    const clean = quickAddName.trim();
    if (!clean) return;
    try {
      if (quickAddMode === 'section') {
        const res = await api.createPolicySection({ name: clean });
        const created = res.data;
        await loadData();
        setPolicyForm((p) => ({ ...p, sectionId: created._id, subsectionId: '' }));
        addToast({ variant: 'live', title: 'Section Added', message: clean });
      } else if (quickAddMode === 'subsection' && policyForm.sectionId) {
        const res = await api.addPolicySubsection(policyForm.sectionId, { name: clean });
        const createdSub = res.data?.subsection;
        await loadData();
        if (createdSub?._id) {
          setPolicyForm((p) => ({ ...p, subsectionId: createdSub._id }));
        }
        addToast({ variant: 'live', title: 'Subsection Added', message: clean });
      }
      setQuickAddMode('');
      setQuickAddName('');
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const fd = new FormData();
      fd.append('title', policyForm.title);
      fd.append('description', policyForm.description || '');
      fd.append('contentText', policyForm.contentText || '');
      fd.append('sectionId', policyForm.sectionId);
      fd.append('subsectionId', policyForm.subsectionId || '');
      fd.append('version', policyForm.version || 'v1.0');
      fd.append('effectiveDate', policyForm.effectiveDate || '');
      fd.append('isPublished', String(Boolean(policyForm.isPublished)));
      fd.append('notifyEmployees', String(Boolean(policyForm.notifyEmployees)));
      if (policyFile) {
        fd.append('file', policyFile);
      }

      if (editingPolicy) {
        await api.updatePolicy(editingPolicy._id, fd);
        addToast({ variant: 'live', title: 'Policy Updated', message: `${policyForm.title} updated.` });
      } else {
        await api.uploadPolicy(fd);
        addToast({ variant: 'live', title: 'Policy Uploaded', message: `${policyForm.title} published.` });
      }
      setPolicyModalOpen(false);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleDeletePolicy = async (pol) => {
    if (!window.confirm(`Delete policy "${pol.title}"?`)) return;
    try {
      await api.deletePolicy(pol._id);
      addToast({ variant: 'info', title: 'Policy Deleted', message: `${pol.title} removed.` });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const handleDownloadPolicy = async (pol) => {
    try {
      const rawBlob = await api.downloadPolicyBlob(pol._id, true);
      const blob = new Blob([rawBlob], { type: pol.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pol.originalName || `${pol.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  const handlePreviewPolicy = async (pol) => {
    if (!pol.storageKey) {
      setPreviewData({ policy: pol, url: null, kind: 'text' });
      return;
    }
    try {
      const rawBlob = await api.downloadPolicyBlob(pol._id, false);
      const blob = new Blob([rawBlob], { type: pol.mimeType || 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const mime = String(pol.mimeType || '').toLowerCase();
      const kind = mime.includes('pdf')
        ? 'pdf'
        : mime.startsWith('image/')
        ? 'image'
        : 'other';
      setPreviewData((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { policy: pol, url, kind };
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Preview Error', message: err.message });
    }
  };

  const handleAcknowledge = async (pol) => {
    try {
      await api.acknowledgePolicy(pol._id);
      addToast({ variant: 'live', title: 'Policy Acknowledged', message: `Marked "${pol.title}" as read.` });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const myIdentifier = user?.employeeId || user?.id;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 310px) 1fr', gap: 16, alignItems: 'start' }}>
      {/* Left Panel: Policy Sections & Subsections Hierarchy */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <FolderOpen size={16} color="var(--kb-strawberry)" />
            <h3 className="card-title">Policy Sections</h3>
          </div>
          {isHrOrManagement && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                setSectionModal({
                  mode: 'createSection',
                  name: '',
                  description: '',
                })
              }
              title="Add new policy section"
            >
              <FolderPlus size={13} /> Section
            </button>
          )}
        </div>

        <div className="card-body" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button
            type="button"
            onClick={() => {
              setSelectedSectionId('');
              setSelectedSubsectionId('');
            }}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: '100%',
              padding: '8px 10px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              background: !selectedSectionId ? 'var(--kb-cream-deep)' : 'transparent',
              color: !selectedSectionId ? 'var(--kb-strawberry)' : 'var(--kb-cocoa)',
              fontWeight: !selectedSectionId ? 700 : 500,
              fontSize: 13.5,
              textAlign: 'left',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <BookOpen size={14} /> All Policies
            </span>
            <span className="pill pill-info" style={{ fontSize: 11 }}>{totalPolicyCount}</span>
          </button>

          {sections.map((sec) => {
            const isExpanded = expandedSections[sec._id] !== false;
            const isSelectedSec = selectedSectionId === sec._id && !selectedSubsectionId;
            return (
              <div key={sec._id} style={{ borderTop: '1px solid var(--kb-cream-deep)', paddingTop: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSections((p) => ({ ...p, [sec._id]: !isExpanded }))
                    }
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      padding: 4,
                      color: 'var(--kb-text-muted)',
                      display: 'inline-flex',
                    }}
                    title="Expand / collapse subsections"
                  >
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSectionId(sec._id);
                      setSelectedSubsectionId('');
                    }}
                    style={{
                      flex: 1,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '7px 8px',
                      borderRadius: 7,
                      border: 'none',
                      cursor: 'pointer',
                      background: isSelectedSec ? 'var(--kb-cream-deep)' : 'transparent',
                      color: isSelectedSec ? 'var(--kb-strawberry)' : 'var(--kb-cocoa)',
                      fontWeight: isSelectedSec ? 700 : 600,
                      fontSize: 13,
                      textAlign: 'left',
                    }}
                  >
                    <span>{sec.name}</span>
                    <span className="pill pill-neutral" style={{ fontSize: 11 }}>{sec.policyCount || 0}</span>
                  </button>

                  {isHrOrManagement && (
                    <div style={{ display: 'inline-flex', gap: 2 }}>
                      <button
                        type="button"
                        onClick={() =>
                          setSectionModal({
                            mode: 'createSub',
                            sectionId: sec._id,
                            parentName: sec.name,
                            name: '',
                            description: '',
                          })
                        }
                        title={`Add subsection under ${sec.name}`}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4, color: 'var(--kb-strawberry)' }}
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSectionModal({
                            mode: 'editSection',
                            sectionId: sec._id,
                            name: sec.name,
                            description: sec.description || '',
                          })
                        }
                        title="Edit section"
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4, color: 'var(--kb-text-muted)' }}
                      >
                        <Edit2 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSection(sec)}
                        title="Delete section"
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4, color: 'var(--kb-danger)' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {isExpanded && (sec.subsections || []).length > 0 && (
                  <div style={{ marginLeft: 24, paddingLeft: 8, borderLeft: '1px solid var(--kb-sand)', display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2, marginBottom: 4 }}>
                    {sec.subsections.map((sub) => {
                      const isSubActive = selectedSubsectionId === sub._id;
                      return (
                        <div key={sub._id} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSectionId(sec._id);
                              setSelectedSubsectionId(sub._id);
                            }}
                            style={{
                              flex: 1,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '5px 8px',
                              borderRadius: 6,
                              border: 'none',
                              cursor: 'pointer',
                              background: isSubActive ? 'var(--kb-cream-deep)' : 'transparent',
                              color: isSubActive ? 'var(--kb-cocoa)' : 'var(--kb-text-muted)',
                              fontWeight: isSubActive ? 600 : 500,
                              fontSize: 12.5,
                              textAlign: 'left',
                            }}
                          >
                            <span>{sub.name}</span>
                            <span style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>{sub.policyCount || 0}</span>
                          </button>
                          {isHrOrManagement && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setSectionModal({
                                    mode: 'editSub',
                                    sectionId: sec._id,
                                    subId: sub._id,
                                    parentName: sec.name,
                                    name: sub.name,
                                    description: sub.description || '',
                                  })
                                }
                                title="Rename subsection"
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 3, color: 'var(--kb-text-muted)' }}
                              >
                                <Edit2 size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSubsection(sec, sub)}
                                title="Delete subsection"
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 3, color: 'var(--kb-danger)' }}
                              >
                                <Trash2 size={11} />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Panel: Policies List */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="card-title">
              {activeSubsection
                ? `${activeSection?.name} → ${activeSubsection.name}`
                : activeSection
                ? activeSection.name
                : 'All Company Policies'}
            </h3>
            <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', marginTop: 2 }}>
              {activeSubsection?.description ||
                activeSection?.description ||
                'Official Klubnika Bytes company policies, rules, and guidelines.'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--kb-taupe)' }} />
              <input
                className="input"
                style={{ paddingLeft: 30, minWidth: 200 }}
                placeholder="Search policies..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {isHrOrManagement && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openUploadModal()}>
                <Upload size={14} /> Upload Policy
              </button>
            )}
          </div>
        </div>

        <div className="card-body">
          {loading ? (
            <div className="loading-state">Loading company policies...</div>
          ) : policies.length === 0 ? (
            <div className="empty-state">
              No policies found in this section yet.
              {isHrOrManagement ? ' Click "Upload Policy" to publish one for employees.' : ''}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {policies.map((pol) => {
                const ackList = pol.acknowledgedBy || [];
                const isAcked = ackList.some((a) => a.employeeId === myIdentifier);
                return (
                  <div
                    key={pol._id}
                    style={{
                      border: '1px solid var(--kb-sand)',
                      borderRadius: 10,
                      padding: 14,
                      background: 'var(--kb-white)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 14,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <FileText size={16} color="var(--kb-strawberry)" />
                        <strong style={{ fontSize: 15, color: 'var(--kb-cocoa)' }}>{pol.title}</strong>
                        <span className="pill pill-info" style={{ fontSize: 11 }}>{pol.version || 'v1.0'}</span>
                        {isHrOrManagement && (
                          <span className={`pill ${pol.isPublished ? 'pill-success' : 'pill-warning'}`} style={{ fontSize: 11 }}>
                            {pol.isPublished ? 'Published' : 'Draft (Hidden)'}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, fontSize: 12, color: 'var(--kb-text-muted)' }}>
                        <span className="pill pill-neutral" style={{ fontSize: 11.5 }}>
                          {pol.sectionName}
                          {pol.subsectionName ? ` → ${pol.subsectionName}` : ''}
                        </span>
                        <span style={{ padding: '2px 4px', color: 'var(--kb-text-muted)' }}>
                          Effective: {pol.effectiveDate ? new Date(pol.effectiveDate).toLocaleDateString() : '--'}
                        </span>
                        {pol.originalName && (
                          <span style={{ padding: '2px 4px', color: 'var(--kb-text-muted)' }}>
                            File: {pol.originalName} ({formatBytes(pol.size)})
                          </span>
                        )}
                      </div>

                      {pol.description && (
                        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--kb-text)', lineHeight: 1.5 }}>
                          {pol.description}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {(pol.storageKey || pol.contentText) && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handlePreviewPolicy(pol)}>
                            <Eye size={13} /> View
                          </button>
                        )}
                        {pol.storageKey && (
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDownloadPolicy(pol)}>
                            <Download size={13} /> Download
                          </button>
                        )}
                        {isAcked ? (
                          <span className="pill pill-success" style={{ fontSize: 12, padding: '4px 10px' }}>
                            <CheckCircle2 size={13} style={{ marginRight: 4 }} /> Acknowledged
                          </span>
                        ) : (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleAcknowledge(pol)}>
                            <CheckCircle2 size={13} /> Acknowledge
                          </button>
                        )}
                      </div>

                      {isHrOrManagement && (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ fontSize: 11.5 }}
                            onClick={() => setAckListPolicy(pol)}
                            title="View who acknowledged this policy"
                          >
                            <Users size={12} /> {ackList.length} Read
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openUploadModal(pol)} title="Edit policy">
                            <Edit2 size={13} />
                          </button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeletePolicy(pol)} title="Delete policy">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Section / Subsection Create & Edit Modal */}
      <Modal
        open={Boolean(sectionModal)}
        onClose={() => setSectionModal(null)}
        title={
          sectionModal?.mode === 'createSection'
            ? 'Create Policy Section'
            : sectionModal?.mode === 'editSection'
            ? 'Edit Policy Section'
            : sectionModal?.mode === 'createSub'
            ? `Add Subsection under "${sectionModal?.parentName}"`
            : `Edit Subsection under "${sectionModal?.parentName}"`
        }
      >
        {sectionModal && (
          <form onSubmit={handleSaveSectionModal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-field">
              <label>Name *</label>
              <input
                className="input"
                required
                placeholder={sectionModal.mode.includes('Sub') ? 'e.g. Work From Home Policy' : 'e.g. Leave & Attendance'}
                value={sectionModal.name}
                onChange={(e) => setSectionModal((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Description</label>
              <textarea
                className="input"
                rows={2}
                placeholder="Optional short overview of this section..."
                value={sectionModal.description}
                onChange={(e) => setSectionModal((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setSectionModal(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={savingSection}>
                {savingSection ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Upload / Edit Policy Modal */}
      <Modal
        open={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title={editingPolicy ? `Edit Policy: ${editingPolicy.title}` : 'Upload Company Policy'}
      >
        <form onSubmit={handleSavePolicy} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label>Policy Section *</label>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddMode((m) => (m === 'section' ? '' : 'section'));
                    setQuickAddName('');
                  }}
                  style={{ border: 'none', background: 'transparent', color: 'var(--kb-strawberry)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                >
                  + New Section
                </button>
              </div>
              <select
                className="select"
                required
                value={policyForm.sectionId}
                onChange={(e) =>
                  setPolicyForm((p) => ({ ...p, sectionId: e.target.value, subsectionId: '' }))
                }
              >
                <option value="">Select section...</option>
                {sections.map((s) => (
                  <option key={s._id} value={s._id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label>Subsection (optional)</label>
                {policyForm.sectionId && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickAddMode((m) => (m === 'subsection' ? '' : 'subsection'));
                      setQuickAddName('');
                    }}
                    style={{ border: 'none', background: 'transparent', color: 'var(--kb-strawberry)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                  >
                    + New Subsection
                  </button>
                )}
              </div>
              <select
                className="select"
                value={policyForm.subsectionId}
                onChange={(e) => setPolicyForm((p) => ({ ...p, subsectionId: e.target.value }))}
              >
                <option value="">(General / Section Level)</option>
                {formSubsections.map((sub) => (
                  <option key={sub._id} value={sub._id}>{sub.name}</option>
                ))}
              </select>
            </div>
          </div>

          {quickAddMode && (
            <div style={{ display: 'flex', gap: 8, padding: 10, background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder={quickAddMode === 'section' ? 'New section name...' : 'New subsection name...'}
                value={quickAddName}
                onChange={(e) => setQuickAddName(e.target.value)}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleQuickAddInsidePolicyModal}>
                Add
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuickAddMode('')}>
                Cancel
              </button>
            </div>
          )}

          <div className="form-grid">
            <div className="form-field">
              <label>Policy Title *</label>
              <input
                className="input"
                required
                placeholder="e.g. Leave & Biometric Attendance Policy 2026"
                value={policyForm.title}
                onChange={(e) => setPolicyForm((p) => ({ ...p, title: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Version &amp; Effective Date</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  style={{ width: 95 }}
                  placeholder="v1.0"
                  value={policyForm.version}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, version: e.target.value }))}
                />
                <input
                  className="input"
                  style={{ flex: 1 }}
                  type="date"
                  value={policyForm.effectiveDate}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, effectiveDate: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="form-field">
            <label>Short Summary / Description</label>
            <input
              className="input"
              placeholder="Brief overview displayed to employees..."
              value={policyForm.description}
              onChange={(e) => setPolicyForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          <div className="form-field">
            <label>Policy File (PDF, DOCX, Image — max 20MB)</label>
            <input
              className="input"
              type="file"
              accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setPolicyFile(e.target.files?.[0] || null)}
            />
            {editingPolicy?.originalName && !policyFile && (
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                Current file: {editingPolicy.originalName} (leave empty to keep existing)
              </div>
            )}
          </div>

          <div className="form-field">
            <label>Policy Text / Notes (optional if file is uploaded)</label>
            <textarea
              className="input"
              rows={4}
              placeholder="Write policy highlights or full policy rules here..."
              value={policyForm.contentText}
              onChange={(e) => setPolicyForm((p) => ({ ...p, contentText: e.target.value }))}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={policyForm.isPublished}
                onChange={(e) => setPolicyForm((p) => ({ ...p, isPublished: e.target.checked }))}
              />
              Published (Visible to all employees)
            </label>
            {!editingPolicy && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={policyForm.notifyEmployees}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, notifyEmployees: e.target.checked }))}
                />
                Send notification to all active employees
              </label>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setPolicyModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={savingPolicy}>
              {savingPolicy ? 'Saving...' : editingPolicy ? 'Save Policy Changes' : 'Upload & Save Policy'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Policy Preview Modal */}
      <Modal
        open={Boolean(previewData)}
        onClose={() => {
          if (previewData?.url) URL.revokeObjectURL(previewData.url);
          setPreviewData(null);
        }}
        title={previewData?.policy?.title || 'Policy Document'}
      >
        {previewData && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--kb-text-muted)' }}>
              <span className="pill pill-info">
                {previewData.policy.sectionName}
                {previewData.policy.subsectionName ? ` → ${previewData.policy.subsectionName}` : ''}
              </span>
              <span className="pill pill-neutral">{previewData.policy.version || 'v1.0'}</span>
            </div>

            {previewData.policy.contentText && (
              <div style={{ background: 'var(--kb-cream-deep)', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 12, fontSize: 13.5, whiteSpace: 'pre-wrap', maxHeight: 240, overflowY: 'auto' }}>
                {previewData.policy.contentText}
              </div>
            )}

            {previewData.kind === 'pdf' && previewData.url && (
              <iframe
                title="Policy PDF Preview"
                src={previewData.url}
                style={{ width: '100%', height: '62vh', border: '1px solid var(--kb-sand)', borderRadius: 8 }}
              />
            )}

            {previewData.kind === 'image' && previewData.url && (
              <img
                src={previewData.url}
                alt={previewData.policy.title}
                style={{ maxWidth: '100%', maxHeight: '62vh', objectFit: 'contain', borderRadius: 8, border: '1px solid var(--kb-sand)' }}
              />
            )}

            {previewData.kind === 'other' && previewData.policy.originalName && (
              <div className="banner banner-info">
                <FileText size={16} />
                <span>In-browser preview is only available for PDF/images. Click Download below to open <strong>{previewData.policy.originalName}</strong>.</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {previewData.policy.storageKey && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleDownloadPolicy(previewData.policy)}
                >
                  <Download size={14} /> Download File
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (previewData?.url) URL.revokeObjectURL(previewData.url);
                  setPreviewData(null);
                }}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Acknowledgements Modal */}
      <Modal
        open={Boolean(ackListPolicy)}
        onClose={() => setAckListPolicy(null)}
        title={`Read Acknowledgements: ${ackListPolicy?.title || ''}`}
      >
        {ackListPolicy && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(ackListPolicy.acknowledgedBy || []).length === 0 ? (
              <div className="empty-state">No employees have acknowledged this policy yet.</div>
            ) : (
              ackListPolicy.acknowledgedBy.map((a) => (
                <div
                  key={a.employeeId}
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderBottom: '1px solid var(--kb-cream-deep)', fontSize: 13 }}
                >
                  <span><strong>{a.employeeName || a.employeeId}</strong> ({a.employeeId})</span>
                  <span style={{ color: 'var(--kb-text-muted)', fontSize: 12 }}>{new Date(a.acknowledgedAt).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
