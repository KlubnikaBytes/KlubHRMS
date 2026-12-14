import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import LeaveType from '../models/LeaveType.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveApproval from '../models/LeaveApproval.js';
import CalendarEvent from '../models/CalendarEvent.js';
import env from '../config/env.js';
import { getTodayDateString } from '../utils/timezone.js';
import { ROLES, isHrOrManagement, normalizeRole } from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { buildLeaveApplicationEmail, sendMail } from '../services/emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';
import {
  ensureStandardLeaveTypes,
  round2,
  syncAndListLeaveBalances,
} from '../services/leaveAccrualService.js';
import {
  evaluateWorkflowAuthority,
  getHierarchyEmailRecipients,
  getReportingContext,
  getReportingContextMap,
  getVisibleScopeForActor,
} from '../utils/reportingManagerHelper.js';

async function getLeaveCalendarContext(startDate, endDate) {
  const events = await CalendarEvent.find({
    eventType: { $in: ['HOLIDAY', 'SPECIAL_WORKING_DAY'] },
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  })
    .select('eventType startDate endDate')
    .lean();

  const holidaySet = new Set();
  const specialWorkingSet = new Set();
  for (const ev of events) {
    let cur = new Date(`${(ev.startDate < startDate ? startDate : ev.startDate)}T00:00:00Z`);
    const end = new Date(`${(ev.endDate > endDate ? endDate : ev.endDate)}T00:00:00Z`);
    while (cur <= end) {
      const ymd = cur.toISOString().slice(0, 10);
      if (ev.eventType === 'HOLIDAY') holidaySet.add(ymd);
      if (ev.eventType === 'SPECIAL_WORKING_DAY') specialWorkingSet.add(ymd);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }
  return { holidaySet, specialWorkingSet };
}

function calculateWorkingDaysBetween(
  startDate,
  endDate,
  dayMode = 'FULL_DAY',
  { weeklyOffs = [0, 6], holidaySet = new Set(), specialWorkingSet = new Set() } = {}
) {
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    throw new ValidationError('Invalid start or end date');
  }

  const offSet = new Set(Array.isArray(weeklyOffs) && weeklyOffs.length ? weeklyOffs : [0, 6]);
  if (offSet.size >= 7) {
    offSet.clear();
    offSet.add(0);
    offSet.add(6);
  }

  if (dayMode === 'HALF_DAY') {
    if (startDate !== endDate) {
      throw new ValidationError('Half-day leave can only be applied for a single date');
    }
    const dow = s.getUTCDay();
    const isWorking = !holidaySet.has(startDate) && (!offSet.has(dow) || specialWorkingSet.has(startDate));
    if (!isWorking) {
      throw new ValidationError('Half-day leave cannot be applied on a weekly off or company holiday');
    }
    return 0.5;
  }

  let workingDays = 0;
  const cursor = new Date(s.getTime());
  let safety = 0;
  while (cursor <= e && safety < 370) {
    const ymd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    if (!holidaySet.has(ymd) && (!offSet.has(dow) || specialWorkingSet.has(ymd))) {
      workingDays += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }

  if (workingDays <= 0) {
    throw new ValidationError('Selected dates contain no scheduled working days (only weekly offs or company holidays)');
  }
  return workingDays;
}

export async function listLeaveTypes(_req, res) {
  const types = await ensureStandardLeaveTypes();
  res.json({ success: true, data: types });
}

export async function createLeaveType(req, res) {
  const { code, name, description = '', defaultAnnualQuota = 0, isPaid = true, allowHalfDay = true } = req.body;
  const cleanCode = code.toUpperCase().trim();
  const cleanName = name.trim();

  let lt = await LeaveType.findOne({ code: cleanCode });
  if (lt && lt.isActive) {
    throw new ConflictError(`Leave type '${cleanCode}' already exists`);
  }

  if (lt) {
    lt.name = cleanName;
    lt.description = description;
    lt.defaultAnnualQuota = Number(defaultAnnualQuota || 0);
    lt.isPaid = Boolean(isPaid);
    lt.allowHalfDay = Boolean(allowHalfDay);
    lt.isActive = true;
    await lt.save();
  } else {
    lt = await LeaveType.create({
      code: cleanCode,
      name: cleanName,
      description,
      defaultAnnualQuota: Number(defaultAnnualQuota || 0),
      isPaid: Boolean(isPaid),
      allowHalfDay: Boolean(allowHalfDay),
    });
  }

  await recordAudit({
    req,
    action: 'LEAVE_TYPE_CREATED',
    resourceType: 'LeaveType',
    resourceId: lt.code,
  });
  res.status(201).json({ success: true, data: lt });
}

export async function updateLeaveType(req, res) {
  const idOrCode = String(req.params.id || '').trim();
  const lt = await LeaveType.findOne(
    idOrCode.match(/^[0-9a-fA-F]{24}$/)
      ? { _id: idOrCode }
      : { code: idOrCode.toUpperCase() }
  );
  if (!lt) throw new NotFoundError('Leave type not found');

  const prevCode = lt.code;
  if (req.body.code !== undefined) {
    const nextCode = String(req.body.code).toUpperCase().trim();
    if (nextCode !== prevCode) {
      const conflict = await LeaveType.findOne({ code: nextCode, _id: { $ne: lt._id } }).lean();
      if (conflict) throw new ConflictError(`Leave type code '${nextCode}' already exists`);
      lt.code = nextCode;
    }
  }
  if (req.body.name !== undefined) lt.name = String(req.body.name).trim();
  if (req.body.description !== undefined) lt.description = String(req.body.description).trim();
  if (req.body.defaultAnnualQuota !== undefined) lt.defaultAnnualQuota = Number(req.body.defaultAnnualQuota || 0);
  if (req.body.isPaid !== undefined) lt.isPaid = Boolean(req.body.isPaid);
  if (req.body.allowHalfDay !== undefined) lt.allowHalfDay = Boolean(req.body.allowHalfDay);

  await lt.save();

  await LeaveBalance.updateMany(
    { leaveTypeCode: prevCode },
    { $set: { leaveTypeCode: lt.code, leaveTypeName: lt.name } }
  );

  await recordAudit({
    req,
    action: 'LEAVE_TYPE_UPDATED',
    resourceType: 'LeaveType',
    resourceId: lt.code,
    details: { name: lt.name, defaultAnnualQuota: lt.defaultAnnualQuota, isPaid: lt.isPaid },
  });

  res.json({ success: true, data: lt });
}

export async function deleteLeaveType(req, res) {
  const idOrCode = String(req.params.id || '').trim();
  const lt = await LeaveType.findOne(
    idOrCode.match(/^[0-9a-fA-F]{24}$/)
      ? { _id: idOrCode }
      : { code: idOrCode.toUpperCase() }
  );
  if (!lt) throw new NotFoundError('Leave type not found');
  if (lt.code === 'LWP') {
    throw new ValidationError('Default Unpaid Leave (LWP) cannot be deleted');
  }

  lt.isActive = false;
  await lt.save();
  await LeaveBalance.deleteMany({ leaveTypeCode: lt.code, used: 0, pending: 0 });

  await recordAudit({
    req,
    action: 'LEAVE_TYPE_DELETED',
    resourceType: 'LeaveType',
    resourceId: lt.code,
  });

  res.json({ success: true, message: `Leave type '${lt.name}' removed` });
}

export async function listLeaveBalances(req, res) {
  const year = Number(req.query.year) || new Date().getFullYear();
  const scope = await getVisibleScopeForActor(req.user);

  let employeeIds = null;
  if (!scope.unrestricted) {
    employeeIds = scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'];
  } else if (req.query.employeeId) {
    employeeIds = [String(req.query.employeeId).trim()];
  }

  const enriched = await syncAndListLeaveBalances({ employeeIds, year });
  res.json({ success: true, data: enriched });
}

export async function upsertLeaveBalance(req, res) {
  const { employeeId, leaveTypeCode, year = new Date().getFullYear(), allocated, carriedForward = 0 } = req.body;
  const lt = await LeaveType.findOne({ code: String(leaveTypeCode).toUpperCase().trim() }).lean();
  if (!lt) throw new NotFoundError(`Leave type '${leaveTypeCode}' not found`);

  const balance = await LeaveBalance.findOneAndUpdate(
    { employeeId: employeeId.trim(), leaveTypeCode: lt.code, year: Number(year) },
    {
      $set: {
        leaveTypeName: lt.name,
        allocated: Number(allocated),
        carriedForward: Number(carriedForward),
        manualOverride: true,
      },
    },
    { upsert: true, new: true }
  );

  await recordAudit({
    req,
    action: 'LEAVE_BALANCE_UPDATED',
    resourceType: 'LeaveBalance',
    resourceId: `${employeeId}:${lt.code}:${year}`,
    details: { allocated, carriedForward },
  });

  res.json({ success: true, data: balance.toJSON() });
}

export async function submitLeaveApplication(req, res) {
  const empId = isHrOrManagement(req.user.role) && req.body.employeeId
    ? req.body.employeeId
    : req.user.employeeId;
  if (!empId) {
    throw new ValidationError('Employee profile is required to submit leave');
  }

  const employee = await Employee.findOne({ employeeId: empId }).lean();
  if (!employee) throw new NotFoundError('Employee record not found');

  const {
    leaveTypeCode,
    startDate,
    endDate,
    dayMode = 'FULL_DAY',
    halfDaySession = '',
    reason,
    emergencyContact = '',
  } = req.body;

  const lt = await LeaveType.findOne({ code: String(leaveTypeCode).toUpperCase().trim(), isActive: true }).lean();
  if (!lt) throw new NotFoundError(`Leave type '${leaveTypeCode}' not found`);

  const calCtx = await getLeaveCalendarContext(startDate, endDate);
  const totalDays = calculateWorkingDaysBetween(startDate, endDate, dayMode, {
    weeklyOffs: employee.weeklyOffs || [0, 6],
    ...calCtx,
  });

  // Prevent overlapping leave applications for the same employee
  const overlapping = await LeaveApplication.find({
    employeeId: empId,
    status: { $in: ['PENDING', 'APPROVED'] },
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  }).lean();

  for (const ov of overlapping) {
    const bothHalfSameDay =
      dayMode === 'HALF_DAY' &&
      ov.dayMode === 'HALF_DAY' &&
      startDate === ov.startDate &&
      endDate === ov.endDate &&
      halfDaySession &&
      ov.halfDaySession &&
      halfDaySession !== ov.halfDaySession;
    if (!bothHalfSameDay) {
      throw new ConflictError(
        `Selected dates overlap with your existing ${ov.status.toLowerCase()} leave (${ov.applicationId}: ${ov.startDate} to ${ov.endDate}).`
      );
    }
  }

  const year = Number(startDate.slice(0, 4)) || new Date().getFullYear();

  await syncAndListLeaveBalances({ employeeIds: [empId], year });
  const balance = await LeaveBalance.findOne({
    employeeId: empId,
    leaveTypeCode: lt.code,
    year,
  });
  if (!balance) {
    throw new NotFoundError('Leave balance bucket not initialized');
  }

  if (lt.isPaid && lt.defaultAnnualQuota > 0) {
    const available = round2(balance.allocated + balance.carriedForward - balance.used - balance.pending);
    if (totalDays > available) {
      throw new ValidationError(
        `Insufficient ${lt.name} balance. Credited so far: ${available} days, requested: ${totalDays} days.`
      );
    }
  }

  const applicationId = `LV-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const supportingDocument = req.file
    ? {
        originalName: req.file.originalname,
        storageKey: path.join('leaves', req.file.filename),
        mimeType: req.file.mimetype,
        size: req.file.size,
      }
    : undefined;

  const leaveApp = await LeaveApplication.create({
    applicationId,
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    designation: employee.designation,
    department: employee.department,
    leaveTypeCode: lt.code,
    leaveTypeName: lt.name,
    startDate,
    endDate,
    dayMode,
    halfDaySession: dayMode === 'HALF_DAY' ? halfDaySession : '',
    totalDays,
    reason: reason.trim(),
    emergencyContact,
    supportingDocument,
    status: 'PENDING',
  });

  await LeaveBalance.updateOne({ _id: balance._id }, { $inc: { pending: totalDays } });

  // Route directly to Reporting Manager (if assigned under an employee) keeping Leadership & HR in CC
  const hierarchy = await getHierarchyEmailRecipients(employee.employeeId, [
    employee.officialEmail,
    employee.personalEmail,
  ]);
  const toEmails = hierarchy.hasDelegatedRm && hierarchy.reportingManagerEmail
    ? [hierarchy.reportingManagerEmail]
    : Array.from(new Set([env.LEAVE_EMAIL_TO, ...hierarchy.mgmtEmails].filter(Boolean)));
  const ccEmails = Array.from(
    new Set(
      [
        env.LEAVE_EMAIL_CC,
        ...(hierarchy.hasDelegatedRm ? hierarchy.mgmtEmails : []),
        ...hierarchy.hrEmails,
      ].filter((e) => e && !toEmails.includes(e))
    )
  );

  const emailPayload = {
    ...buildLeaveApplicationEmail(leaveApp),
    ...(toEmails.length ? { to: toEmails } : {}),
    ...(ccEmails.length ? { cc: ccEmails } : {}),
  };
  const emailResult = await sendMail(emailPayload);
  if (emailResult.sent) {
    leaveApp.emailNotified = true;
    await leaveApp.save();
  }

  await recordAudit({
    req,
    action: 'LEAVE_APPLICATION_SUBMITTED',
    resourceType: 'LeaveApplication',
    resourceId: leaveApp.applicationId,
    details: { employeeId: employee.employeeId, leaveTypeCode: lt.code, totalDays },
  });

  if (hierarchy.hasDelegatedRm && hierarchy.ctx?.reportingManagerId) {
    await notifyUserByEmployeeId(hierarchy.ctx.reportingManagerId, {
      title: `Leave Approval Required: ${employee.employeeName}`,
      message: `${employee.employeeName} (Direct Report) applied for ${totalDays} day(s) of ${lt.name} (${startDate}).`,
      type: 'LEAVE_SUBMITTED',
      relatedRecordId: leaveApp.applicationId,
      relatedRoute: '/leave',
    });
    await notifyRoles(
      ['super_admin', 'ceo', 'manager', 'hr'],
      {
        title: `New Leave Application (Managed by ${hierarchy.ctx.reportingManagerName})`,
        message: `${employee.employeeName} applied for ${totalDays} day(s) of ${lt.name} (${startDate}) — View Only.`,
        type: 'LEAVE_SUBMITTED',
        relatedRecordId: leaveApp.applicationId,
        relatedRoute: '/leave',
      },
      req.user.id
    );
  } else {
    await notifyRoles(['super_admin', 'ceo', 'manager', 'hr'], {
      title: 'New Leave Application',
      message: `${employee.employeeName} applied for ${totalDays} day(s) of ${lt.name} (${startDate})`,
      type: 'LEAVE_SUBMITTED',
      relatedRecordId: leaveApp.applicationId,
      relatedRoute: '/leave',
    });
  }

  res.status(201).json({
    success: true,
    data: leaveApp,
    emailResult,
  });
}

export async function listLeaveApplications(req, res) {
  const scope = await getVisibleScopeForActor(req.user);
  const filter = {};
  if (!scope.unrestricted) {
    filter.employeeId = { $in: scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'] };
  } else if (req.query.employeeId) {
    filter.employeeId = req.query.employeeId;
  }

  if (req.query.status) filter.status = req.query.status;
  if (req.query.leaveTypeCode) filter.leaveTypeCode = req.query.leaveTypeCode;

  const [applications, approvals] = await Promise.all([
    LeaveApplication.find(filter).sort({ createdAt: -1 }).limit(200).lean(),
    LeaveApproval.find(
      !scope.unrestricted
        ? { employeeId: { $in: scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'] } }
        : {}
    )
      .sort({ decidedAt: -1 })
      .limit(200)
      .lean(),
  ]);

  const ctxMap = await getReportingContextMap(applications.map((a) => a.employeeId));
  const approvalByAppId = new Map(approvals.map((a) => [a.applicationId, a]));
  const enriched = applications.map((app) => {
    const auth = evaluateWorkflowAuthority(req.user, ctxMap.get(app.employeeId), 'LEAVE', {
      targetEmployeeId: app.employeeId,
    });
    return {
      ...app,
      approvalRecord: approvalByAppId.get(app.applicationId) || null,
      canDecide: auth.canApprove && app.status === 'PENDING',
      viewerCanApprove: auth.canApprove,
      approvalRestrictionReason: auth.reason,
      reportingManagerId: auth.reportingManagerId,
      reportingManagerName: auth.reportingManagerName,
      managedByDelegatedRm: auth.managedByDelegatedRm,
    };
  });

  res.json({ success: true, data: enriched });
}

export async function decideLeaveApplication(req, res) {
  const { decision, remarks = '' } = req.body;
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new ValidationError('Decision must be APPROVED or REJECTED');
  }

  const targetQuery = {
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { applicationId: req.params.id },
    ],
  };

  const existingApp = await LeaveApplication.findOne(targetQuery).lean();
  if (!existingApp) {
    throw new NotFoundError('Leave application not found');
  }

  const reportingCtx = await getReportingContext(existingApp.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'LEAVE', {
    targetEmployeeId: existingApp.employeeId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  // Atomic concurrency-safe guard: only transition if currently PENDING
  const updated = await LeaveApplication.findOneAndUpdate(
    {
      ...targetQuery,
      status: 'PENDING',
    },
    {
      $set: {
        status: decision,
        reviewedBy: req.user.id,
        reviewedByName: req.user.name,
        reviewedByRole: req.user.role,
        reviewedAt: new Date(),
        reviewRemarks: remarks,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ConflictError('Leave application not found or already processed by another reviewer');
  }

  const year = Number(updated.startDate.slice(0, 4)) || new Date().getFullYear();
  if (decision === 'APPROVED') {
    await LeaveBalance.updateOne(
      { employeeId: updated.employeeId, leaveTypeCode: updated.leaveTypeCode, year },
      { $inc: { pending: -updated.totalDays, used: updated.totalDays } }
    );
  } else {
    await LeaveBalance.updateOne(
      { employeeId: updated.employeeId, leaveTypeCode: updated.leaveTypeCode, year },
      { $inc: { pending: -updated.totalDays } }
    );
  }

  const approval = await LeaveApproval.create({
    applicationId: updated.applicationId,
    leaveApplicationRef: updated._id,
    employeeId: updated.employeeId,
    employeeName: updated.employeeName,
    submittedAt: updated.createdAt,
    reviewerId: req.user.id,
    reviewerName: req.user.name,
    reviewerRole: req.user.role,
    decision,
    remarks,
    decidedAt: updated.reviewedAt,
  });

  const employee = await Employee.findOne({ employeeId: updated.employeeId }).lean();
  const recipientEmail = employee?.officialEmail || employee?.personalEmail;
  let emailResult = null;
  if (recipientEmail) {
    const managerCc = String(
      env.LEAVE_DECISION_EMAIL_CC || env.PIP_EMAIL_CC || 'asifshaikh@klubnikabytes.com'
    ).trim();
    const hrCc = String(env.LEAVE_EMAIL_CC || 'hr@klubnikabytes.com').trim();
    const decisionCc = Array.from(
      new Set(
        [managerCc, hrCc].filter(
          (addr) => addr && addr.toLowerCase() !== recipientEmail.trim().toLowerCase()
        )
      )
    );
    emailResult = await sendMail({
      channel: 'LEAVE_DECISION',
      to: recipientEmail,
      cc: decisionCc,
      subject: `Leave Application ${decision} – ${updated.applicationId}`,
      text: `Dear ${updated.employeeName},\n\nYour leave application (${updated.applicationId}) for ${updated.leaveTypeName} (${updated.startDate} to ${updated.endDate}) has been ${decision} by ${req.user.name}.\nRemarks: ${remarks || 'None'}\n\nRegards,\nKlubHRMS — a Klubnika Bytes (KB) product`,
      relatedRecordId: updated.applicationId,
    });
  }

  await recordAudit({
    req,
    action: `LEAVE_APPLICATION_${decision}`,
    resourceType: 'LeaveApplication',
    resourceId: updated.applicationId,
    details: { employeeId: updated.employeeId, remarks },
  });

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Leave ${decision}`,
    message: `Your ${updated.leaveTypeName} (${updated.startDate}) was ${decision.toLowerCase()} by ${req.user.name}.`,
    type: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
    relatedRecordId: updated.applicationId,
    relatedRoute: '/leave',
  });

  // Keep HR in copy on leave decisions (view-only)
  await notifyRoles(
    ['hr'],
    {
      title: `Leave ${decision}: ${updated.employeeName}`,
      message: `${updated.applicationId} (${updated.startDate} to ${updated.endDate}) was ${decision.toLowerCase()} by ${req.user.name}.`,
      type: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
      relatedRecordId: updated.applicationId,
      relatedRoute: '/leave',
    },
    req.user.id
  );

  res.json({
    success: true,
    data: { application: updated, approval, emailResult },
  });
}

