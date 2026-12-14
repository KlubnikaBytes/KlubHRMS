import fs from 'fs';
import path from 'path';
import CalendarEvent, { EVENT_TYPES } from '../models/CalendarEvent.js';
import CalendarDocument from '../models/CalendarDocument.js';
import Employee from '../models/Employee.js';
import { isHrOrManagement } from '../config/permissions.js';
import { AuthorizationError, NotFoundError, ValidationError } from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { notifyRoles } from '../services/notificationService.js';

export async function listCalendarEvents(req, res) {
  const filter = {};
  if (req.query.year) {
    const y = String(req.query.year);
    filter.$or = [
      { startDate: { $regex: `^${y}` } },
      { endDate: { $regex: `^${y}` } },
    ];
  } else if (req.query.fromDate && req.query.toDate) {
    filter.startDate = { $lte: req.query.toDate };
    filter.endDate = { $gte: req.query.fromDate };
  }

  if (req.query.eventType) filter.eventType = req.query.eventType;

  if (!isHrOrManagement(req.user.role)) {
    const emp = req.user.employeeId
      ? await Employee.findOne({ employeeId: req.user.employeeId }).select('department').lean()
      : null;
    filter.visibility = { $in: ['ALL', 'DEPARTMENT'] };
    filter.$and = [
      {
        $or: [
          { applicableDepartments: 'ALL' },
          ...(emp?.department ? [{ applicableDepartments: emp.department }] : []),
        ],
      },
      {
        $or: [
          { applicableEmployees: 'ALL' },
          ...(req.user.employeeId ? [{ applicableEmployees: req.user.employeeId }] : []),
        ],
      },
    ];
  }

  const events = await CalendarEvent.find(filter).sort({ startDate: 1 }).lean();
  res.json({ success: true, data: events, eventTypes: EVENT_TYPES });
}

export async function createCalendarEvent(req, res) {
  const event = await CalendarEvent.create({
    ...req.body,
    endDate: req.body.endDate || req.body.startDate,
    createdById: req.user.id,
    createdByName: req.user.name,
  });

  await recordAudit({
    req,
    action: 'CALENDAR_EVENT_CREATED',
    resourceType: 'CalendarEvent',
    resourceId: event._id,
    details: { title: event.title, eventType: event.eventType, startDate: event.startDate },
  });

  if (event.notifyEmployees) {
    await notifyRoles(['employee', 'hr', 'manager', 'ceo'], {
      title: `Calendar Event: ${event.title}`,
      message: `${event.eventType.replace(/_/g, ' ')} on ${event.startDate}`,
      type: 'CALENDAR_EVENT',
      relatedRecordId: String(event._id),
      relatedRoute: '/calendar',
    });
  }

  res.status(201).json({ success: true, data: event });
}

export async function updateCalendarEvent(req, res) {
  const event = await CalendarEvent.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
  if (!event) throw new NotFoundError('Calendar event not found');
  await recordAudit({
    req,
    action: 'CALENDAR_EVENT_UPDATED',
    resourceType: 'CalendarEvent',
    resourceId: event._id,
  });
  res.json({ success: true, data: event });
}

export async function deleteCalendarEvent(req, res) {
  const event = await CalendarEvent.findByIdAndDelete(req.params.id);
  if (!event) throw new NotFoundError('Calendar event not found');
  await recordAudit({
    req,
    action: 'CALENDAR_EVENT_DELETED',
    resourceType: 'CalendarEvent',
    resourceId: event._id,
  });
  res.json({ success: true, message: 'Event deleted' });
}

export async function listCalendarDocuments(req, res) {
  const filter = {};
  if (req.query.year) {
    filter.year = Number(req.query.year);
  }
  if (!isHrOrManagement(req.user.role)) {
    filter.isVisibleToEmployees = true;
  }

  const docs = await CalendarDocument.find(filter).sort({ year: -1, createdAt: -1 }).lean();
  res.json({ success: true, data: docs });
}

export async function uploadCalendarDocument(req, res) {
  if (!req.file) {
    throw new ValidationError('Calendar document file is required');
  }

  const year = Number(req.body.year) || new Date().getFullYear();
  const title =
    String(req.body.title || '').trim() || `Company Holiday Calendar ${year}`;
  const description = String(req.body.description || '').trim();
  const isVisibleToEmployees = req.body.isVisibleToEmployees !== 'false';
  const storageKey = path.join('calendar', req.file.filename);

  const doc = await CalendarDocument.create({
    title,
    year,
    description,
    storageKey,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    isVisibleToEmployees,
    uploadedById: req.user.id,
    uploadedByName: req.user.name,
  });

  await recordAudit({
    req,
    action: 'CALENDAR_DOCUMENT_UPLOADED',
    resourceType: 'CalendarDocument',
    resourceId: String(doc._id),
    details: { title: doc.title, year: doc.year, fileName: doc.originalName },
  });

  if (isVisibleToEmployees && req.body.notifyEmployees === 'true') {
    await notifyRoles(
      ['employee', 'hr', 'manager', 'ceo'],
      {
        title: `Company Calendar Uploaded (${year})`,
        message: `${doc.title} (${doc.originalName}) is now available on Company Calendar.`,
        type: 'CALENDAR_EVENT',
        relatedRecordId: String(doc._id),
        relatedRoute: '/calendar',
      },
      req.user.id
    );
  }

  res.status(201).json({ success: true, data: doc });
}

export async function downloadCalendarDocument(req, res) {
  const doc = await CalendarDocument.findById(req.params.id).lean();
  if (!doc) throw new NotFoundError('Calendar document not found');

  if (!isHrOrManagement(req.user.role) && !doc.isVisibleToEmployees) {
    throw new AuthorizationError('This calendar document is not visible to employees');
  }

  const fullPath = resolveSafePrivatePath(doc.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Calendar document file missing on disk');
  }

  const stat = fs.statSync(fullPath);
  const disposition =
    req.query.download === '1' || req.query.download === 'true' ? 'attachment' : 'inline';
  const safeName = (doc.originalName || `${doc.title}.pdf`).replace(/"/g, '');

  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  fs.createReadStream(fullPath).pipe(res);
}

export async function deleteCalendarDocument(req, res) {
  const doc = await CalendarDocument.findById(req.params.id);
  if (!doc) throw new NotFoundError('Calendar document not found');

  try {
    const fullPath = resolveSafePrivatePath(doc.storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // Ignore missing file on disk during cleanup
  }

  await CalendarDocument.deleteOne({ _id: doc._id });

  await recordAudit({
    req,
    action: 'CALENDAR_DOCUMENT_DELETED',
    resourceType: 'CalendarDocument',
    resourceId: String(doc._id),
    details: { title: doc.title, year: doc.year },
  });

  res.json({ success: true, message: 'Calendar document deleted' });
}
