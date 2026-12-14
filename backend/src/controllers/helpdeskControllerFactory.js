import fs from 'fs';
import path from 'path';
import Employee from '../models/Employee.js';
import { AuthorizationError, NotFoundError } from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { sendMail } from '../services/emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';

export function createHelpdeskController({
  TicketModel,
  CommentModel,
  ticketPrefix,
  routePath,
  uploadFolder,
  helpdeskLabel,
  auditPrefix,
  notificationTypes,
  canHandleUser,
  isSpecialistEmployee,
  buildNotificationEmail,
  extractDomainFields,
}) {
  async function generateTicketNumber() {
    const year = new Date().getFullYear();
    const prefix = `${ticketPrefix}${year}-`;
    const latest = await TicketModel.findOne({ ticketNumber: { $regex: `^${prefix}` } })
      .sort({ ticketNumber: -1 })
      .select('ticketNumber')
      .lean();
    let seq = 1;
    if (latest?.ticketNumber) {
      const tail = Number(latest.ticketNumber.slice(prefix.length));
      if (Number.isFinite(tail)) seq = tail + 1;
    }
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }

  async function findTicket(idOrNumber) {
    const ticket = await TicketModel.findOne({
      $or: [
        { _id: idOrNumber.match(/^[0-9a-fA-F]{24}$/) ? idOrNumber : null },
        { ticketNumber: idOrNumber },
      ],
    });
    if (!ticket) throw new NotFoundError(`${helpdeskLabel} ticket not found`);
    return ticket;
  }

  async function createTicket(req, res) {
    const empId = req.user.employeeId || req.body.employeeId;
    const employee = empId ? await Employee.findOne({ employeeId: empId }).lean() : null;

    const ticketNumber = await generateTicketNumber();
    const attachments = (req.files || []).map((f) => ({
      originalName: f.originalname,
      storageKey: path.join(uploadFolder, f.filename),
      mimeType: f.mimetype,
      size: f.size,
    }));

    const domainFields = extractDomainFields ? extractDomainFields(req) : {};

    const ticket = await TicketModel.create({
      ticketNumber,
      employeeId: employee?.employeeId || empId || req.user.id,
      employeeName: employee?.employeeName || req.user.name,
      department: employee?.department || req.body.locationOrDepartment || '',
      designation: employee?.designation || '',
      title: req.body.title.trim(),
      category: req.body.category || 'Other',
      subcategory: req.body.subcategory || '',
      priority: req.body.priority || 'Medium',
      description: req.body.description.trim(),
      locationOrDepartment: req.body.locationOrDepartment || employee?.department || '',
      workBlocked: req.body.workBlocked === true || req.body.workBlocked === 'true',
      additionalInfo: req.body.additionalInfo || '',
      ...domainFields,
      attachments,
      status: 'OPEN',
      timeline: [
        {
          action: 'TICKET_CREATED',
          actorId: req.user.id,
          actorName: req.user.name,
          actorRole: req.user.role,
          details: `Created with priority ${req.body.priority || 'Medium'}`,
        },
      ],
    });

    const mailOpts = buildNotificationEmail(ticket);
    const mailAttachments = attachments.map((a) => ({
      filename: a.originalName,
      path: resolveSafePrivatePath(a.storageKey),
      contentType: a.mimeType,
    }));
    const emailResult = await sendMail({ ...mailOpts, attachments: mailAttachments });

    await recordAudit({
      req,
      action: `${auditPrefix}_CREATED`,
      resourceType: helpdeskLabel,
      resourceId: ticket.ticketNumber,
    });

    await notifyRoles(
      ['super_admin', 'ceo', 'manager', 'hr'],
      {
        title: `${helpdeskLabel} ${ticket.ticketNumber}`,
        message: `${ticket.employeeName}: [${ticket.priority}] ${ticket.title}`,
        type: notificationTypes.created,
        relatedRecordId: ticket.ticketNumber,
        relatedRoute: routePath,
      },
      req.user.id
    );

    const activeEmployees = await Employee.find({ status: 'active' })
      .select('employeeId employeeName department departments designation designations isItHelpdeskAgent isHrHelpdeskAgent assignedRole')
      .lean();
    const specialists = activeEmployees.filter((emp) => isSpecialistEmployee(emp));
    await Promise.all(
      specialists
        .filter(
          (agent) =>
            agent.employeeId &&
            agent.employeeId !== ticket.employeeId &&
            !['super_admin', 'ceo', 'manager', 'hr'].includes(String(agent.assignedRole || '').toLowerCase())
        )
        .map((agent) =>
          notifyUserByEmployeeId(agent.employeeId, {
            title: `New ${helpdeskLabel} Ticket ${ticket.ticketNumber}`,
            message: `${ticket.employeeName}: [${ticket.priority}] ${ticket.title}`,
            type: notificationTypes.created,
            relatedRecordId: ticket.ticketNumber,
            relatedRoute: routePath,
          })
        )
    );

    res.status(201).json({ success: true, data: ticket, emailResult });
  }

  async function getDashboard(req, res) {
    if (!canHandleUser(req.user)) {
      throw new AuthorizationError(`${helpdeskLabel} Dashboard is restricted to authorized handlers`);
    }

    const allTickets = await TicketModel.find({}).sort({ createdAt: -1 }).limit(500).lean();
    const activeEmployees = await Employee.find({ status: 'active' })
      .select('employeeId employeeName department departments designation designations isItHelpdeskAgent isHrHelpdeskAgent assignedRole')
      .lean();

    const agents = activeEmployees
      .filter(
        (emp) =>
          isSpecialistEmployee(emp) ||
          ['super_admin', 'ceo', 'manager', 'hr'].includes(String(emp.assignedRole || '').toLowerCase())
      )
      .map((emp) => ({
        employeeId: emp.employeeId,
        employeeName: emp.employeeName,
        designation: emp.designation,
        designations: emp.designations?.length ? emp.designations : [emp.designation].filter(Boolean),
        department: emp.department,
        departments: emp.departments?.length ? emp.departments : [emp.department].filter(Boolean),
        isSpecialist: isSpecialistEmployee(emp),
        isItSpecialist: isSpecialistEmployee(emp),
        assignedRole: emp.assignedRole,
      }))
      .sort((a, b) => Number(b.isSpecialist) - Number(a.isSpecialist) || a.employeeName.localeCompare(b.employeeName));

    const myIdentifiers = [req.user.employeeId, req.user.id].filter(Boolean);
    const openStatuses = new Set(['OPEN', 'ASSIGNED', 'IN_PROGRESS']);
    let resolutionTotalMs = 0;
    let resolutionCount = 0;

    const stats = {
      total: allTickets.length,
      open: 0,
      assigned: 0,
      inProgress: 0,
      resolved: 0,
      closed: 0,
      unassigned: 0,
      urgentCritical: 0,
      workBlocked: 0,
      assignedToMe: 0,
      byCategory: {},
      byPriority: { Low: 0, Medium: 0, High: 0, Critical: 0 },
      avgResolutionHours: null,
    };

    for (const t of allTickets) {
      if (t.status === 'OPEN') stats.open += 1;
      else if (t.status === 'ASSIGNED') stats.assigned += 1;
      else if (t.status === 'IN_PROGRESS') stats.inProgress += 1;
      else if (t.status === 'RESOLVED') stats.resolved += 1;
      else if (t.status === 'CLOSED') stats.closed += 1;

      if (openStatuses.has(t.status)) {
        if (!t.assignedToId && !t.assignedToName) stats.unassigned += 1;
        if (t.priority === 'High' || t.priority === 'Critical') stats.urgentCritical += 1;
        if (t.workBlocked) stats.workBlocked += 1;
      }

      if (
        (t.assignedToId && myIdentifiers.includes(t.assignedToId)) ||
        (t.assignedToName && req.user.name && t.assignedToName === req.user.name)
      ) {
        stats.assignedToMe += 1;
      }

      stats.byCategory[t.category || 'Other'] = (stats.byCategory[t.category || 'Other'] || 0) + 1;
      if (stats.byPriority[t.priority] !== undefined) {
        stats.byPriority[t.priority] += 1;
      }

      if (t.resolvedAt && t.createdAt) {
        const diff = new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime();
        if (diff >= 0) {
          resolutionTotalMs += diff;
          resolutionCount += 1;
        }
      }
    }

    if (resolutionCount > 0) {
      stats.avgResolutionHours = Number((resolutionTotalMs / resolutionCount / 3600000).toFixed(1));
    }

    const queue = String(req.query.queue || '').trim().toUpperCase();
    const statusFilter = String(req.query.status || '').trim();
    const priorityFilter = String(req.query.priority || '').trim();
    const categoryFilter = String(req.query.category || '').trim();
    const searchFilter = String(req.query.search || '').trim().toLowerCase();

    const filteredTickets = allTickets.filter((t) => {
      if (statusFilter && t.status !== statusFilter) return false;
      if (priorityFilter && t.priority !== priorityFilter) return false;
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (queue === 'UNASSIGNED') {
        if (!openStatuses.has(t.status) || t.assignedToId || t.assignedToName) return false;
      } else if (queue === 'OPEN_QUEUE') {
        if (!openStatuses.has(t.status)) return false;
      } else if (queue === 'MINE') {
        const mine =
          (t.assignedToId && myIdentifiers.includes(t.assignedToId)) ||
          (t.assignedToName && req.user.name && t.assignedToName === req.user.name);
        if (!mine) return false;
      } else if (queue === 'RESOLVED') {
        if (t.status !== 'RESOLVED' && t.status !== 'CLOSED') return false;
      }
      if (searchFilter) {
        const haystack = `${t.ticketNumber} ${t.title} ${t.employeeName} ${t.employeeId} ${t.category} ${t.assignedToName || ''} ${t.department || ''}`.toLowerCase();
        if (!haystack.includes(searchFilter)) return false;
      }
      return true;
    });

    res.json({
      success: true,
      data: {
        stats,
        tickets: filteredTickets,
        agents,
        viewer: {
          employeeId: req.user.employeeId || null,
          name: req.user.name,
          role: req.user.role,
          isItSupportAgent: Boolean(req.user.isItSupportAgent),
          isHrSupportAgent: Boolean(req.user.isHrSupportAgent),
        },
      },
    });
  }

  async function listTickets(req, res) {
    const filter = {};
    if (!canHandleUser(req.user)) {
      filter.employeeId = req.user.employeeId || req.user.id;
    } else if (req.query.employeeId) {
      filter.employeeId = req.query.employeeId;
    }
    if (req.query.status) filter.status = req.query.status;
    if (req.query.priority) filter.priority = req.query.priority;

    const tickets = await TicketModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ success: true, data: tickets });
  }

  async function getTicketDetail(req, res) {
    const ticket = await findTicket(req.params.id);
    const isHandler = canHandleUser(req.user);
    if (!isHandler && ticket.employeeId !== (req.user.employeeId || req.user.id)) {
      throw new AuthorizationError('Not authorized to view this ticket');
    }

    const commentFilter = { ticketId: ticket._id };
    if (!isHandler) commentFilter.visibility = 'PUBLIC';

    const comments = await CommentModel.find(commentFilter).sort({ createdAt: 1 }).lean();
    res.json({ success: true, data: { ticket, comments } });
  }

  async function updateTicket(req, res) {
    const ticket = await findTicket(req.params.id);
    const isHandler = canHandleUser(req.user);
    const isOwner = ticket.employeeId === (req.user.employeeId || req.user.id);

    if (!isHandler) {
      if (isOwner && req.body.status === 'OPEN' && ['RESOLVED', 'CLOSED'].includes(ticket.status)) {
        ticket.status = 'OPEN';
        ticket.timeline.push({
          action: 'TICKET_REOPENED',
          actorId: req.user.id,
          actorName: req.user.name,
          actorRole: req.user.role,
          details: req.body.remarks || 'Reopened by employee',
        });
        await ticket.save();
        return res.json({ success: true, data: ticket });
      }
      throw new AuthorizationError(`Only authorized ${helpdeskLabel} handlers can update ticket status or assignment`);
    }

    const changes = [];
    let newlyAssignedId = null;

    if (req.body.action === 'CLAIM') {
      const claimId = req.user.employeeId || req.user.id;
      ticket.assignedToId = claimId;
      ticket.assignedToName = req.user.name;
      if (ticket.status === 'OPEN' || ticket.status === 'ASSIGNED') {
        ticket.status = 'IN_PROGRESS';
      }
      changes.push(`Claimed by ${req.user.name} (Status: ${ticket.status})`);
    }

    if (req.body.assignedToId !== undefined || req.body.assignedToName !== undefined) {
      const nextAssignedId = req.body.assignedToId ? String(req.body.assignedToId).trim() : null;
      let nextAssignedName = req.body.assignedToName !== undefined ? String(req.body.assignedToName).trim() : '';

      if (nextAssignedId && !nextAssignedName) {
        const emp = await Employee.findOne({ employeeId: nextAssignedId }).select('employeeName').lean();
        if (emp) nextAssignedName = emp.employeeName;
      }

      if (nextAssignedId !== ticket.assignedToId || nextAssignedName !== ticket.assignedToName) {
        ticket.assignedToId = nextAssignedId;
        ticket.assignedToName = nextAssignedName;
        if (nextAssignedName && ticket.status === 'OPEN') {
          ticket.status = 'ASSIGNED';
        }
        if (nextAssignedName) {
          changes.push(`Assigned to ${nextAssignedName}`);
          if (nextAssignedId && nextAssignedId !== (req.user.employeeId || req.user.id)) {
            newlyAssignedId = nextAssignedId;
          }
        } else {
          changes.push('Unassigned ticket');
        }
      }
    }

    if (req.body.status && req.body.status !== ticket.status) {
      changes.push(`Status: ${ticket.status} -> ${req.body.status}`);
      ticket.status = req.body.status;
      if (req.body.status === 'RESOLVED') ticket.resolvedAt = new Date();
      if (req.body.status === 'CLOSED') ticket.closedAt = new Date();
    }
    if (req.body.priority && req.body.priority !== ticket.priority) {
      changes.push(`Priority: ${ticket.priority} -> ${req.body.priority}`);
      ticket.priority = req.body.priority;
    }
    if (req.body.resolutionNotes !== undefined) {
      const cleanResolution = String(req.body.resolutionNotes || '').trim();
      if (cleanResolution !== ticket.resolutionNotes) {
        ticket.resolutionNotes = cleanResolution;
        if (cleanResolution) changes.push(`Resolution: ${cleanResolution.slice(0, 120)}`);
      }
    }

    ticket.timeline.push({
      action: req.body.action === 'CLAIM' ? 'TICKET_CLAIMED' : 'TICKET_UPDATED',
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      details: changes.join('; ') || req.body.remarks || 'Updated ticket',
    });

    await ticket.save();

    await recordAudit({
      req,
      action: `${auditPrefix}_UPDATED`,
      resourceType: helpdeskLabel,
      resourceId: ticket.ticketNumber,
      details: { status: ticket.status, priority: ticket.priority, assignedTo: ticket.assignedToName },
    });

    if (ticket.employeeId && ticket.employeeId !== (req.user.employeeId || req.user.id)) {
      await notifyUserByEmployeeId(ticket.employeeId, {
        title: `${helpdeskLabel} ${ticket.ticketNumber} Updated`,
        message: `Status is now ${ticket.status}${ticket.assignedToName ? ` (Assigned: ${ticket.assignedToName})` : ''}.`,
        type: notificationTypes.updated,
        relatedRecordId: ticket.ticketNumber,
        relatedRoute: routePath,
      });
    }

    if (newlyAssignedId) {
      await notifyUserByEmployeeId(newlyAssignedId, {
        title: `Assigned ${helpdeskLabel} Ticket ${ticket.ticketNumber}`,
        message: `${req.user.name} assigned [${ticket.priority}] ${ticket.title} to you.`,
        type: notificationTypes.updated,
        relatedRecordId: ticket.ticketNumber,
        relatedRoute: routePath,
      });
    }

    res.json({ success: true, data: ticket });
  }

  async function addTicketComment(req, res) {
    const ticket = await findTicket(req.params.id);
    const isHandler = canHandleUser(req.user);
    const isOwner = ticket.employeeId === (req.user.employeeId || req.user.id);
    if (!isHandler && !isOwner) {
      throw new AuthorizationError('Not authorized to comment on this ticket');
    }

    const visibility = isHandler && req.body.visibility === 'INTERNAL' ? 'INTERNAL' : 'PUBLIC';
    const attachments = (req.files || []).map((f) => ({
      originalName: f.originalname,
      storageKey: path.join(uploadFolder, f.filename),
      mimeType: f.mimetype,
      size: f.size,
    }));

    const comment = await CommentModel.create({
      ticketId: ticket._id,
      ticketNumber: ticket.ticketNumber,
      authorId: req.user.id,
      authorName: req.user.name,
      authorRole: req.user.role,
      visibility,
      message: req.body.message.trim(),
      attachments,
    });

    if (attachments.length > 0) {
      ticket.attachments.push(...attachments);
    }
    ticket.timeline.push({
      action: visibility === 'INTERNAL' ? 'INTERNAL_REMARK' : 'COMMENT_ADDED',
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      details: req.body.message.slice(0, 120),
    });
    await ticket.save();

    if (visibility === 'PUBLIC' && isHandler && ticket.employeeId !== (req.user.employeeId || req.user.id)) {
      await notifyUserByEmployeeId(ticket.employeeId, {
        title: `Reply on ${ticket.ticketNumber}`,
        message: `${req.user.name}: ${req.body.message.slice(0, 100)}`,
        type: notificationTypes.updated,
        relatedRecordId: ticket.ticketNumber,
        relatedRoute: routePath,
      });
    } else if (!isHandler && ticket.assignedToId) {
      await notifyUserByEmployeeId(ticket.assignedToId, {
        title: `Employee Reply on ${ticket.ticketNumber}`,
        message: `${req.user.name}: ${req.body.message.slice(0, 100)}`,
        type: notificationTypes.updated,
        relatedRecordId: ticket.ticketNumber,
        relatedRoute: routePath,
      });
    }

    res.status(201).json({ success: true, data: comment });
  }

  async function downloadTicketAttachment(req, res) {
    const ticket = await findTicket(req.params.id);
    const isHandler = canHandleUser(req.user);
    if (!isHandler && ticket.employeeId !== (req.user.employeeId || req.user.id)) {
      throw new AuthorizationError('Not authorized');
    }

    const att = ticket.attachments.id(req.params.attachmentId);
    if (!att) throw new NotFoundError('Attachment not found');
    const fullPath = resolveSafePrivatePath(att.storageKey);
    if (!fs.existsSync(fullPath)) throw new NotFoundError('Attachment missing on disk');
    res.download(fullPath, att.originalName);
  }

  return {
    createTicket,
    getDashboard,
    listTickets,
    getTicketDetail,
    updateTicket,
    addTicketComment,
    downloadTicketAttachment,
  };
}
