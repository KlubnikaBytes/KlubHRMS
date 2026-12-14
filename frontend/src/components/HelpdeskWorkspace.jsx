import React, { useCallback, useEffect, useState } from 'react';
import {
  Headphones,
  LifeBuoy,
  Plus,
  MessageSquare,
  Download,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  Search,
  ShieldCheck,
  Wrench,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from './Modal';

const STATUS_PILL_MAP = {
  OPEN: 'pill-danger',
  ASSIGNED: 'pill-info',
  IN_PROGRESS: 'pill-warning',
  WAITING_FOR_EMPLOYEE: 'pill-warning',
  RESOLVED: 'pill-success',
  CLOSED: 'pill-neutral',
};

const QUEUE_TABS = [
  { id: 'ALL', label: 'All Tickets' },
  { id: 'OPEN_QUEUE', label: 'Active Queue' },
  { id: 'UNASSIGNED', label: 'Unassigned' },
  { id: 'MINE', label: 'Assigned to Me' },
  { id: 'RESOLVED', label: 'Resolved & Closed' },
];

export default function HelpdeskWorkspace({
  mode = 'it',
  title = 'IT Helpdesk Operations Dashboard',
  subtitle = 'Central support queue — triage, claim, troubleshoot, and resolve company-wide requests.',
  specialistBadge = 'IT Helpdesk Specialist',
  handlersLabel = 'IT Helpdesk Handlers:',
  myTicketsHeading = 'My IT Support Tickets',
  allTicketsHeading = 'All Company IT Tickets',
  raiseButtonLabel = 'Raise IT Ticket',
  raiseModalTitle = 'Raise IT Support Ticket',
  triageTitle = 'IT Helpdesk Triage & Resolution Controls',
  specialistTagLabel = 'IT Helpdesk',
  categories = [],
  canManage = false,
  isSpecialist = false,
  apiHandlers,
}) {
  const { user, role } = useAuth();
  const { addToast } = useToast();
  const isHrMode = mode === 'hr';
  const HeaderIcon = isHrMode ? LifeBuoy : Headphones;

  const [tickets, setTickets] = useState([]);
  const [stats, setStats] = useState(null);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [queueTab, setQueueTab] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [activeDetail, setActiveDetail] = useState(null);
  const [files, setFiles] = useState([]);
  const [commentMsg, setCommentMsg] = useState('');
  const [commentVisibility, setCommentVisibility] = useState('PUBLIC');

  const [statusUpdate, setStatusUpdate] = useState('OPEN');
  const [priorityUpdate, setPriorityUpdate] = useState('Medium');
  const [assigneeId, setAssigneeId] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [savingUpdate, setSavingUpdate] = useState(false);

  const [form, setForm] = useState({
    title: '',
    category: categories[0] || 'Other',
    subcategory: '',
    priority: 'Medium',
    description: '',
    affectedDevice: '',
    deviceName: '',
    operatingSystem: 'Windows 11',
    relatedPeriod: '',
    isConfidential: false,
    locationOrDepartment: '',
    issueStartedAt: '',
    workBlocked: false,
    additionalInfo: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (canManage) {
        const params = {};
        if (queueTab && queueTab !== 'ALL') params.queue = queueTab;
        if (priorityFilter) params.priority = priorityFilter;
        if (categoryFilter) params.category = categoryFilter;
        if (searchQuery.trim()) params.search = searchQuery.trim();
        const res = await apiHandlers.getDashboard(params);
        setTickets(res.data?.tickets || []);
        setStats(res.data?.stats || null);
        setAgents(res.data?.agents || []);
      } else {
        const res = await apiHandlers.listTickets();
        setTickets(res.data || []);
        setStats(null);
        setAgents([]);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Ticket Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [canManage, queueTab, priorityFilter, categoryFilter, searchQuery, apiHandlers, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
      for (const f of files) fd.append('attachments', f);
      const res = await apiHandlers.createTicket(fd);
      addToast({ variant: 'live', title: 'Ticket Raised', message: `Ticket ${res.data.ticketNumber} created.` });
      setCreateOpen(false);
      setForm((p) => ({
        ...p,
        title: '',
        description: '',
        affectedDevice: '',
        deviceName: '',
        relatedPeriod: '',
        isConfidential: false,
        additionalInfo: '',
      }));
      setFiles([]);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Creation Failed', message: err.message });
    }
  };

  const openTicket = async (t) => {
    try {
      const res = await apiHandlers.getTicketDetail(t.ticketNumber);
      const tk = res.data.ticket;
      setActiveDetail(res.data);
      setStatusUpdate(tk.status || 'OPEN');
      setPriorityUpdate(tk.priority || 'Medium');
      setAssigneeId(tk.assignedToId || '');
      setAssigneeName(tk.assignedToName || '');
      setResolutionNotes(tk.resolutionNotes || '');
      setDetailOpen(true);
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  const handleQuickClaim = async (ticketNumber) => {
    try {
      await apiHandlers.updateTicket(ticketNumber, { action: 'CLAIM' });
      addToast({ variant: 'live', title: 'Ticket Claimed', message: `Assigned ${ticketNumber} to you and set IN_PROGRESS.` });
      if (detailOpen && activeDetail?.ticket?.ticketNumber === ticketNumber) {
        openTicket(activeDetail.ticket);
      }
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Claim Failed', message: err.message });
    }
  };

  const handleUpdateTicket = async (overrideStatus = null) => {
    if (!activeDetail?.ticket) return;
    setSavingUpdate(true);
    try {
      const targetStatus = overrideStatus || statusUpdate;
      await apiHandlers.updateTicket(activeDetail.ticket.ticketNumber, {
        status: targetStatus,
        priority: priorityUpdate,
        assignedToId: assigneeId === '__legacy__' ? undefined : assigneeId || null,
        assignedToName: assigneeId === '__legacy__' ? undefined : assigneeName,
        resolutionNotes,
      });
      addToast({
        variant: 'live',
        title: targetStatus === 'RESOLVED' ? 'Ticket Resolved' : 'Ticket Updated',
        message: `${activeDetail.ticket.ticketNumber} updated to ${targetStatus}.`,
      });
      await openTicket(activeDetail.ticket);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Update Failed', message: err.message });
    } finally {
      setSavingUpdate(false);
    }
  };

  const handleSelectAssignee = (selectedValue) => {
    if (!selectedValue) {
      setAssigneeId('');
      setAssigneeName('');
      return;
    }
    const matched = agents.find((a) => a.employeeId === selectedValue);
    if (matched) {
      setAssigneeId(matched.employeeId);
      setAssigneeName(matched.employeeName);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    try {
      await apiHandlers.addTicketComment(activeDetail.ticket.ticketNumber, {
        message: commentMsg,
        visibility: commentVisibility,
      });
      setCommentMsg('');
      openTicket(activeDetail.ticket);
    } catch (err) {
      addToast({ variant: 'error', title: 'Comment Failed', message: err.message });
    }
  };

  const handleDownloadAttachment = async (ticketNumber, att) => {
    try {
      const blob = await apiHandlers.downloadTicketAttachment(ticketNumber, att._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.originalName;
      a.click();
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  const myIdList = [user?.employeeId, user?.id].filter(Boolean);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {canManage && (
        <div className="card card-hero">
          <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <HeaderIcon size={20} color="var(--kb-coral)" />
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--kb-white)' }}>{title}</h2>
                <span className="pill pill-coral-dark">
                  {isSpecialist ? specialistBadge : role.toUpperCase()}
                </span>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--kb-cream-deep)' }}>{subtitle}</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> {raiseButtonLabel}
            </button>
          </div>
        </div>
      )}

      {canManage && stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
          <div className="card kpi-card-accent" style={{ borderRadius: 'var(--radius)' }}>
            <div className="card-body" style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--kb-cream)', display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                <span>Open Queue</span>
                <AlertTriangle size={14} color="var(--kb-coral)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-coral)' }}>{stats.open + stats.assigned + stats.inProgress}</div>
              <div style={{ fontSize: 11.5, color: 'var(--kb-taupe)', marginTop: 2 }}>{stats.unassigned} unassigned</div>
            </div>
          </div>

          <div className="card">
            <div className="card-body" style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>In Progress</span>
                <Wrench size={14} color="var(--kb-warning)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-cocoa)' }}>{stats.inProgress}</div>
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>{stats.assigned} assigned pending start</div>
            </div>
          </div>

          <div className="card">
            <div className="card-body" style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>Assigned to Me</span>
                <UserCheck size={14} color="var(--kb-strawberry)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-strawberry)' }}>{stats.assignedToMe}</div>
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>{stats.workBlocked} work-blocked active</div>
            </div>
          </div>

          <div className="card">
            <div className="card-body" style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>High / Critical Active</span>
                <ShieldCheck size={14} color="var(--kb-danger)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: stats.urgentCritical > 0 ? 'var(--kb-danger)' : 'var(--kb-cocoa)' }}>
                {stats.urgentCritical}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>Priority attention queue</div>
            </div>
          </div>

          <div className="card">
            <div className="card-body" style={{ padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>Resolved &amp; Closed</span>
                <CheckCircle2 size={14} color="var(--kb-success)" />
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6, color: 'var(--kb-success)' }}>{stats.resolved + stats.closed}</div>
              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                {stats.avgResolutionHours !== null ? `Avg ${stats.avgResolutionHours}h resolution` : `${stats.total} total logged`}
              </div>
            </div>
          </div>
        </div>
      )}

      {canManage && agents.length > 0 && (
        <div className="card">
          <div className="card-body" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--kb-text-muted)', marginRight: 4 }}>{handlersLabel}</span>
            {agents.map((a) => {
              const specialistFlag = a.isSpecialist ?? a.isItSpecialist;
              return (
                <span
                  key={a.employeeId}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: specialistFlag ? 'var(--kb-strawberry-tint)' : 'var(--kb-cream-deep)',
                    border: `1px solid ${specialistFlag ? 'var(--kb-danger-border)' : 'var(--kb-sand)'}`,
                    color: 'var(--kb-cocoa)',
                    borderRadius: 999,
                    padding: '3px 10px',
                    fontSize: 12,
                  }}
                >
                  <strong>{a.employeeName}</strong>
                  <span style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                    {(a.designations || [a.designation]).filter(Boolean).join(' + ')}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HeaderIcon size={17} />
            <h3 className="card-title">
              {canManage ? `${allTicketsHeading} (${tickets.length})` : `${myTicketsHeading} (${tickets.length})`}
            </h3>
          </div>
          {!canManage && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} /> {raiseButtonLabel}
            </button>
          )}
        </div>

        {canManage && (
          <div className="card-body" style={{ paddingBottom: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="tabs-bar" style={{ marginBottom: 0 }}>
              {QUEUE_TABS.map((qt) => (
                <button
                  key={qt.id}
                  type="button"
                  className={`tab-btn ${queueTab === qt.id ? 'active' : ''}`}
                  onClick={() => setQueueTab(qt.id)}
                >
                  {qt.label}
                </button>
              ))}
            </div>
            <div className="filters-bar">
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--kb-taupe)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, minWidth: 230 }}
                  placeholder="Search ticket ID, employee, title..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select className="select" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                <option value="">All Priorities</option>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
              <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="">All Categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
        )}

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading tickets...</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Ticket ID</th>
                  <th>Employee</th>
                  <th>Issue / Title</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Assigned To</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tickets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-state">No support tickets match this view.</td>
                  </tr>
                ) : (
                  tickets.map((t) => {
                    const assignedToMe =
                      (t.assignedToId && myIdList.includes(t.assignedToId)) ||
                      (t.assignedToName && user?.name && t.assignedToName === user.name);
                    const isActive = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_EMPLOYEE'].includes(t.status);

                    return (
                      <tr key={t._id}>
                        <td>
                          <code>{t.ticketNumber}</code>
                          <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                            {t.createdAt ? new Date(t.createdAt).toLocaleDateString() : ''}
                          </div>
                        </td>
                        <td>
                          <strong>{t.employeeName}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                            {t.employeeId}{t.department ? ` • ${t.department}` : ''}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{t.title}</div>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                            {t.workBlocked && (
                              <span className="pill pill-danger" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                                Urgent / Blocked
                              </span>
                            )}
                            {t.isConfidential && (
                              <span className="pill pill-warning" style={{ fontSize: 10.5, padding: '1px 6px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Lock size={9} /> Confidential
                              </span>
                            )}
                          </div>
                        </td>
                        <td>{t.category}</td>
                        <td>
                          <span className={`pill ${t.priority === 'Critical' || t.priority === 'High' ? 'pill-danger' : 'pill-info'}`}>
                            {t.priority}
                          </span>
                        </td>
                        <td>
                          <span className={`pill ${STATUS_PILL_MAP[t.status] || 'pill-warning'}`}>{t.status}</span>
                        </td>
                        <td>
                          {t.assignedToName ? (
                            <span style={{ fontWeight: assignedToMe ? 700 : 500, color: assignedToMe ? 'var(--kb-strawberry)' : 'var(--kb-text)' }}>
                              {t.assignedToName}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--kb-taupe)' }}>Unassigned</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {canManage && isActive && !assignedToMe && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleQuickClaim(t.ticketNumber)}
                              >
                                <Clock size={12} /> Take
                              </button>
                            )}
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => openTicket(t)}>
                              <MessageSquare size={13} /> {canManage ? 'Manage / Solve' : 'View'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={raiseModalTitle} maxWidth={680}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Title / Subject *</label>
              <input className="input" required value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Category</label>
              <select className="select" value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Priority</label>
              <select className="select" value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>

            {isHrMode ? (
              <div className="form-field">
                <label>Related Month / Period (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. Dec 2026, Q4 Appraisal"
                  value={form.relatedPeriod}
                  onChange={(e) => setForm((p) => ({ ...p, relatedPeriod: e.target.value }))}
                />
              </div>
            ) : (
              <>
                <div className="form-field">
                  <label>Affected System / Device</label>
                  <input className="input" value={form.affectedDevice} onChange={(e) => setForm((p) => ({ ...p, affectedDevice: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>Device Name / Hostname</label>
                  <input className="input" value={form.deviceName} onChange={(e) => setForm((p) => ({ ...p, deviceName: e.target.value }))} />
                </div>
                <div className="form-field">
                  <label>OS / Software</label>
                  <input className="input" value={form.operatingSystem} onChange={(e) => setForm((p) => ({ ...p, operatingSystem: e.target.value }))} />
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.workBlocked} onChange={(e) => setForm((p) => ({ ...p, workBlocked: e.target.checked }))} />
              {isHrMode ? 'Requires urgent attention?' : 'Is work currently blocked?'}
            </label>
            {isHrMode && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={form.isConfidential} onChange={(e) => setForm((p) => ({ ...p, isConfidential: e.target.checked }))} />
                Mark as confidential HR inquiry
              </label>
            )}
          </div>

          <div className="form-field">
            <label>Detailed Description *</label>
            <textarea className="input" rows={3} required value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div className="form-field">
            <label>Supporting Documents / Screenshots (up to 5)</label>
            <input className="input" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Submit Ticket</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={activeDetail ? `${activeDetail.ticket.ticketNumber}: ${activeDetail.ticket.title}` : 'Ticket'}
        maxWidth={760}
      >
        {activeDetail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span className={`pill ${STATUS_PILL_MAP[activeDetail.ticket.status] || 'pill-warning'}`}>
                {activeDetail.ticket.status}
              </span>
              <span className={`pill ${activeDetail.ticket.priority === 'Critical' || activeDetail.ticket.priority === 'High' ? 'pill-danger' : 'pill-info'}`}>
                Priority: {activeDetail.ticket.priority}
              </span>
              <span className="pill pill-neutral">{activeDetail.ticket.category}</span>
              {activeDetail.ticket.workBlocked && <span className="pill pill-danger">Urgent</span>}
              {activeDetail.ticket.isConfidential && (
                <span className="pill pill-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Lock size={11} /> Confidential
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, fontSize: 12.5, background: 'var(--kb-cream-deep)', padding: 10, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
              <div><strong>Requester:</strong> {activeDetail.ticket.employeeName} ({activeDetail.ticket.employeeId})</div>
              <div><strong>Department:</strong> {activeDetail.ticket.department || '--'}</div>
              {isHrMode ? (
                <div><strong>Related Period:</strong> {activeDetail.ticket.relatedPeriod || '--'}</div>
              ) : (
                <>
                  <div><strong>Device:</strong> {activeDetail.ticket.affectedDevice || activeDetail.ticket.deviceName || '--'}</div>
                  <div><strong>OS:</strong> {activeDetail.ticket.operatingSystem || '--'}</div>
                </>
              )}
            </div>

            <div style={{ fontSize: 13.5, color: 'var(--kb-text)', whiteSpace: 'pre-wrap' }}>
              {activeDetail.ticket.description}
            </div>

            {activeDetail.ticket.resolutionNotes && (
              <div style={{ background: 'var(--kb-success-soft)', border: '1px solid var(--kb-success-border)', borderRadius: 8, padding: 10, fontSize: 13, color: 'var(--kb-success)' }}>
                <strong>Resolution Summary:</strong> {activeDetail.ticket.resolutionNotes}
              </div>
            )}

            {activeDetail.ticket.attachments?.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activeDetail.ticket.attachments.map((att) => (
                  <button key={att._id} type="button" className="btn btn-secondary btn-sm" onClick={() => handleDownloadAttachment(activeDetail.ticket.ticketNumber, att)}>
                    <Download size={12} /> {att.originalName}
                  </button>
                ))}
              </div>
            )}

            {canManage ? (
              <div style={{ background: 'var(--kb-cream-deep)', padding: 12, borderRadius: 10, border: '1px solid var(--kb-sand)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>{triageTitle}</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleQuickClaim(activeDetail.ticket.ticketNumber)}
                  >
                    Assign to Me &amp; Start
                  </button>
                </div>

                <div className="form-grid">
                  <div className="form-field">
                    <label>Status</label>
                    <select className="select" value={statusUpdate} onChange={(e) => setStatusUpdate(e.target.value)}>
                      {['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_EMPLOYEE', 'RESOLVED', 'CLOSED'].map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Priority</label>
                    <select className="select" value={priorityUpdate} onChange={(e) => setPriorityUpdate(e.target.value)}>
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Critical">Critical</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Assign Handler</label>
                    <select
                      className="select"
                      value={assigneeId || (assigneeName ? '__legacy__' : '')}
                      onChange={(e) => handleSelectAssignee(e.target.value)}
                    >
                      <option value="">-- Unassigned --</option>
                      {!assigneeId && assigneeName && (
                        <option value="__legacy__">{assigneeName}</option>
                      )}
                      {agents.map((a) => (
                        <option key={a.employeeId} value={a.employeeId}>
                          {a.employeeName} ({(a.isSpecialist ?? a.isItSpecialist) ? specialistTagLabel : a.assignedRole})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-field">
                  <label>Resolution / Action Notes</label>
                  <textarea
                    className="input"
                    rows={2}
                    placeholder="Document clarification, resolution steps, or HR action taken..."
                    value={resolutionNotes}
                    onChange={(e) => setResolutionNotes(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={savingUpdate}
                    onClick={() => handleUpdateTicket()}
                  >
                    {savingUpdate ? 'Saving...' : 'Save Ticket Changes'}
                  </button>
                  {activeDetail.ticket.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={savingUpdate}
                      onClick={() => handleUpdateTicket('RESOLVED')}
                    >
                      <CheckCircle2 size={14} /> Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            ) : (
              ['RESOLVED', 'CLOSED'].includes(activeDetail.ticket.status) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    await apiHandlers.updateTicket(activeDetail.ticket.ticketNumber, { status: 'OPEN' });
                    openTicket(activeDetail.ticket);
                    loadData();
                  }}
                >
                  Reopen Ticket
                </button>
              )
            )}

            <div>
              <strong style={{ fontSize: 13 }}>Comments &amp; Responses</strong>
              <div style={{ maxHeight: 180, overflowY: 'auto', margin: '8px 0', border: '1px solid var(--kb-sand)', borderRadius: 8, padding: 8 }}>
                {activeDetail.comments.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>No comments yet.</div>
                ) : (
                  activeDetail.comments.map((c) => (
                    <div key={c._id} style={{ padding: '6px 0', borderBottom: '1px solid var(--kb-cream-deep)', fontSize: 12.5 }}>
                      <strong>{c.authorName}</strong>{' '}
                      <span className={`pill ${c.visibility === 'INTERNAL' ? 'pill-warning' : 'pill-neutral'}`} style={{ fontSize: 10, padding: '1px 5px' }}>
                        {c.visibility}
                      </span>{' '}
                      • {c.message}
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleAddComment} style={{ display: 'flex', gap: 8 }}>
                <input className="input" style={{ flex: 1 }} required placeholder="Write a reply..." value={commentMsg} onChange={(e) => setCommentMsg(e.target.value)} />
                {canManage && (
                  <select className="select" value={commentVisibility} onChange={(e) => setCommentVisibility(e.target.value)}>
                    <option value="PUBLIC">Employee Visible</option>
                    <option value="INTERNAL">Internal Remark</option>
                  </select>
                )}
                <button type="submit" className="btn btn-primary btn-sm">Send</button>
              </form>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