export async function withdrawLeaveApplication(req, res) {
  const targetQuery = {
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { applicationId: req.params.id },
    ],
  };

  const existing = await LeaveApplication.findOne(targetQuery).lean();
  if (!existing) {
    throw new NotFoundError('Leave application not found');
  }

  const isOwner = Boolean(req.user.employeeId && existing.employeeId === req.user.employeeId);
  if (!isOwner) {
    const reportingCtx = await getReportingContext(existing.employeeId);
    const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'LEAVE', {
      targetEmployeeId: existing.employeeId,
    });
    if (!auth.canApprove) {
      throw new AuthorizationError('Only the applicant or their approving manager can withdraw this leave');
    }
  }

  if (!['PENDING', 'APPROVED'].includes(existing.status)) {
    throw new ConflictError(`Cannot withdraw leave application with status '${existing.status}'`);
  }

  const todayStr = getTodayDateString();
  if (existing.status === 'APPROVED' && existing.startDate < todayStr) {
    throw new ValidationError('Approved leave that has already started or passed cannot be withdrawn');
  }

  const reason = String(req.body?.reason || '').trim() || 'Withdrawn by applicant';
  const prevStatus = existing.status;

  const updated = await LeaveApplication.findOneAndUpdate(
    { _id: existing._id, status: prevStatus },
    {
      $set: {
        status: 'CANCELLED',
        reviewRemarks: reason,
        reviewedBy: req.user.id,
        reviewedByName: req.user.name,
        reviewedByRole: req.user.role,
        reviewedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ConflictError('Leave application was modified concurrently; please refresh');
  }

  const year = Number(updated.startDate.slice(0, 4)) || new Date().getFullYear();
  const bal = await LeaveBalance.findOne({
    employeeId: updated.employeeId,
    leaveTypeCode: updated.leaveTypeCode,
    year,
  });
  if (bal) {
    if (prevStatus === 'PENDING') {
      bal.pending = Math.max(0, round2((bal.pending || 0) - updated.totalDays));
    } else if (prevStatus === 'APPROVED') {
      bal.used = Math.max(0, round2((bal.used || 0) - updated.totalDays));
    }
    await bal.save();
  }

  await recordAudit({
    req,
    action: 'LEAVE_APPLICATION_WITHDRAWN',
    resourceType: 'LeaveApplication',
    resourceId: updated.applicationId,
    details: { employeeId: updated.employeeId, previousStatus: prevStatus, totalDays: updated.totalDays, reason },
  });

  await notifyRoles(
    ['super_admin', 'ceo', 'manager', 'hr'],
    {
      title: `Leave Withdrawn: ${updated.employeeName}`,
      message: `${updated.applicationId} (${updated.startDate} to ${updated.endDate}, ${updated.totalDays}d) was withdrawn.`,
      type: 'LEAVE_SUBMITTED',
      relatedRecordId: updated.applicationId,
      relatedRoute: '/leave',
    },
    req.user.id
  );

  res.json({ success: true, data: updated });
}

export async function downloadLeaveDocument(req, res) {
  const app = await LeaveApplication.findOne({
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { applicationId: req.params.id },
    ],
  }).lean();

  if (!app || !app.supportingDocument?.storageKey) {
    throw new NotFoundError('Supporting document not found');
  }

  const scope = await getVisibleScopeForActor(req.user);
  if (
    !scope.unrestricted &&
    app.employeeId !== req.user.employeeId &&
    !scope.directReportIds.includes(app.employeeId)
  ) {
    throw new AuthorizationError('Not authorized to access this document');
  }

  const fullPath = resolveSafePrivatePath(app.supportingDocument.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Document file missing on disk');
  }
  res.download(fullPath, app.supportingDocument.originalName);
}
