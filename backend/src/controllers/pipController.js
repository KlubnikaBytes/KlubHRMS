import Employee from '../models/Employee.js';
import User from '../models/User.js';
import PerformanceImprovementPlan from '../models/PerformanceImprovementPlan.js';
import { isHrOrManagement, normalizeRole } from '../config/permissions.js';
import { AuthorizationError, ConflictError, NotFoundError, ValidationError } from '../utils/errors.js';
import { getTodayDateString } from '../utils/timezone.js';
import {
  canHandleTargetEmployeePip,
  canHrViewerSeePipInManagementQueue,
  canReducePipDays,
  computeWorkingDayProgress,
  computeWorkingDates,
  getHolidayCalendarContext,
  nextDateStr,
} from '../utils/pipHelper.js';
import { recordAudit } from '../services/auditService.js';
import { buildPipNotificationEmail, sendMail } from '../services/emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';
import { runWeeklyPipReminderCheck } from '../services/pipReminderService.js';
import {
  evaluateWorkflowAuthority,
  getReportingContext,
  getReportingContextMap,
  getVisibleScopeForActor,
} from '../utils/reportingManagerHelper.js';

async function generatePipCode() {
  const year = new Date().getFullYear();
  const prefix = `KB-PIP-${year}-`;
  const latest = await PerformanceImprovementPlan.findOne({ pipCode: { $regex: `^${prefix}` } })
    .sort({ pipCode: -1 })
    .select('pipCode')
    .lean();
  let seq = 1;
  if (latest?.pipCode) {
    const tail = Number(latest.pipCode.slice(prefix.length));
    if (Number.isFinite(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function findPipByParam(idOrCode) {
  const pip = await PerformanceImprovementPlan.findOne({
    $or: [
      { _id: String(idOrCode).match(/^[0-9a-fA-F]{24}$/) ? idOrCode : null },
      { pipCode: idOrCode },
    ],
  });
  if (!pip) throw new NotFoundError('PIP record not found');
  return pip;
}

function sanitizePipForOwner(pipDoc, todayStr) {
  const obj = typeof pipDoc.toObject === 'function' ? pipDoc.toObject() : { ...pipDoc };
  obj.progress = computeWorkingDayProgress(obj, todayStr);
  obj.checkIns = (obj.checkIns || []).filter((c) => c.visibility !== 'INTERNAL');
  obj.canManage = false;
  obj.canReduceDays = false;
  return obj;
}

function enrichPipForHandler(pipDoc, actorUser, todayStr, reportingCtx = null) {
  const obj = typeof pipDoc.toObject === 'function' ? pipDoc.toObject() : { ...pipDoc };
  obj.progress = computeWorkingDayProgress(obj, todayStr);
  const manageAuth = reportingCtx
    ? evaluateWorkflowAuthority(actorUser, reportingCtx, 'PIP', {
        targetEmployeeId: obj.employeeId,
        targetRole: obj.targetRole,
      })
    : {
        canApprove: canHandleTargetEmployeePip(actorUser, obj.employeeId, obj.targetRole),
        reason: '',
        reportingManagerId: null,
        reportingManagerName: '',
        managedByDelegatedRm: false,
      };
  const reduceAuth = reportingCtx
    ? evaluateWorkflowAuthority(actorUser, reportingCtx, 'PIP', {
        targetEmployeeId: obj.employeeId,
        targetRole: obj.targetRole,
        isReduceDays: true,
      })
    : {
        canApprove: canReducePipDays(actorUser, obj.employeeId, obj.targetRole),
      };
  obj.canManage = Boolean(manageAuth.canApprove);
  obj.canReduceDays = Boolean(reduceAuth.canApprove);
  obj.approvalRestrictionReason = manageAuth.reason || '';
  obj.reportingManagerId = manageAuth.reportingManagerId || null;
  obj.reportingManagerName = manageAuth.reportingManagerName || '';
  obj.managedByDelegatedRm = Boolean(manageAuth.managedByDelegatedRm);
  return obj;
}

export async function getPipDashboard(req, res) {
  const todayStr = getTodayDateString();
  const myEmpId = req.user.employeeId;

  const myRawPips = myEmpId
    ? await PerformanceImprovementPlan.find({ employeeId: myEmpId }).sort({ createdAt: -1 }).lean()
    : [];

  const myPips = myRawPips.map((p) => sanitizePipForOwner(p, todayStr));
  const myStats = {
    total: myPips.length,
    active: myPips.filter((p) => p.status === 'ACTIVE' || p.status === 'EXTENDED').length,
    passed: myPips.filter((p) => p.status === 'COMPLETED_PASSED').length,
    extended: myPips.filter((p) => p.status === 'EXTENDED').length,
    failed: myPips.filter((p) => p.status === 'FAILED_ESCALATED').length,
    cancelled: myPips.filter((p) => p.status === 'CANCELLED').length,
    reasons: myPips.reduce((acc, p) => {
      const key = p.reasonCategory || 'Other';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {}),
  };

  const scope = await getVisibleScopeForActor(req.user);
  const canManage = isHrOrManagement(req.user.role) || scope.isReportingManager;
  if (!canManage) {
    return res.json({
      success: true,
      data: {
        canManage: false,
        isReportingManager: false,
        myPips,
        myStats,
        teamPips: [],
        teamStats: null,
        employeeSummary: [],
        eligibleTargets: [],
      },
    });
  }

  const pipQuery = scope.unrestricted
    ? {}
    : { employeeId: { $in: scope.directReportIds.length ? scope.directReportIds : ['__NONE__'] } };
  const empQuery = scope.unrestricted
    ? { status: 'active' }
    : { status: 'active', employeeId: { $in: scope.directReportIds.length ? scope.directReportIds : ['__NONE__'] } };

  const [allPips, activeEmployees, linkedUsers] = await Promise.all([
    PerformanceImprovementPlan.find(pipQuery).sort({ createdAt: -1 }).limit(500).lean(),
    Employee.find(empQuery)
      .select('employeeId employeeName department designation officialEmail personalEmail assignedRole reportingManagerId reportingManagerName weeklyOffs')
      .sort({ employeeName: 1 })
      .lean(),
    User.find({ isActive: true }).select('employeeId role').lean(),
  ]);

  const roleByEmpId = new Map(linkedUsers.map((u) => [u.employeeId, normalizeRole(u.role)]));
  const ctxMap = await getReportingContextMap([
    ...allPips.map((p) => p.employeeId),
    ...activeEmployees.map((e) => e.employeeId),
  ]);
  const visibleTeamPips = allPips
    .filter((p) => !scope.unrestricted || canHrViewerSeePipInManagementQueue(req.user, p))
    .map((p) => enrichPipForHandler(p, req.user, todayStr, ctxMap.get(p.employeeId)));

  const queueFilter = String(req.query.status || '').trim().toUpperCase();
  const searchFilter = String(req.query.search || '').trim().toLowerCase();

  const filteredTeamPips = visibleTeamPips.filter((p) => {
    if (queueFilter === 'ONGOING') {
      if (p.status !== 'ACTIVE' && p.status !== 'EXTENDED') return false;
    } else if (queueFilter && p.status !== queueFilter) {
      return false;
    }
    if (searchFilter) {
      const hay = `${p.pipCode} ${p.employeeName} ${p.employeeId} ${p.department} ${p.reasonCategory} ${p.reasonSummary}`.toLowerCase();
      if (!hay.includes(searchFilter)) return false;
    }
    return true;
  });

  const activeOngoing = visibleTeamPips.filter((p) => p.status === 'ACTIVE' || p.status === 'EXTENDED');
  const teamStats = {
    totalIssued: visibleTeamPips.length,
    activeCount: activeOngoing.length,
    passedCount: visibleTeamPips.filter((p) => p.status === 'COMPLETED_PASSED').length,
    extendedCount: visibleTeamPips.filter((p) => p.status === 'EXTENDED').length,
    failedCount: visibleTeamPips.filter((p) => p.status === 'FAILED_ESCALATED').length,
    dueSoonCount: activeOngoing.filter((p) => (p.progress?.remainingWorkingDays ?? 5) <= 1).length,
  };

  // Aggregate per employee: how many PIPs they received, active status & reasons
  const summaryMap = new Map();
  for (const p of visibleTeamPips) {
    if (!summaryMap.has(p.employeeId)) {
      summaryMap.set(p.employeeId, {
        employeeId: p.employeeId,
        employeeName: p.employeeName,
        department: p.department,
        designation: p.designation,
        targetRole: p.targetRole,
        totalPips: 0,
        isCurrentlyOnPip: false,
        activeStatus: null,
        activeEndDate: null,
        reasons: [],
      });
    }
    const row = summaryMap.get(p.employeeId);
    row.totalPips += 1;
    if (p.status === 'ACTIVE' || p.status === 'EXTENDED') {
      row.isCurrentlyOnPip = true;
      row.activeStatus = p.status;
      row.activeEndDate = p.endDate;
    }
    if (p.reasonSummary) {
      row.reasons.push({
        pipCode: p.pipCode,
        category: p.reasonCategory,
        summary: p.reasonSummary,
        status: p.status,
      });
    }
  }

  const eligibleTargets = activeEmployees
    .map((emp) => ({
      ...emp,
      resolvedRole: roleByEmpId.get(emp.employeeId) || normalizeRole(emp.assignedRole || 'employee'),
    }))
    .filter((emp) =>
      evaluateWorkflowAuthority(req.user, ctxMap.get(emp.employeeId), 'PIP', {
        targetEmployeeId: emp.employeeId,
        targetRole: emp.resolvedRole,
      }).canApprove
    );

  res.json({
    success: true,
    data: {
      canManage: true,
      isReportingManager: scope.isReportingManager,
      directReportIds: scope.directReportIds,
      myPips,
      myStats,
      teamPips: filteredTeamPips,
      teamStats,
      employeeSummary: Array.from(summaryMap.values()),
      eligibleTargets,
    },
  });
}

export async function createPip(req, res) {
  const {
    employeeId,
    reasonCategory = 'Productivity & Delivery',
    reasonSummary,
    detailedGaps = [],
    recoveryPlan,
    actionItems = [],
    startDate,
    workingDaysDuration = 5,
    sendEmailNotification = true,
  } = req.body;

  if (!employeeId) throw new ValidationError('Target employeeId is required');
  if (!reasonSummary || !String(reasonSummary).trim()) {
    throw new ValidationError('Reason why employee is placed on PIP is required');
  }
  if (!recoveryPlan || !String(recoveryPlan).trim()) {
    throw new ValidationError('Recovery plan (how to recover) is required');
  }

  const employee = await Employee.findOne({ employeeId: String(employeeId).trim() }).lean();
  if (!employee) throw new NotFoundError('Target employee not found');

  const linkedUser = await User.findOne({ employeeId: employee.employeeId })
    .select('email role isActive')
    .lean();
  const targetRole = normalizeRole(linkedUser?.role || employee.assignedRole || 'employee');
  const reportingCtx = await getReportingContext(employee.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
    targetEmployeeId: employee.employeeId,
    targetRole,
  });

  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  const existingActive = await PerformanceImprovementPlan.findOne({
    employeeId: employee.employeeId,
    status: { $in: ['ACTIVE', 'EXTENDED'] },
  }).lean();
  if (existingActive) {
    throw new ConflictError(
      `${employee.employeeName} already has an active PIP (${existingActive.pipCode})`
    );
  }

  const baseStartDate = startDate || getTodayDateString();
  const calCtx = await getHolidayCalendarContext(baseStartDate, 120);
  const schedule = computeWorkingDates(
    baseStartDate,
    Number(workingDaysDuration) || 5,
    employee.weeklyOffs || [0, 6],
    calCtx
  );

  const normalizedGaps = (Array.isArray(detailedGaps) ? detailedGaps : [detailedGaps])
    .map((g) => String(g || '').trim())
    .filter(Boolean);

  const normalizedActionItems = (Array.isArray(actionItems) ? actionItems : [])
    .map((item) => {
      if (typeof item === 'string') {
        return { title: item.trim(), targetMetric: '', status: 'PENDING' };
      }
      return {
        title: String(item?.title || '').trim(),
        targetMetric: String(item?.targetMetric || '').trim(),
        status: 'PENDING',
      };
    })
    .filter((i) => i.title);

  const pipCode = await generatePipCode();
  const pip = await PerformanceImprovementPlan.create({
    pipCode,
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    department: employee.department || '',
    designation: employee.designation || '',
    targetRole,
    status: 'ACTIVE',
    workingDaysDuration: schedule.workingDates.length,
    startDate: schedule.startDate,
    endDate: schedule.endDate,
    workingDates: schedule.workingDates,
    reasonCategory,
    reasonSummary: String(reasonSummary).trim(),
    detailedGaps: normalizedGaps,
    recoveryPlan: String(recoveryPlan).trim(),
    actionItems: normalizedActionItems,
    initiatedById: req.user.id,
    initiatedByName: req.user.name,
    initiatedByRole: req.user.role,
    assignedReviewerId: req.user.employeeId || req.user.id,
    assignedReviewerName: req.user.name,
    timeline: [
      {
        action: 'PIP_INITIATED',
        actorId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        details: `Initiated ${schedule.workingDates.length}-working-day PIP (${schedule.startDate} to ${schedule.endDate}) — Reason: ${reasonCategory}`,
      },
    ],
  });

  const recipientEmail =
    employee.officialEmail || linkedUser?.email || employee.personalEmail || '';
  let emailResult = null;
  if (sendEmailNotification && recipientEmail) {
    const mailOpts = buildPipNotificationEmail(pip, recipientEmail, 'ISSUED');
    emailResult = await sendMail(mailOpts);
    pip.emailSent = Boolean(emailResult?.sent || emailResult?.success);
    pip.emailSentAt = new Date();
    pip.emailRecipient = recipientEmail;
    await pip.save();
  }

  const pipRoute = `/pip?pip=${encodeURIComponent(pip.pipCode)}`;

  await notifyUserByEmployeeId(employee.employeeId, {
    title: `Performance Improvement Plan (${pip.pipCode})`,
    message: `You have been placed on a ${pip.workingDaysDuration}-working-day PIP (${pip.startDate} to ${pip.endDate}). Check why & how to recover.`,
    type: 'PIP_ISSUED',
    relatedRecordId: pip.pipCode,
    relatedRoute: pipRoute,
  });

  const oversightRoles = targetRole === 'employee' ? ['super_admin', 'ceo', 'manager', 'hr'] : ['super_admin', 'ceo', 'manager'];
  await notifyRoles(
    oversightRoles,
    {
      title: `PIP Initiated: ${employee.employeeName}`,
      message: `${pip.pipCode} (${pip.workingDaysDuration} working days, ${pip.reasonCategory}) initiated by ${req.user.name}.`,
      type: 'PIP_ISSUED',
      relatedRecordId: pip.pipCode,
      relatedRoute: pipRoute,
    },
    req.user.id
  );

  await recordAudit({
    req,
    action: 'PIP_INITIATED',
    resourceType: 'PerformanceImprovementPlan',
    resourceId: pip.pipCode,
    details: { employeeId: employee.employeeId, targetRole, reasonCategory, endDate: pip.endDate },
  });

  res.status(201).json({
    success: true,
    data: enrichPipForHandler(pip, req.user, getTodayDateString(), reportingCtx),
    emailResult,
  });
}

export async function getPipDetail(req, res) {
  const pip = await findPipByParam(req.params.id);
  const todayStr = getTodayDateString();
  const scope = await getVisibleScopeForActor(req.user);
  const reportingCtx = await getReportingContext(pip.employeeId);
  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === pip.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
    targetEmployeeId: pip.employeeId,
    targetRole: pip.targetRole,
  });
  const canInspectOversight =
    scope.unrestricted && canHrViewerSeePipInManagementQueue(req.user, pip);

  if (!isOwner && !auth.canApprove && !canInspectOversight) {
    throw new AuthorizationError('Not authorized to view this PIP record');
  }

  const data =
    auth.canApprove || canInspectOversight
      ? enrichPipForHandler(pip, req.user, todayStr, reportingCtx)
      : sanitizePipForOwner(pip, todayStr);

  res.json({ success: true, data });
}

export async function acknowledgePip(req, res) {
  const pip = await findPipByParam(req.params.id);
  if (!req.user.employeeId || req.user.employeeId !== pip.employeeId) {
    throw new AuthorizationError('Only the assigned employee can acknowledge receipt of this PIP');
  }

  if (!pip.acknowledgedByEmployee) {
    pip.acknowledgedByEmployee = true;
    pip.acknowledgedAt = new Date();
    pip.timeline.push({
      action: 'PIP_ACKNOWLEDGED',
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      details: req.body?.note ? String(req.body.note).trim() : 'Acknowledged receipt of PIP & recovery goals',
    });
    await pip.save();
  }

  res.json({ success: true, data: sanitizePipForOwner(pip, getTodayDateString()) });
}

export async function addPipCheckIn(req, res) {
  const pip = await findPipByParam(req.params.id);
  const reportingCtx = await getReportingContext(pip.employeeId);
  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === pip.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
    targetEmployeeId: pip.employeeId,
    targetRole: pip.targetRole,
  });
  const isHandler = Boolean(auth.canApprove);

  if (!isOwner && !isHandler) {
    throw new AuthorizationError(auth.reason || 'Not authorized to update or comment on this PIP');
  }

  const note = String(req.body.note || '').trim();
  if (!note) throw new ValidationError('Check-in note is required');

  const visibility = isHandler && req.body.visibility === 'INTERNAL' ? 'INTERNAL' : 'PUBLIC';
  const progressPercent =
    req.body.progressPercent !== undefined && req.body.progressPercent !== null && req.body.progressPercent !== ''
      ? Math.min(100, Math.max(0, Number(req.body.progressPercent)))
      : null;

  if (req.body.actionItemId && req.body.actionItemStatus) {
    const item = pip.actionItems.id(req.body.actionItemId);
    if (item && ['PENDING', 'IN_PROGRESS', 'COMPLETED'].includes(req.body.actionItemStatus)) {
      item.status = req.body.actionItemStatus;
      if (isOwner) item.employeeNote = note.slice(0, 200);
    }
  }

  pip.checkIns.push({
    note,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    actorType: isOwner ? 'EMPLOYEE' : 'HANDLER',
    visibility,
    progressPercent,
    timestamp: new Date(),
  });

  pip.timeline.push({
    action: isOwner ? 'EMPLOYEE_PROGRESS_UPDATE' : visibility === 'INTERNAL' ? 'HANDLER_INTERNAL_NOTE' : 'HANDLER_CHECKIN',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    details: note.slice(0, 140),
  });

  await pip.save();

  const pipRoute = `/pip?pip=${encodeURIComponent(pip.pipCode)}`;
  if (isOwner) {
    const reviewerEmpId = pip.assignedReviewerId;
    if (reviewerEmpId && reviewerEmpId !== pip.employeeId) {
      await notifyUserByEmployeeId(reviewerEmpId, {
        title: `PIP Progress Update (${pip.pipCode})`,
        message: `${pip.employeeName}: ${note.slice(0, 100)}`,
        type: 'PIP_UPDATED',
        relatedRecordId: pip.pipCode,
        relatedRoute: pipRoute,
      });
    }
  } else if (visibility === 'PUBLIC') {
    await notifyUserByEmployeeId(pip.employeeId, {
      title: `PIP Review Check-in (${pip.pipCode})`,
      message: `${req.user.name}: ${note.slice(0, 100)}`,
      type: 'PIP_UPDATED',
      relatedRecordId: pip.pipCode,
      relatedRoute: pipRoute,
    });
  }

  const todayStr = getTodayDateString();
  res.status(201).json({
    success: true,
    data: isHandler ? enrichPipForHandler(pip, req.user, todayStr, reportingCtx) : sanitizePipForOwner(pip, todayStr),
  });
}

