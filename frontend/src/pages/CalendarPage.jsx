import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Download, Eye, FileText, Plus, Trash2, Upload } from 'lucide-react';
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

export default function CalendarPage() {
  const { isHrOrManagement } = useAuth();
  const { addToast } = useToast();
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [viewMode, setViewMode] = useState('monthly'); // monthly | weekly | daily | yearly
  const [events, setEvents] = useState([]);
  const [eventTypes, setEventTypes] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);

  // Calendar Documents state
  const [calDocs, setCalDocs] = useState([]);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docFile, setDocFile] = useState(null);
  const [docForm, setDocForm] = useState({
    title: '',
    year: new Date().getFullYear(),
    description: '',
    isVisibleToEmployees: true,
    notifyEmployees: true,
  });
  const [previewDoc, setPreviewDoc] = useState(null);

  const [form, setForm] = useState({
    title: '',
    eventType: 'HOLIDAY',
    description: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    allDay: true,
    visibility: 'ALL',
    notifyEmployees: true,
  });

  const loadCalendarData = useCallback(async () => {
    try {
      const [evRes, docRes] = await Promise.all([
        api.listCalendarEvents({ year }),
        api.listCalendarDocuments({ year }),
      ]);
      setEvents(evRes.data || []);
      setEventTypes(evRes.eventTypes || []);
      setCalDocs(docRes.data || []);
    } catch (err) {
      addToast({ variant: 'error', title: 'Calendar Error', message: err.message });
    }
  }, [year, addToast]);

  useEffect(() => {
    loadCalendarData();
  }, [loadCalendarData]);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    };
  }, [previewDoc]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api.createCalendarEvent(form);
      addToast({ variant: 'live', title: 'Event Added', message: `${form.title} added to calendar.` });
      setCreateOpen(false);
      setForm((p) => ({ ...p, title: '', description: '' }));
      loadCalendarData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.deleteCalendarEvent(id);
      loadCalendarData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const handleUploadCalendarDoc = async (e) => {
    e.preventDefault();
    if (!docFile) {
      addToast({ variant: 'error', title: 'Missing File', message: 'Please select a calendar file.' });
      return;
    }
    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('file', docFile);
      fd.append('title', docForm.title || `Company Holiday Calendar ${docForm.year}`);
      fd.append('year', String(docForm.year || year));
      fd.append('description', docForm.description || '');
      fd.append('isVisibleToEmployees', String(Boolean(docForm.isVisibleToEmployees)));
      fd.append('notifyEmployees', String(Boolean(docForm.notifyEmployees)));
      await api.uploadCalendarDocument(fd);
      addToast({ variant: 'live', title: 'Calendar Uploaded', message: 'Calendar document saved and visible.' });
      setDocModalOpen(false);
      setDocFile(null);
      setDocForm((p) => ({ ...p, title: '', description: '' }));
      loadCalendarData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Upload Failed', message: err.message });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadCalDoc = async (doc) => {
    try {
      const rawBlob = await api.downloadCalendarDocumentBlob(doc._id, true);
      const blob = new Blob([rawBlob], { type: doc.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.originalName || `${doc.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  const handlePreviewCalDoc = async (doc) => {
    try {
      const rawBlob = await api.downloadCalendarDocumentBlob(doc._id, false);
      const blob = new Blob([rawBlob], { type: doc.mimeType || 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const mime = String(doc.mimeType || '').toLowerCase();
      const kind = mime.includes('pdf') ? 'pdf' : mime.startsWith('image/') ? 'image' : 'other';
      setPreviewDoc((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { doc, url, kind };
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Preview Error', message: err.message });
    }
  };

  const handleDeleteCalDoc = async (doc) => {
    if (!window.confirm(`Delete calendar document "${doc.title}"?`)) return;
    try {
      await api.deleteCalendarDocument(doc._id);
      addToast({ variant: 'info', title: 'Removed', message: `${doc.title} deleted.` });
      loadCalendarData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    }
  };

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const todayStr = new Date().toISOString().slice(0, 10);
  const filteredEvents = events.filter((ev) => {
    if (viewMode === 'yearly') return true;
    if (viewMode === 'monthly') return ev.startDate.startsWith(monthPrefix) || ev.endDate.startsWith(monthPrefix);
    if (viewMode === 'daily') return ev.startDate <= todayStr && ev.endDate >= todayStr;
    return ev.startDate >= todayStr;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Yearly Company Calendar Document Section */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={17} color="var(--kb-strawberry)" />
            <h3 className="card-title">Official Calendar Document ({year})</h3>
          </div>
          {isHrOrManagement && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setDocForm({
                  title: `Company Holiday Calendar ${year}`,
                  year,
                  description: '',
                  isVisibleToEmployees: true,
                  notifyEmployees: true,
                });
                setDocFile(null);
                setDocModalOpen(true);
              }}
            >
              <Upload size={14} /> Upload Calendar Document
            </button>
          )}
        </div>
        <div className="card-body">
          {calDocs.length === 0 ? (
            <div className="empty-state" style={{ padding: 14 }}>
              No calendar document uploaded for {year} yet.
              {isHrOrManagement ? ' Click "Upload Calendar Document" to attach the yearly holiday calendar PDF or image.' : ''}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {calDocs.map((doc) => (
                <div
                  key={doc._id}
                  style={{
                    border: '1px solid var(--kb-sand)',
                    borderRadius: 10,
                    padding: '12px 14px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                    background: 'var(--kb-cream-deep)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <FileText size={16} color="var(--kb-strawberry)" />
                      <strong style={{ fontSize: 14.5 }}>{doc.title}</strong>
                      <span className="pill pill-info" style={{ fontSize: 11 }}>{doc.year}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', marginTop: 4 }}>
                      {doc.originalName} ({formatBytes(doc.size)}) • Uploaded by {doc.uploadedByName || 'HR/Management'} on{' '}
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </div>
                    {doc.description && (
                      <div style={{ fontSize: 12.5, color: 'var(--kb-text)', marginTop: 4 }}>{doc.description}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handlePreviewCalDoc(doc)}>
                      <Eye size={13} /> View
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDownloadCalDoc(doc)}>
                      <Download size={13} /> Download
                    </button>
                    {isHrOrManagement && (
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeleteCalDoc(doc)} title="Delete document">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Calendar Events Card */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarDays size={17} />
            <h3 className="card-title">Yearly Company Calendar ({year})</h3>
          </div>
          <div className="filters-bar" style={{ marginBottom: 0 }}>
            {['monthly', 'weekly', 'daily', 'yearly'].map((m) => (
              <button key={m} type="button" className={`tab-btn ${viewMode === m ? 'active' : ''}`} onClick={() => setViewMode(m)}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </button>
            ))}
            {viewMode === 'monthly' && (
              <select className="select" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>Month {m}</option>
                ))}
              </select>
            )}
            <input className="input" style={{ width: 90 }} type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} />
            {isHrOrManagement && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> Add Event
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead><tr><th>Dates</th><th>Title</th><th>Type</th><th>Description</th><th>Visibility</th>{isHrOrManagement && <th>Action</th>}</tr></thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr><td colSpan={isHrOrManagement ? 6 : 5} className="empty-state">No events for this view.</td></tr>
              ) : (
                filteredEvents.map((ev) => (
                  <tr key={ev._id}>
                    <td><strong>{ev.startDate}</strong>{ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ''}</td>
                    <td><strong>{ev.title}</strong></td>
                    <td><span className="pill pill-info">{ev.eventType.replace(/_/g, ' ')}</span></td>
                    <td>{ev.description || '--'}</td>
                    <td>{ev.visibility}</td>
                    {isHrOrManagement && (
                      <td>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(ev._id)}>
                          <Trash2 size={12} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Event Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Company Calendar Event">
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Event Title *</label>
              <input className="input" required value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Event Type</label>
              <select className="select" value={form.eventType} onChange={(e) => setForm((p) => ({ ...p, eventType: e.target.value }))}>
                {eventTypes.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Start Date *</label>
              <input className="input" type="date" required value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>End Date *</label>
              <input className="input" type="date" required value={form.endDate} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} />
            </div>
          </div>
          <div className="form-field">
            <label>Description</label>
            <textarea className="input" rows={2} value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={form.notifyEmployees} onChange={(e) => setForm((p) => ({ ...p, notifyEmployees: e.target.checked }))} />
            Send real-time HRMS notification to employees
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Event</button>
          </div>
        </form>
      </Modal>

      {/* Upload Calendar Document Modal */}
      <Modal open={docModalOpen} onClose={() => setDocModalOpen(false)} title="Upload Official Calendar Document">
        <form onSubmit={handleUploadCalendarDoc} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Document Title *</label>
              <input
                className="input"
                required
                placeholder="e.g. Company Holiday Calendar 2026"
                value={docForm.title}
                onChange={(e) => setDocForm((p) => ({ ...p, title: e.target.value }))}
              />
            </div>
            <div className="form-field">
              <label>Calendar Year *</label>
              <input
                className="input"
                type="number"
                required
                value={docForm.year}
                onChange={(e) => setDocForm((p) => ({ ...p, year: Number(e.target.value) }))}
              />
            </div>
          </div>
          <div className="form-field">
            <label>Calendar File (PDF, JPG, PNG, DOCX, XLSX — max 20MB) *</label>
            <input
              className="input"
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
            />
          </div>
          <div className="form-field">
            <label>Description / Note</label>
            <textarea
              className="input"
              rows={2}
              placeholder="Optional note about holidays or observances..."
              value={docForm.description}
              onChange={(e) => setDocForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={docForm.isVisibleToEmployees}
                onChange={(e) => setDocForm((p) => ({ ...p, isVisibleToEmployees: e.target.checked }))}
              />
              Visible to all employees
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={docForm.notifyEmployees}
                onChange={(e) => setDocForm((p) => ({ ...p, notifyEmployees: e.target.checked }))}
              />
              Send notification to all employees
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setDocModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={uploadingDoc}>
              {uploadingDoc ? 'Uploading...' : 'Upload Calendar'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Preview Calendar Document Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
          setPreviewDoc(null);
        }}
        title={previewDoc?.doc?.title || 'Calendar Document'}
      >
        {previewDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {previewDoc.kind === 'pdf' && (
              <iframe
                title="Calendar PDF Preview"
                src={previewDoc.url}
                style={{ width: '100%', height: '65vh', border: '1px solid var(--kb-sand)', borderRadius: 8 }}
              />
            )}
            {previewDoc.kind === 'image' && (
              <img
                src={previewDoc.url}
                alt={previewDoc.doc.title}
                style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: 8, border: '1px solid var(--kb-sand)' }}
              />
            )}
            {previewDoc.kind === 'other' && (
              <div className="banner banner-info">
                <FileText size={16} />
                <span>In-browser preview is available for PDF/images. Click Download below to open <strong>{previewDoc.doc.originalName}</strong>.</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-primary" onClick={() => handleDownloadCalDoc(previewDoc.doc)}>
                <Download size={14} /> Download
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
                  setPreviewDoc(null);
                }}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
