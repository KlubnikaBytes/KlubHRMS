import fs from 'fs';
import path from 'path';
import CompOffClaim from '../models/CompOffClaim.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import CalendarEvent from '../models/CalendarEvent.js';
import env from '../config/env.js';
import { ROLES, isHrOrManagement, normalizeRole } from '../config/permissions.js';
import { dayjs, getTodayDateString } from '../utils/timezone.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { summarizeDayTransactions } from '../services/attendanceAnalyticsService.js';
import { recordAudit } from '../services/auditService.js';
import {
  buildCompOffClaimEmail,
  buildCompOffDecisionEmail,
  sendMail,
} from '../services/emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';
import {
  COMPOFF_VALIDITY_NOTICE,
  canActOnCompOffClaim,
  expireStaleCompOffs,
  getMonthExpiryInfoIst,
  isCompOffExpired,
  round2,
  validateAdjustmentDatesAgainstApprovalMonth,
} from '../utils/compOffHelper.js';
import { runCompOffMaintenanceJob } from '../services/compOffReminderService.js';
import {
  evaluateWorkflowAuthority,
  getHierarchyEmailRecipients,
  getReportingContext,
  getReportingContextMap,
  getVisibleScopeForActor,
} from '../utils/reportingManagerHelper.js';

async function generateClaimCode() {
  const year = dayjs().tz(env.TIMEZONE).year();
  const prefix = `CO-${year}-`;
  const latest = await CompOffClaim.findOne({ claimCode: { $regex: `^${prefix}` } })
    .sort({ claimCode: -1 })
    .select('claimCode')
    .lean();
  let seq = 1;
  if (latest?.claimCode) {
    const tail = Number(latest.claimCode.slice(prefix.length));
    if (Number.isFinite(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function findClaimByParam(idOrCode) {
  const raw = String(idOrCode || '').trim();
  const claim = await CompOffClaim.findOne({
    $or: [
      { _id: raw.match(/^[0-9a-fA-F]{24}$/) ? raw : null },
      { claimCode: raw },
    ],
  });
  if (!claim) throw new NotFoundError('Comp-Off claim not found');
  return claim;
}

async function evaluateWorkedDateForEmployee(
  employee,
  workedDateStr,
  hoursWorked = 0,
  attendanceSnapshot = null
) {
  if (!workedDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(workedDateStr) || !dayjs(workedDateStr, 'YYYY-MM-DD', true).isValid()) {
    throw new ValidationError('Valid workedDate (YYYY-MM-DD) is required');
  }

  const todayStr = getTodayDateString();
  if (workedDateStr > todayStr) {
    throw new ValidationError('Comp-Off worked date cannot be in the future');
  }

  const dow = dayjs.tz(`${workedDateStr} 12:00:00`, 'YYYY-MM-DD HH:mm:ss', env.TIMEZONE).day();
  const weeklyOffs = Array.isArray(employee?.weeklyOffs) && employee.weeklyOffs.length
    ? employee.weeklyOffs.map(Number)
    : [0, 6];
  const isWeeklyOff = weeklyOffs.includes(dow);

  const holidayEvent = await CalendarEvent.findOne({
    eventType: 'HOLIDAY',
    startDate: { $lte: workedDateStr },
    endDate: { $gte: workedDateStr },
  })
    .select('title')
    .lean();
  const isHoliday = Boolean(holidayEvent);

  const loggedHours = Number(hoursWorked || 0);
  const biometricOver8h = Number(attendanceSnapshot?.floorMinutes || 0) > 480;
  const isOvertimeWorkday = !isWeeklyOff && !isHoliday && (loggedHours > 8 || biometricOver8h);

  if (!isWeeklyOff && !isHoliday && !isOvertimeWorkday) {
    throw new ValidationError(
      `Worked date ${workedDateStr} is a regular working day. Comp-Off requires a Weekly Off, Company Holiday, or > 8 working hours.`
    );
  }

  const workedDayKind =
    isWeeklyOff && isHoliday
      ? 'WEEKLY_OFF_AND_HOLIDAY'
      : isHoliday
        ? 'HOLIDAY'
        : isWeeklyOff
          ? 'WEEKLY_OFF'
          : 'OVERTIME_WORKDAY';

  const dayName = dayjs.tz(`${workedDateStr} 12:00:00`, 'YYYY-MM-DD HH:mm:ss', env.TIMEZONE).format('dddd');
  const hrsShown = loggedHours > 8
    ? loggedHours
    : Math.round((Number(attendanceSnapshot?.floorMinutes || 0) / 60) * 10) / 10;
  const workedDayLabel =
    workedDayKind === 'WEEKLY_OFF_AND_HOLIDAY'
      ? `${dayName} (Weekly Off & ${holidayEvent.title})`
      : workedDayKind === 'HOLIDAY'
        ? `Holiday: ${holidayEvent.title}`
        : workedDayKind === 'OVERTIME_WORKDAY'
          ? `Overtime Workday (${dayName}, ${hrsShown}h > 8h)`
          : `Weekly Off (${dayName})`;

  return { workedDayKind, workedDayLabel };
}

async function buildBiometricSnapshotForDate(employee, workedDateStr) {
  const txMatch = [{ employeeId: employee.employeeId }];
  if (employee.deviceUserId) {
    txMatch.push({ deviceUserId: String(employee.deviceUserId) });
  }

  const txs = await AttendanceTransaction.find({
    $or: txMatch,
    punchDate: workedDateStr,
    isTestData: false,
  })
    .sort({ punchTimestamp: 1 })
    .lean();

  const summary = summarizeDayTransactions(txs, employee.shiftConfig || {}, {
    date: workedDateStr,
    isToday: workedDateStr === getTodayDateString(),
  });

  return {
    firstIn: summary.firstIn || null,
    lastOut: summary.lastOut || null,
    firstInDisplay: summary.firstInDisplay || '--',
    lastOutDisplay: summary.lastOutDisplay || '--',
    floorMinutes: summary.floorMinutes || 0,
    floorHoursFormatted: summary.floorHoursFormatted || '0h 0m',
    totalPunches: summary.totalPunches || 0,
    punchMissing: txs.length === 0 || Boolean(summary.missingPunch),
    punchStatus: summary.status || 'ABSENT',
    fetchedAt: new Date(),
  };
}

function enrichClaimForActor(claimDoc, actorUser, reportingCtx = null) {
  const obj = typeof claimDoc.toObject === 'function' ? claimDoc.toObject() : { ...claimDoc };
  const auth = reportingCtx
    ? evaluateWorkflowAuthority(actorUser, reportingCtx, 'COMPOFF', {
        targetEmployeeId: obj.employeeId,
        targetUserId: obj.userId,
      })
    : {
        canApprove: canActOnCompOffClaim(actorUser, obj.employeeId, obj.userId),
        reason: '',
        reportingManagerId: null,
        reportingManagerName: '',
        managedByDelegatedRm: false,
      };
  const actorCanAct = Boolean(auth.canApprove);
  obj.canAct = actorCanAct;
  obj.canApproveReject = actorCanAct && obj.status === 'Pending';
  obj.canAdjust =
    actorCanAct &&
    obj.status === 'Approved' &&
    Number(obj.remainingDays || 0) > 0 &&
    !isCompOffExpired(obj);
  obj.canCancel = Boolean(
    obj.status === 'Pending' &&
      actorUser?.employeeId &&
      String(actorUser.employeeId) === String(obj.employeeId)
  );
  obj.approvalRestrictionReason = auth.reason || '';
  obj.reportingManagerId = auth.reportingManagerId || null;
  obj.reportingManagerName = auth.reportingManagerName || '';
  obj.managedByDelegatedRm = Boolean(auth.managedByDelegatedRm);
  return obj;
}

export async function checkEligibleWorkedDate(req, res) {
  const workedDateStr = String(req.query.date || '').trim();
  const hoursWorked = Number(req.query.hoursWorked || 0);
  const actorRole = normalizeRole(req.user.role);
  if (actorRole === ROLES.CEO) {
    throw new AuthorizationError('CEO is exempt from submitting Comp-Off claims');
  }
  if (!req.user.employeeId) {
    throw new ValidationError('Linked employee profile is required');
  }
  const employee = await Employee.findOne({ employeeId: req.user.employeeId }).lean();
  if (!employee) throw new NotFoundError('Employee profile not found');

  const attendanceSnapshot = await buildBiometricSnapshotForDate(employee, workedDateStr);
  const eligibility = await evaluateWorkedDateForEmployee(
    employee,
    workedDateStr,
    hoursWorked,
    attendanceSnapshot
  );

  res.json({
    success: true,
    data: {
      workedDate: workedDateStr,
      ...eligibility,
      attendanceSnapshot,
      policyNotice: COMPOFF_VALIDITY_NOTICE,
    },
  });
}

export async function listCompOffClaims(req, res) {
  const now = new Date();
  const actorRole = normalizeRole(req.user.role);
  const myEmpId = req.user.employeeId || null;
  const scope = await getVisibleScopeForActor(req.user);

  // Enforce strict month-end expiry on every read
  await expireStaleCompOffs({
    employeeId: !scope.unrestricted && !scope.isReportingManager ? myEmpId : null,
    nowDate: now,
  });

  const filter = {};
  if (!scope.unrestricted) {
    filter.employeeId = { $in: scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'] };
  } else if (req.query.employeeId) {
    filter.employeeId = String(req.query.employeeId).trim();
  }

  if (req.query.status) {
    filter.status = String(req.query.status).trim();
  }
  if (req.query.workedDate) {
    filter.workedDate = String(req.query.workedDate).trim();
  }
  if (req.query.month && req.query.year) {
    const m = Number(req.query.month);
    const y = Number(req.query.year);
    filter.$or = [
      { approvalMonth: m, approvalYear: y },
      { workedDate: { $regex: `^${y}-${String(m).padStart(2, '0')}` } },
    ];
  }

  const rawClaims = await CompOffClaim.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .lean();

  // Refresh live biometric attendance preview for Pending claims so approvers always see synced punches
  const pendingEmpIds = Array.from(
    new Set(rawClaims.filter((c) => c.status === 'Pending').map((c) => c.employeeId))
  );
  const empMap = new Map();
  if (pendingEmpIds.length > 0) {
    const emps = await Employee.find({ employeeId: { $in: pendingEmpIds } }).lean();
    for (const e of emps) empMap.set(e.employeeId, e);
  }

  const ctxMap = await getReportingContextMap(rawClaims.map((c) => c.employeeId));
  const claims = await Promise.all(
    rawClaims.map(async (c) => {
      if (c.status === 'Pending' && empMap.has(c.employeeId)) {
        const liveSnap = await buildBiometricSnapshotForDate(empMap.get(c.employeeId), c.workedDate);
        c.attendanceSnapshot = liveSnap;
      }
      return enrichClaimForActor(c, req.user, ctxMap.get(c.employeeId));
    })
  );

  // Employee personal Comp-Off summary (or scoped employee summary)
  const ownClaims = myEmpId
    ? await CompOffClaim.find({ employeeId: myEmpId }).sort({ createdAt: -1 }).lean()
    : [];
  const currentMonthInfo = getMonthExpiryInfoIst(now);
  const approvedThisMonth = ownClaims.filter(
    (c) =>
      ['Approved', 'Used'].includes(c.status) &&
      c.approvalMonth === currentMonthInfo.approvalMonth &&
      c.approvalYear === currentMonthInfo.approvalYear
  );

  const summary = {
    totalClaims: ownClaims.length,
    pendingCount: ownClaims.filter((c) => c.status === 'Pending').length,
    approvedDays: ownClaims
      .filter((c) => ['Approved', 'Used', 'Expired'].includes(c.status))
      .reduce((acc, c) => round2(acc + Number(c.approvedDays || 0)), 0),
    usedDays: ownClaims
      .filter((c) => ['Approved', 'Used', 'Expired'].includes(c.status))
      .reduce((acc, c) => round2(acc + Number(c.usedDays || 0)), 0),
    remainingDays: ownClaims
      .filter((c) => c.status === 'Approved')
      .reduce((acc, c) => round2(acc + Number(c.remainingDays || 0)), 0),
    expiredDays: ownClaims
      .filter((c) => c.status === 'Expired')
      .reduce((acc, c) => round2(acc + Number(c.remainingDays || 0)), 0),
    currentMonthApprovedDays: approvedThisMonth.reduce(
      (acc, c) => round2(acc + Number(c.approvedDays || 0)),
      0
    ),
    currentMonthRemainingDays: ownClaims
      .filter(
        (c) =>
          c.status === 'Approved' &&
          c.approvalMonth === currentMonthInfo.approvalMonth &&
          c.approvalYear === currentMonthInfo.approvalYear
      )
      .reduce((acc, c) => round2(acc + Number(c.remainingDays || 0)), 0),
    currentMonthExpiryDate: `${currentMonthInfo.expiryDateStr} 23:59:59 IST`,
  };

  res.json({
    success: true,
    data: {
      claims,
      summary,
      policyNotice: COMPOFF_VALIDITY_NOTICE,
      permissions: {
        isCeoExempt: actorRole === ROLES.CEO,
        canClaim: actorRole !== ROLES.CEO && Boolean(myEmpId),
        canApproveOrAdjustAny:
          actorRole === ROLES.MANAGER || actorRole === ROLES.CEO || scope.isReportingManager,
        isReportingManager: scope.isReportingManager,
        isViewOnly:
          (actorRole === ROLES.HR || actorRole === ROLES.SUPER_ADMIN) &&
          !scope.isReportingManager,
        isManagerOrAbove: isHrOrManagement(actorRole),
      },
    },
  });
}

export async function getCompOffClaimDetail(req, res) {
  const claim = await findClaimByParam(req.params.id);
  const scope = await getVisibleScopeForActor(req.user);

  await expireStaleCompOffs({ employeeId: claim.employeeId });
  const refreshed = await findClaimByParam(req.params.id);

  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === refreshed.employeeId);
  const isDirectRm = scope.directReportIds.includes(refreshed.employeeId);
  if (!scope.unrestricted && !isOwner && !isDirectRm) {
    throw new AuthorizationError('Employees can only inspect their own or direct-report Comp-Off claims');
  }

  const [employee, reportingCtx] = await Promise.all([
    Employee.findOne({ employeeId: refreshed.employeeId }).lean(),
    getReportingContext(refreshed.employeeId),
  ]);
  if (employee && refreshed.status === 'Pending') {
    refreshed.attendanceSnapshot = await buildBiometricSnapshotForDate(employee, refreshed.workedDate);
  }

  res.json({
    success: true,
    data: enrichClaimForActor(refreshed, req.user, reportingCtx),
    policyNotice: COMPOFF_VALIDITY_NOTICE,
  });
}

export async function submitCompOffClaim(req, res) {
  const actorRole = normalizeRole(req.user.role);
  if (actorRole === ROLES.CEO) {
    throw new AuthorizationError('CEO is exempt from submitting Comp-Off claims');
  }

  const empId = req.user.employeeId;
  if (!empId) {
    throw new ValidationError('Linked employee profile is required to submit a Comp-Off claim');
  }

  const employee = await Employee.findOne({ employeeId: empId }).lean();
  if (!employee) throw new NotFoundError('Employee record not found');
  if (normalizeRole(employee.assignedRole) === ROLES.CEO) {
    throw new AuthorizationError('CEO is exempt from submitting Comp-Off claims');
  }

  const workedDate = String(req.body.workedDate || '').trim();
  const dayType = req.body.dayType === 'HALF_DAY' ? 'HALF_DAY' : 'FULL_DAY';
  const claimedDays = dayType === 'HALF_DAY' ? 0.5 : 1;
  const hoursWorked = Number(req.body.hoursWorked);
  const reason = String(req.body.reason || '').trim();

  if (!Number.isFinite(hoursWorked) || hoursWorked <= 0 || hoursWorked > 24) {
    throw new ValidationError('hoursWorked must be a positive number between 0.5 and 24');
  }
  if (!reason) {
    throw new ValidationError('Reason / work done description is required');
  }

  const attendanceSnapshot = await buildBiometricSnapshotForDate(employee, workedDate);
  const { workedDayKind, workedDayLabel } = await evaluateWorkedDateForEmployee(
    employee,
    workedDate,
    hoursWorked,
    attendanceSnapshot
  );

  const existingDuplicate = await CompOffClaim.findOne({
    employeeId: employee.employeeId,
    workedDate,
    status: { $in: ['Pending', 'Approved', 'Used', 'Expired'] },
  }).lean();
  if (existingDuplicate) {
    throw new ConflictError(
      `Duplicate Comp-Off claim: a ${existingDuplicate.status} claim (${existingDuplicate.claimCode}) already exists for ${workedDate}.`
    );
  }
  const attachment = req.file
    ? {
        originalName: req.file.originalname,
        storageKey: path.join('comp-off', req.file.filename),
        mimeType: req.file.mimetype,
        size: req.file.size,
      }
    : undefined;

  const claimCode = await generateClaimCode();
  let claim;
  try {
    claim = await CompOffClaim.create({
      claimCode,
      employeeId: employee.employeeId,
      userId: req.user.id,
      employeeName: employee.employeeName,
      department: employee.department || '',
      designation: employee.designation || '',
      applicantRole: actorRole,
      workedDate,
      workedDayKind,
      workedDayLabel,
      dayType,
      claimedDays,
      hoursWorked,
      reason,
      attachment,
      attendanceSnapshot,
      status: 'Pending',
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new ConflictError(`Duplicate Comp-Off claim for worked date ${workedDate}`);
    }
    throw err;
  }

  // Route directly to assigned Reporting Manager (if any), keeping Main Manager, CEO & HR in CC
  const hierarchy = await getHierarchyEmailRecipients(employee.employeeId, [
    employee.officialEmail,
    employee.personalEmail,
  ]);

  const managerEmails = hierarchy.mgmtUsers
    .filter((u) => normalizeRole(u.role) === ROLES.MANAGER && u.employeeId !== employee.employeeId)
    .map((u) => u.email)
    .filter(Boolean);
  const ceoEmails = hierarchy.mgmtUsers
    .filter((u) => normalizeRole(u.role) === ROLES.CEO)
    .map((u) => u.email)
    .filter(Boolean);
  const hrEmails = hierarchy.hrEmails;

  const emailPayload =
    hierarchy.hasDelegatedRm && hierarchy.reportingManagerEmail
      ? buildCompOffClaimEmail({
          claim,
          managerEmails: [hierarchy.reportingManagerEmail],
          ceoEmails: [],
          hrEmails: Array.from(new Set([...managerEmails, ...ceoEmails, ...hrEmails])),
        })
      : buildCompOffClaimEmail({ claim, managerEmails, ceoEmails, hrEmails });

  const emailResult = await sendMail(emailPayload);
  if (emailResult?.sent) {
    claim.emailNotified = true;
    await claim.save();
  }

  if (hierarchy.hasDelegatedRm && hierarchy.ctx?.reportingManagerId) {
    await notifyUserByEmployeeId(hierarchy.ctx.reportingManagerId, {
      title: `Comp-Off Approval Required (${claim.claimCode})`,
      message: `${claim.employeeName} (Direct Report) claimed ${claim.claimedDays} day(s) for ${claim.workedDate} (${claim.hoursWorked} hrs).`,
      type: 'COMPOFF_SUBMITTED',
      relatedRecordId: claim.claimCode,
      relatedRoute: '/comp-off',
    });
    await notifyRoles(
      ['manager', 'ceo', 'hr'],
      {
        title: `Comp-Off Claim Logged (RM: ${hierarchy.ctx.reportingManagerName})`,
        message: `${claim.employeeName} claimed ${claim.claimedDays} day(s) for ${claim.workedDate} (View Only).`,
        type: 'COMPOFF_SUBMITTED',
        relatedRecordId: claim.claimCode,
        relatedRoute: '/comp-off',
      },
      req.user.id
    );
  } else {
    // Notify Manager & CEO (excluding claimant if claimant is Manager so Manager's claim alerts CEO)
    const targetNotifyRoles = actorRole === ROLES.MANAGER ? ['ceo'] : ['manager', 'ceo'];
    await notifyRoles(
      targetNotifyRoles,
      {
        title: `New Comp-Off Claim (${claim.claimCode})`,
        message: `${claim.employeeName} claimed ${claim.claimedDays} day(s) for ${claim.workedDate} (${claim.hoursWorked} hrs).${attendanceSnapshot.punchMissing ? ' Punch missing — verify attendance.' : ''}`,
        type: 'COMPOFF_SUBMITTED',
        relatedRecordId: claim.claimCode,
        relatedRoute: '/comp-off',
      },
      req.user.id
    );

    // Also notify HR view-only awareness
    await notifyRoles(
      ['hr'],
      {
        title: `Comp-Off Claim Logged (${claim.claimCode})`,
        message: `${claim.employeeName} submitted a ${claim.claimedDays}-day Comp-Off claim for ${claim.workedDate} (View Only).`,
        type: 'COMPOFF_SUBMITTED',
        relatedRecordId: claim.claimCode,
        relatedRoute: '/comp-off',
      },
      req.user.id
    );
  }

  await recordAudit({
    req,
    action: 'COMPOFF_CLAIMED',
    resourceType: 'CompOffClaim',
    resourceId: claim.claimCode,
    details: {
      employeeId: claim.employeeId,
      workedDate: claim.workedDate,
      claimedDays: claim.claimedDays,
      hoursWorked: claim.hoursWorked,
      punchMissing: attendanceSnapshot.punchMissing,
    },
  });

  res.status(201).json({
    success: true,
    data: enrichClaimForActor(claim, req.user),
    emailResult,
  });
}

export async function cancelCompOffClaim(req, res) {
  const claim = await findClaimByParam(req.params.id);
  if (!req.user.employeeId || req.user.employeeId !== claim.employeeId) {
    throw new AuthorizationError('Only the claimant can cancel their own Comp-Off claim');
  }
  if (claim.status !== 'Pending') {
    throw new ConflictError(`Only Pending Comp-Off claims can be cancelled (current status: ${claim.status})`);
  }

  const updated = await CompOffClaim.findOneAndUpdate(
    { _id: claim._id, employeeId: req.user.employeeId, status: 'Pending' },
    { $set: { status: 'Cancelled' } },
    { new: true }
  );
  if (!updated) {
    throw new ConflictError('Comp-Off claim is no longer Pending');
  }

  await recordAudit({
    req,
    action: 'COMPOFF_CANCELLED',
    resourceType: 'CompOffClaim',
    resourceId: updated.claimCode,
    details: { employeeId: updated.employeeId, workedDate: updated.workedDate },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function decideCompOffClaim(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const claim = await findClaimByParam(req.params.id);
  const reportingCtx = await getReportingContext(claim.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'COMPOFF', {
    targetEmployeeId: claim.employeeId,
    targetUserId: claim.userId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }
  if (claim.status !== 'Pending') {
    throw new ConflictError(
      `Comp-Off claim ${claim.claimCode} has already been processed (current status: ${claim.status})`
    );
  }

  const decision = String(req.body.decision || '').trim();
  if (!['Approved', 'Rejected'].includes(decision)) {
    throw new ValidationError('Decision must be Approved or Rejected');
  }
  const remarks = String(req.body.remarks || '').trim();
  const now = new Date();

  if (decision === 'Rejected') {
    if (!remarks) {
      throw new ValidationError('A remark is required when rejecting a Comp-Off claim');
    }

    const updated = await CompOffClaim.findOneAndUpdate(
      { _id: claim._id, status: 'Pending' },
      {
        $set: {
          status: 'Rejected',
          approvedDays: 0,
          usedDays: 0,
          remainingDays: 0,
          reviewedByUserId: req.user.id,
          reviewedByEmployeeId: req.user.employeeId || null,
          reviewedByName: req.user.name,
          reviewedByRole: actorRole,
          reviewedAt: now,
          reviewRemarks: remarks,
        },
      },
      { new: true }
    );
    if (!updated) {
      throw new ConflictError('Comp-Off claim has already been processed');
    }

    const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
    const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
    const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
    if (employeeEmail) {
      await sendMail(buildCompOffDecisionEmail({ claim: updated, employeeEmail, actionType: 'Rejected' }));
    }

    await notifyUserByEmployeeId(updated.employeeId, {
      title: `Comp-Off Rejected (${updated.claimCode})`,
      message: `Your Comp-Off claim for ${updated.workedDate} was rejected by ${req.user.name}. Reason: ${remarks}`,
      type: 'COMPOFF_REJECTED',
      relatedRecordId: updated.claimCode,
      relatedRoute: '/comp-off',
    });

    await recordAudit({
      req,
      action: 'COMPOFF_REJECTED',
      resourceType: 'CompOffClaim',
      resourceId: updated.claimCode,
      details: { employeeId: updated.employeeId, workedDate: updated.workedDate, remarks },
    });

    return res.json({
      success: true,
      data: enrichClaimForActor(updated, req.user),
    });
  }

  // Approval path
  const requestedApproved =
    req.body.approvedDays !== undefined && req.body.approvedDays !== null && req.body.approvedDays !== ''
      ? Number(req.body.approvedDays)
      : claim.claimedDays;

  if (![0.5, 1].includes(requestedApproved) || requestedApproved > claim.claimedDays) {
    throw new ValidationError(
      `Approved days (${requestedApproved}) must be 0.5 or 1 and cannot exceed claimed days (${claim.claimedDays})`
    );
  }
  if (requestedApproved < claim.claimedDays && !remarks) {
    throw new ValidationError('A remark is required when reducing approved Comp-Off days');
  }

  const expiryInfo = getMonthExpiryInfoIst(now);
  const rawAdjustments = Array.isArray(req.body.adjustments) ? req.body.adjustments : [];
  if (rawAdjustments.length > 0) {
    validateAdjustmentDatesAgainstApprovalMonth(rawAdjustments, expiryInfo.expiryDateStr);
  }

  let initialUsed = 0;
  const formattedAdjustments = rawAdjustments.map((adj) => {
    const daysUsed = Number(adj.daysUsed);
    if (![0.5, 1].includes(daysUsed)) {
      throw new ValidationError('Each adjustment daysUsed must be 0.5 or 1');
    }
    initialUsed = round2(initialUsed + daysUsed);
    return {
      adjustmentDate: String(adj.adjustmentDate).trim(),
      targetType: ['LEAVE', 'ABSENT', 'LWP'].includes(adj.targetType) ? adj.targetType : 'LWP',
      daysUsed,
      leaveApplicationId: String(adj.leaveApplicationId || '').trim(),
      remarks: String(adj.remarks || remarks || '').trim(),
      adjustedByUserId: req.user.id,
      adjustedByName: req.user.name,
      adjustedByRole: actorRole,
      adjustedAt: now,
    };
  });

  if (initialUsed > requestedApproved) {
    throw new ValidationError(
      `Adjusted days (${initialUsed}) cannot exceed approved Comp-Off days (${requestedApproved})`
    );
  }

  const remainingDays = round2(requestedApproved - initialUsed);
  const nextStatus = remainingDays === 0 ? 'Used' : 'Approved';

  const updated = await CompOffClaim.findOneAndUpdate(
    { _id: claim._id, status: 'Pending' },
    {
      $set: {
        status: nextStatus,
        approvedDays: requestedApproved,
        usedDays: initialUsed,
        remainingDays,
        approvedAt: now,
        approvalMonth: expiryInfo.approvalMonth,
        approvalYear: expiryInfo.approvalYear,
        expiryDateStr: expiryInfo.expiryDateStr,
        expiresAt: expiryInfo.expiresAt,
        reviewedByUserId: req.user.id,
        reviewedByEmployeeId: req.user.employeeId || null,
        reviewedByName: req.user.name,
        reviewedByRole: actorRole,
        reviewedAt: now,
        reviewRemarks: remarks,
        adjustments: formattedAdjustments,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ConflictError('Comp-Off claim has already been processed by another approver');
  }

  const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
  const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
  const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
  if (employeeEmail) {
    await sendMail(buildCompOffDecisionEmail({ claim: updated, employeeEmail, actionType: 'Approved' }));
  }

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Comp-Off Approved (${updated.claimCode})`,
    message: `${updated.approvedDays} day(s) approved for ${updated.workedDate}. Valid until ${updated.expiryDateStr} 23:59:59 IST. Remaining: ${updated.remainingDays} day(s).`,
    type: 'COMPOFF_APPROVED',
    relatedRecordId: updated.claimCode,
    relatedRoute: '/comp-off',
  });

  await recordAudit({
    req,
    action: 'COMPOFF_APPROVED',
    resourceType: 'CompOffClaim',
    resourceId: updated.claimCode,
    details: {
      employeeId: updated.employeeId,
      workedDate: updated.workedDate,
      claimedDays: updated.claimedDays,
      approvedDays: updated.approvedDays,
      usedDays: updated.usedDays,
      remainingDays: updated.remainingDays,
      expiryDateStr: updated.expiryDateStr,
      remarks,
    },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function adjustCompOffClaim(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const existing = await findClaimByParam(req.params.id);
  const reportingCtx = await getReportingContext(existing.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'COMPOFF', {
    targetEmployeeId: existing.employeeId,
    targetUserId: existing.userId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  await expireStaleCompOffs({ employeeId: existing.employeeId });
  const claim = await findClaimByParam(req.params.id);

  if (claim.status !== 'Approved' || Number(claim.remainingDays || 0) <= 0) {
    throw new ConflictError(
      `Cannot adjust Comp-Off ${claim.claimCode}: status is ${claim.status} with ${claim.remainingDays} remaining days`
    );
  }
  if (isCompOffExpired(claim)) {
    throw new ConflictError(
      `Comp-Off ${claim.claimCode} expired on ${claim.expiryDateStr} 23:59:59 IST and cannot be adjusted`
    );
  }

  const adjustmentDate = String(req.body.adjustmentDate || '').trim();
  const targetType = ['LEAVE', 'ABSENT', 'LWP'].includes(req.body.targetType)
    ? req.body.targetType
    : 'LWP';
  const daysUsed = Number(req.body.daysUsed);
  const leaveApplicationId = String(req.body.leaveApplicationId || '').trim();
  const remarks = String(req.body.remarks || '').trim();

  if (![0.5, 1].includes(daysUsed)) {
    throw new ValidationError('daysUsed must be 0.5 or 1');
  }
  if (daysUsed > Number(claim.remainingDays || 0)) {
    throw new ValidationError(
      `Cannot adjust ${daysUsed} day(s): only ${claim.remainingDays} day(s) remaining on ${claim.claimCode}`
    );
  }

  validateAdjustmentDatesAgainstApprovalMonth(
    [{ adjustmentDate }],
    claim.expiryDateStr
  );

  const now = new Date();
  const nextUsed = round2(Number(claim.usedDays || 0) + daysUsed);
  const nextRemaining = round2(Number(claim.approvedDays || 0) - nextUsed);
  const nextStatus = nextRemaining <= 0 ? 'Used' : 'Approved';

  const newAdj = {
    adjustmentDate,
    targetType,
    daysUsed,
    leaveApplicationId,
    remarks,
    adjustedByUserId: req.user.id,
    adjustedByName: req.user.name,
    adjustedByRole: actorRole,
    adjustedAt: now,
  };

  const updated = await CompOffClaim.findOneAndUpdate(
    {
      _id: claim._id,
      status: 'Approved',
      remainingDays: { $gte: daysUsed },
    },
    {
      $push: { adjustments: newAdj },
      $set: {
        usedDays: nextUsed,
        remainingDays: Math.max(0, nextRemaining),
        status: nextStatus,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ConflictError('Comp-Off balance changed concurrently; please refresh and retry');
  }

  const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
  const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
  const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
  if (employeeEmail) {
    await sendMail(buildCompOffDecisionEmail({ claim: updated, employeeEmail, actionType: 'Adjusted' }));
  }

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Comp-Off Adjusted (${updated.claimCode})`,
    message: `${daysUsed} day(s) applied against ${targetType} on ${adjustmentDate} by ${req.user.name}. Remaining: ${updated.remainingDays} day(s).`,
    type: 'COMPOFF_ADJUSTED',
    relatedRecordId: updated.claimCode,
    relatedRoute: '/comp-off',
  });

  await recordAudit({
    req,
    action: 'COMPOFF_ADJUSTED',
    resourceType: 'CompOffClaim',
    resourceId: updated.claimCode,
    details: {
      employeeId: updated.employeeId,
      adjustmentDate,
      targetType,
      daysUsed,
      leaveApplicationId,
      remainingDays: updated.remainingDays,
      status: updated.status,
      remarks,
    },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function runCompOffExpiryAndReminderTrigger(req, res) {
  const actorRole = normalizeRole(req.user.role);
  if (actorRole !== ROLES.MANAGER && actorRole !== ROLES.CEO) {
    throw new AuthorizationError('Only Manager or CEO can trigger Comp-Off expiry & reminder maintenance');
  }
  const result = await runCompOffMaintenanceJob({
    forceReminder: Boolean(req.body?.forceReminder),
  });
  res.json({
    success: true,
    data: result,
  });
}

export async function downloadCompOffAttachment(req, res) {
  const claim = await findClaimByParam(req.params.id);
  if (!claim.attachment?.storageKey) {
    throw new NotFoundError('Attachment not found');
  }
  const scope = await getVisibleScopeForActor(req.user);
  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === claim.employeeId);
  const isDirectRm = scope.directReportIds.includes(claim.employeeId);
  if (!isOwner && !scope.unrestricted && !isDirectRm) {
    throw new AuthorizationError('Not authorized to access this Comp-Off attachment');
  }

  const fullPath = resolveSafePrivatePath(claim.attachment.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Attachment file missing on disk');
  }
  res.download(fullPath, claim.attachment.originalName || 'comp-off-attachment');
}