export async function updatePip(req, res) {
  const pip = await findPipByParam(req.params.id);
  const reportingCtx = await getReportingContext(pip.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
    targetEmployeeId: pip.employeeId,
    targetRole: pip.targetRole,
    isReduceDays: req.body.action === 'REDUCE',
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  const employee = await Employee.findOne({ employeeId: pip.employeeId }).lean();
  const linkedUser = await User.findOne({ employeeId: pip.employeeId }).select('email').lean();
  const recipientEmail =
    employee?.officialEmail || linkedUser?.email || employee?.personalEmail || pip.emailRecipient || '';

  const changes = [];
  let emailEventType = null;

  if (req.body.action === 'EXTEND') {
    const extraDays = Math.max(1, Math.min(20, Number(req.body.extraWorkingDays) || 5));
    const extStart = nextDateStr(pip.endDate);
    const calCtx = await getHolidayCalendarContext(extStart, 120);
    const extSchedule = computeWorkingDates(
      extStart,
      extraDays,
      employee?.weeklyOffs || [0, 6],
      calCtx
    );
    pip.workingDates = [...(pip.workingDates || []), ...extSchedule.workingDates];
    pip.endDate = extSchedule.endDate;
    pip.workingDaysDuration = pip.workingDates.length;
    pip.extensionCount = (pip.extensionCount || 0) + 1;
    pip.status = 'EXTENDED';
    pip.completedAt = null;
    emailEventType = 'EXTENDED';
    changes.push(`Extended by ${extraDays} working days (new end date: ${pip.endDate})`);
  } else if (req.body.action === 'REDUCE') {
    const reduceAuth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
      targetEmployeeId: pip.employeeId,
      targetRole: pip.targetRole,
      isReduceDays: true,
    });
    if (!reduceAuth.canApprove) {
      throw new AuthorizationError(reduceAuth.reason);
    }
    if (!['ACTIVE', 'EXTENDED'].includes(pip.status)) {
      throw new ValidationError('Only active or extended PIPs can have working days reduced');
    }
    const currentDays = pip.workingDates?.length || pip.workingDaysDuration || 1;
    if (currentDays <= 1) {
      throw new ValidationError('PIP already has the minimum 1 working day duration');
    }

    let newDuration;
    let reduceBy;
    if (req.body.targetWorkingDays !== undefined) {
      newDuration = Math.max(1, Math.min(currentDays - 1, Math.floor(Number(req.body.targetWorkingDays))));
      reduceBy = currentDays - newDuration;
    } else {
      reduceBy = Math.max(1, Math.min(currentDays - 1, Math.floor(Number(req.body.reduceWorkingDays) || 1)));
      newDuration = currentDays - reduceBy;
    }

    const calCtx = await getHolidayCalendarContext(pip.startDate, 120);
    const reducedSchedule = computeWorkingDates(
      pip.startDate,
      newDuration,
      employee?.weeklyOffs || [0, 6],
      calCtx
    );
    pip.workingDates = reducedSchedule.workingDates;
    pip.endDate = reducedSchedule.endDate;
    pip.workingDaysDuration = reducedSchedule.workingDates.length;
    pip.reductionCount = (pip.reductionCount || 0) + 1;
    emailEventType = 'REDUCED';
    changes.push(
      `Reduced by ${reduceBy} working day(s) to ${pip.workingDaysDuration} working days (new end date: ${pip.endDate})`
    );
  }

  if (req.body.recoveryPlan !== undefined) {
    pip.recoveryPlan = String(req.body.recoveryPlan || '').trim();
    changes.push('Updated recovery plan');
  }
  if (req.body.reasonSummary !== undefined) {
    pip.reasonSummary = String(req.body.reasonSummary || '').trim();
    changes.push('Updated reason summary');
  }
  if (req.body.outcomeRemarks !== undefined) {
    pip.outcomeRemarks = String(req.body.outcomeRemarks || '').trim();
  }

  const closingStatuses = new Set(['COMPLETED_PASSED', 'FAILED_ESCALATED', 'CANCELLED']);
  if (req.body.status && req.body.status !== pip.status) {
    changes.push(`Status: ${pip.status} -> ${req.body.status}`);
    pip.status = req.body.status;
    if (closingStatuses.has(req.body.status)) {
      pip.completedAt = new Date();
      emailEventType = 'CONCLUDED';
    }
  }

  pip.timeline.push({
    action:
      emailEventType === 'EXTENDED'
        ? 'PIP_EXTENDED'
        : emailEventType === 'REDUCED'
          ? 'PIP_REDUCED'
          : emailEventType === 'CONCLUDED'
            ? 'PIP_CONCLUDED'
            : 'PIP_UPDATED',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    details: changes.join('; ') || req.body.outcomeRemarks || 'Updated PIP record',
  });

  await pip.save();

  if (emailEventType && recipientEmail) {
    await sendMail(buildPipNotificationEmail(pip, recipientEmail, emailEventType));
  }

  if (emailEventType) {
    const pipRoute = `/pip?pip=${encodeURIComponent(pip.pipCode)}`;
    const notifTitle =
      emailEventType === 'REDUCED'
        ? `PIP ${pip.pipCode}: Duration Reduced`
        : `PIP ${pip.pipCode}: ${pip.status.replace(/_/g, ' ')}`;
    const notifMessage =
      emailEventType === 'EXTENDED'
        ? `Your PIP has been extended to ${pip.endDate} (${pip.workingDaysDuration} total working days).`
        : emailEventType === 'REDUCED'
          ? `Your PIP working days have been reduced to ${pip.workingDaysDuration} working days (end date: ${pip.endDate}).`
          : `Your PIP outcome has been marked as ${pip.status.replace(/_/g, ' ')}.`;
    const notifType =
      emailEventType === 'EXTENDED'
        ? 'PIP_EXTENDED'
        : emailEventType === 'REDUCED'
          ? 'PIP_REDUCED'
          : 'PIP_COMPLETED';

    await notifyUserByEmployeeId(pip.employeeId, {
      title: notifTitle,
      message: notifMessage,
      type: notifType,
      relatedRecordId: pip.pipCode,
      relatedRoute: pipRoute,
    });
  }

  await recordAudit({
    req,
    action: 'PIP_UPDATED',
    resourceType: 'PerformanceImprovementPlan',
    resourceId: pip.pipCode,
    details: { status: pip.status, endDate: pip.endDate, workingDaysDuration: pip.workingDaysDuration },
  });

  res.json({
    success: true,
    data: enrichPipForHandler(pip, req.user, getTodayDateString(), reportingCtx),
  });
}

export async function sendWeeklyUpdateReminder(req, res) {
  const pip = await findPipByParam(req.params.id);
  const reportingCtx = await getReportingContext(pip.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'PIP', {
    targetEmployeeId: pip.employeeId,
    targetRole: pip.targetRole,
    isReduceDays: true,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }
  if (!['ACTIVE', 'EXTENDED'].includes(pip.status)) {
    throw new ValidationError('Weekly reminders can only be sent for active or extended PIPs');
  }

  const sent = await runWeeklyPipReminderCheck({ targetPip: pip, actorUser: req.user });

  await recordAudit({
    req,
    action: 'PIP_WEEKLY_REMINDER_SENT',
    resourceType: 'PerformanceImprovementPlan',
    resourceId: pip.pipCode,
    details: { weeklyReminderCount: pip.weeklyReminderCount },
  });

  res.json({
    success: true,
    data: enrichPipForHandler(pip, req.user, getTodayDateString(), reportingCtx),
    reminderResult: sent[0] || null,
  });
}

export async function triggerDuePipReminders(req, res) {
  if (!['super_admin', 'ceo', 'manager'].includes(normalizeRole(req.user.role))) {
    throw new AuthorizationError('Only Manager or CEO can trigger PIP reminder checks');
  }
  const force = Boolean(req.body?.force);
  const sent = await runWeeklyPipReminderCheck({ force, actorUser: req.user });
  res.json({
    success: true,
    count: sent.length,
    data: sent,
  });
}
