import fs from 'fs';
import path from 'path';
import ReimbursementClaim, { REIMBURSEMENT_CATEGORIES } from '../models/ReimbursementClaim.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import Payroll from '../models/Payroll.js';
import env from '../config/env.js';
import { ROLES, isHrOrManagement, normalizeRole } from '../config/permissions.js';
import { dayjs, getTodayDateString } from '../utils/timezone.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { escapeCsvCell } from '../utils/sanitize.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import {
  buildReimbursementClaimEmail,
  buildReimbursementStatusEmail,
  sendMail,
} from '../services/emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';
import {
  REIMBURSEMENT_MONTH_RULE_NOTICE,
  canActOnReimbursement,
  computeFileSha256,
  detectPotentialDuplicates,
  getApprovalMonthWindowIst,
  markOverdueReimbursements,
  roundMoney,
} from '../utils/reimbursementHelper.js';
import { runReimbursementOverdueCheck } from '../services/reimbursementReminderService.js';
import {
  evaluateWorkflowAuthority,
  getHierarchyEmailRecipients,
  getReportingContext,
  getReportingContextMap,
  getVisibleScopeForActor,
} from '../utils/reportingManagerHelper.js';

const ALLOWED_RECEIPT_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ALLOWED_RECEIPT_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

function removeUploadedFileSafely(file) {
  if (file?.path && fs.existsSync(file.path)) {
    try {
      fs.unlinkSync(file.path);
    } catch {
      // ignore cleanup errors
    }
  }
}

function validateReceiptFile(file) {
  if (!file) {
    throw new ValidationError('Receipt bill upload (PDF, JPG, or PNG) is required');
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_RECEIPT_MIME.has(file.mimetype) || !ALLOWED_RECEIPT_EXT.has(ext)) {
    removeUploadedFileSafely(file);
    throw new ValidationError('Only PDF, JPG, and PNG receipt files are allowed');
  }
}

async function generateClaimCode() {
  const year = dayjs().tz(env.TIMEZONE).year();
  const prefix = `RB-${year}-`;
  const latest = await ReimbursementClaim.findOne({ claimCode: { $regex: `^${prefix}` } })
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
  const claim = await ReimbursementClaim.findOne({
    $or: [
      { _id: raw.match(/^[0-9a-fA-F]{24}$/) ? raw : null },
      { claimCode: raw },
    ],
  });
  if (!claim) throw new NotFoundError('Reimbursement claim not found');
  return claim;
}

function enrichClaimForActor(doc, actorUser, reportingCtx = null) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const auth = reportingCtx
    ? evaluateWorkflowAuthority(actorUser, reportingCtx, 'REIMBURSEMENT', {
        targetEmployeeId: obj.employeeId,
        targetUserId: obj.userId,
        targetRole: obj.applicantRole,
      })
    : {
        canApprove: canActOnReimbursement(
          actorUser,
          obj.employeeId,
          obj.userId,
          obj.applicantRole
        ),
        reason: '',
        reportingManagerId: null,
        reportingManagerName: '',
        managedByDelegatedRm: false,
      };
  const actorCanAct = Boolean(auth.canApprove);
  const isOwner = Boolean(actorUser?.employeeId && actorUser.employeeId === obj.employeeId);
  obj.canAct = actorCanAct;
  obj.canApproveReject = actorCanAct && obj.status === 'Pending';
  obj.canMarkPaid = actorCanAct && (obj.status === 'Approved' || obj.status === 'Overdue');
  obj.canEditOrCancel = isOwner && obj.status === 'Pending';
  obj.approvalRestrictionReason = auth.reason || '';
  obj.reportingManagerId = auth.reportingManagerId || null;
  obj.reportingManagerName = auth.reportingManagerName || '';
  obj.managedByDelegatedRm = Boolean(auth.managedByDelegatedRm);
  return obj;
}

function buildFilterFromQuery(req, scope = null) {
  const actorRole = normalizeRole(req.user.role);
  const filter = {};

  if (scope && !scope.unrestricted) {
    filter.employeeId = { $in: scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'] };
  } else if (!scope && actorRole === ROLES.EMPLOYEE) {
    filter.employeeId = req.user.employeeId || '__NONE__';
  } else if (req.query.employeeId) {
    filter.employeeId = String(req.query.employeeId).trim();
  }

  if (req.query.category) filter.category = String(req.query.category).trim();
  if (req.query.status) filter.status = String(req.query.status).trim();

  if (req.query.month && req.query.year) {
    const m = Number(req.query.month);
    const y = Number(req.query.year);
    const monthPrefix = `${y}-${String(m).padStart(2, '0')}`;
    filter.$or = [
      { approvalMonth: m, approvalYear: y },
      { approvalMonth: null, expenseDate: { $regex: `^${monthPrefix}` } },
    ];
  } else if (req.query.year) {
    const y = Number(req.query.year);
    filter.$or = [
      { approvalYear: y },
      { approvalYear: null, expenseDate: { $regex: `^${y}-` } },
    ];
  }

  return filter;
}

export async function listReimbursementClaims(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const myEmpId = req.user.employeeId || null;
  const scope = await getVisibleScopeForActor(req.user);

  await markOverdueReimbursements({
    employeeId: !scope.unrestricted && !scope.isReportingManager ? myEmpId : null,
  });

  const filter = buildFilterFromQuery(req, scope);
  const rawClaims = await ReimbursementClaim.find(filter)
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();

  const ctxMap = await getReportingContextMap(rawClaims.map((c) => c.employeeId));
  const claims = rawClaims.map((c) => enrichClaimForActor(c, req.user, ctxMap.get(c.employeeId)));

  // Monthly totals for the selected month/year (defaults to current IST month)
  const istNow = dayjs().tz(env.TIMEZONE);
  const targetMonth = Number(req.query.month) || istNow.month() + 1;
  const targetYear = Number(req.query.year) || istNow.year();

  const monthlyApprovedOrPaid = claims.filter(
    (c) =>
      c.approvalMonth === targetMonth &&
      c.approvalYear === targetYear &&
      ['Approved', 'Paid', 'Overdue'].includes(c.status)
  );

  const summary = {
    targetMonth,
    targetYear,
    totalClaims: claims.length,
    pendingCount: claims.filter((c) => c.status === 'Pending').length,
    totalClaimedAmount: roundMoney(claims.reduce((s, c) => s + Number(c.claimedAmount || 0), 0)),
    monthlyApprovedTotal: roundMoney(
      monthlyApprovedOrPaid.reduce((s, c) => s + Number(c.approvedAmount || 0), 0)
    ),
    monthlyPaidTotal: roundMoney(
      monthlyApprovedOrPaid
        .filter((c) => c.status === 'Paid')
        .reduce((s, c) => s + Number(c.approvedAmount || 0), 0)
    ),
    separatePaymentPendingTotal: roundMoney(
      claims
        .filter((c) => c.separatePaymentRequired && c.status !== 'Paid')
        .reduce((s, c) => s + Number(c.approvedAmount || 0), 0)
    ),
    overdueTotal: roundMoney(
      claims
        .filter((c) => c.status === 'Overdue')
        .reduce((s, c) => s + Number(c.approvedAmount || 0), 0)
    ),
  };

  res.json({
    success: true,
    data: {
      claims,
      summary,
      categories: REIMBURSEMENT_CATEGORIES,
      monthRuleNotice: REIMBURSEMENT_MONTH_RULE_NOTICE,
      permissions: {
        canClaim: Boolean(myEmpId),
        canActAny:
          actorRole === ROLES.MANAGER || actorRole === ROLES.CEO || scope.isReportingManager,
        isReportingManager: scope.isReportingManager,
        isViewOnly:
          (actorRole === ROLES.HR || actorRole === ROLES.SUPER_ADMIN) &&
          !scope.isReportingManager,
        isHrOrManagement: isHrOrManagement(actorRole),
      },
    },
  });
}

export async function getReimbursementDetail(req, res) {
  const claim = await findClaimByParam(req.params.id);
  const scope = await getVisibleScopeForActor(req.user);
  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === claim.employeeId);
  const isDirectRm = scope.directReportIds.includes(claim.employeeId);

  if (!scope.unrestricted && !isOwner && !isDirectRm) {
    throw new AuthorizationError('Employees can only inspect their own or direct-report reimbursement claims');
  }

  await markOverdueReimbursements({ employeeId: claim.employeeId });
  const [refreshed, reportingCtx] = await Promise.all([
    findClaimByParam(req.params.id),
    getReportingContext(claim.employeeId),
  ]);

  res.json({
    success: true,
    data: enrichClaimForActor(refreshed, req.user, reportingCtx),
    monthRuleNotice: REIMBURSEMENT_MONTH_RULE_NOTICE,
  });
}

export async function submitReimbursementClaim(req, res) {
  try {
    const actorRole = normalizeRole(req.user.role);
    const empId = req.user.employeeId;
    if (!empId) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Linked employee profile is required to submit a reimbursement');
    }

    validateReceiptFile(req.file);

    const employee = await Employee.findOne({ employeeId: empId }).lean();
    if (!employee) {
      removeUploadedFileSafely(req.file);
      throw new NotFoundError('Employee record not found');
    }

    const category = String(req.body.category || '').trim();
    const expenseDate = String(req.body.expenseDate || '').trim();
    const claimedAmount = roundMoney(req.body.claimedAmount);
    const vendor = String(req.body.vendor || '').trim();
    const description = String(req.body.description || '').trim();

    if (!REIMBURSEMENT_CATEGORIES.includes(category)) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError(`Invalid category. Allowed: ${REIMBURSEMENT_CATEGORIES.join(', ')}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) || !dayjs(expenseDate, 'YYYY-MM-DD', true).isValid()) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Valid expenseDate (YYYY-MM-DD) is required');
    }
    if (expenseDate > getTodayDateString()) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Expense date cannot be in the future');
    }
    if (!Number.isFinite(claimedAmount) || claimedAmount <= 0) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Claimed amount (INR) must be greater than zero');
    }
    if (!vendor) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Vendor name is required');
    }
    if (!description) {
      removeUploadedFileSafely(req.file);
      throw new ValidationError('Expense description is required');
    }

    const sha256 = computeFileSha256(req.file.path);
    const duplicateWarnings = await detectPotentialDuplicates({
      employeeId: employee.employeeId,
      expenseDate,
      claimedAmount,
      vendor,
      sha256,
    });

    const claimCode = await generateClaimCode();
    const claim = await ReimbursementClaim.create({
      claimCode,
      employeeId: employee.employeeId,
      userId: req.user.id,
      employeeName: employee.employeeName,
      department: employee.department || '',
      designation: employee.designation || '',
      applicantRole: actorRole,
      category,
      expenseDate,
      claimedAmount,
      approvedAmount: 0,
      vendor,
      description,
      receipt: {
        originalName: req.file.originalname,
        storageKey: path.join('reimbursements', req.file.filename),
        mimeType: req.file.mimetype,
        size: req.file.size,
        sha256,
      },
      duplicateWarnings,
      status: 'Pending',
    });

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
      .filter((u) => normalizeRole(u.role) === ROLES.CEO && u.employeeId !== employee.employeeId)
      .map((u) => u.email)
      .filter(Boolean);
    const hrEmails = hierarchy.hrEmails;

    let recipientEmails;
    let ccEmails;
    if (hierarchy.hasDelegatedRm && hierarchy.reportingManagerEmail) {
      recipientEmails = [hierarchy.reportingManagerEmail];
      ccEmails = Array.from(
        new Set(
          [...managerEmails, ...ceoEmails, ...hrEmails].filter(
            (e) => !recipientEmails.includes(e)
          )
        )
      );
    } else {
      recipientEmails =
        actorRole === ROLES.MANAGER
          ? ceoEmails
          : actorRole === ROLES.CEO
            ? managerEmails
            : [...managerEmails, ...ceoEmails];
      ccEmails = Array.from(new Set(hrEmails.filter((e) => !recipientEmails.includes(e))));
    }

    const emailResult = await sendMail(
      buildReimbursementClaimEmail({
        claim,
        recipientEmails: Array.from(new Set(recipientEmails)),
        ccEmails,
      })
    );
    if (emailResult?.sent) {
      claim.emailNotified = true;
      await claim.save();
    }

    if (hierarchy.hasDelegatedRm && hierarchy.ctx?.reportingManagerId) {
      await notifyUserByEmployeeId(hierarchy.ctx.reportingManagerId, {
        title: `Reimbursement Approval Required (${claim.claimCode})`,
        message: `${claim.employeeName} (Direct Report) claimed INR ${claim.claimedAmount.toFixed(2)} (${claim.category} - ${claim.vendor}).`,
        type: 'REIMBURSEMENT_SUBMITTED',
        relatedRecordId: claim.claimCode,
        relatedRoute: '/reimbursement',
      });
      await notifyRoles(
        ['manager', 'ceo', 'hr'],
        {
          title: `Reimbursement Logged (RM: ${hierarchy.ctx.reportingManagerName})`,
          message: `${claim.employeeName} claimed INR ${claim.claimedAmount.toFixed(2)} (View Only).`,
          type: 'REIMBURSEMENT_SUBMITTED',
          relatedRecordId: claim.claimCode,
          relatedRoute: '/reimbursement',
        },
        req.user.id
      );
    } else {
      const notifyTargetRoles =
        actorRole === ROLES.MANAGER ? ['ceo'] : actorRole === ROLES.CEO ? ['manager'] : ['manager', 'ceo'];

      await notifyRoles(
        notifyTargetRoles,
        {
          title: `New Reimbursement Claim (${claim.claimCode})`,
          message: `${claim.employeeName} claimed INR ${claim.claimedAmount.toFixed(2)} (${claim.category} - ${claim.vendor}).${duplicateWarnings.length ? ' Duplicate warning flagged.' : ''}`,
          type: 'REIMBURSEMENT_SUBMITTED',
          relatedRecordId: claim.claimCode,
          relatedRoute: '/reimbursement',
        },
        req.user.id
      );

      await notifyRoles(
        ['hr'],
        {
          title: `Reimbursement Logged (${claim.claimCode})`,
          message: `${claim.employeeName} claimed INR ${claim.claimedAmount.toFixed(2)} (HR View Only).`,
          type: 'REIMBURSEMENT_SUBMITTED',
          relatedRecordId: claim.claimCode,
          relatedRoute: '/reimbursement',
        },
        req.user.id
      );
    }

    await recordAudit({
      req,
      action: 'REIMBURSEMENT_CLAIMED',
      resourceType: 'ReimbursementClaim',
      resourceId: claim.claimCode,
      details: {
        employeeId: claim.employeeId,
        category: claim.category,
        expenseDate: claim.expenseDate,
        claimedAmount: claim.claimedAmount,
        vendor: claim.vendor,
        duplicateWarningsCount: duplicateWarnings.length,
      },
    });

    res.status(201).json({
      success: true,
      data: enrichClaimForActor(claim, req.user),
      emailResult,
    });
  } catch (err) {
    removeUploadedFileSafely(req.file);
    throw err;
  }
}

export async function updateReimbursementClaim(req, res) {
  try {
    const claim = await findClaimByParam(req.params.id);
    if (!req.user.employeeId || req.user.employeeId !== claim.employeeId) {
      removeUploadedFileSafely(req.file);
      throw new AuthorizationError('Only the claimant can edit their own reimbursement claim');
    }
    if (claim.status !== 'Pending') {
      removeUploadedFileSafely(req.file);
      throw new ConflictError(`Only Pending claims can be edited (current status: ${claim.status})`);
    }

    if (req.body.category !== undefined) {
      const cat = String(req.body.category).trim();
      if (!REIMBURSEMENT_CATEGORIES.includes(cat)) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Invalid reimbursement category');
      }
      claim.category = cat;
    }
    if (req.body.expenseDate !== undefined) {
      const dt = String(req.body.expenseDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || !dayjs(dt, 'YYYY-MM-DD', true).isValid()) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Invalid expenseDate');
      }
      if (dt > getTodayDateString()) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Expense date cannot be in the future');
      }
      claim.expenseDate = dt;
    }
    if (req.body.claimedAmount !== undefined) {
      const amt = roundMoney(req.body.claimedAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Claimed amount must be greater than zero');
      }
      claim.claimedAmount = amt;
    }
    if (req.body.vendor !== undefined) {
      const v = String(req.body.vendor).trim();
      if (!v) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Vendor cannot be empty');
      }
      claim.vendor = v;
    }
    if (req.body.description !== undefined) {
      const d = String(req.body.description).trim();
      if (!d) {
        removeUploadedFileSafely(req.file);
        throw new ValidationError('Description cannot be empty');
      }
      claim.description = d;
    }

    if (req.file) {
      validateReceiptFile(req.file);
      const oldStorageKey = claim.receipt?.storageKey;
      const newSha = computeFileSha256(req.file.path);
      claim.receipt = {
        originalName: req.file.originalname,
        storageKey: path.join('reimbursements', req.file.filename),
        mimeType: req.file.mimetype,
        size: req.file.size,
        sha256: newSha,
      };
      if (oldStorageKey) {
        try {
          const oldFull = resolveSafePrivatePath(oldStorageKey);
          if (fs.existsSync(oldFull)) fs.unlinkSync(oldFull);
        } catch {
          // ignore
        }
      }
    }

    claim.duplicateWarnings = await detectPotentialDuplicates({
      employeeId: claim.employeeId,
      expenseDate: claim.expenseDate,
      claimedAmount: claim.claimedAmount,
      vendor: claim.vendor,
      sha256: claim.receipt?.sha256,
      excludeClaimId: claim._id,
    });

    await claim.save();

    await recordAudit({
      req,
      action: 'REIMBURSEMENT_EDITED',
      resourceType: 'ReimbursementClaim',
      resourceId: claim.claimCode,
      details: {
        expenseDate: claim.expenseDate,
        claimedAmount: claim.claimedAmount,
        vendor: claim.vendor,
      },
    });

    res.json({
      success: true,
      data: enrichClaimForActor(claim, req.user),
    });
  } catch (err) {
    removeUploadedFileSafely(req.file);
    throw err;
  }
}

export async function cancelReimbursementClaim(req, res) {
  const claim = await findClaimByParam(req.params.id);
  if (!req.user.employeeId || req.user.employeeId !== claim.employeeId) {
    throw new AuthorizationError('Only the claimant can cancel their own reimbursement claim');
  }
  if (claim.status !== 'Pending') {
    throw new ConflictError(`Only Pending claims can be cancelled (current status: ${claim.status})`);
  }

  const updated = await ReimbursementClaim.findOneAndUpdate(
    { _id: claim._id, employeeId: req.user.employeeId, status: 'Pending' },
    { $set: { status: 'Cancelled' } },
    { new: true }
  );
  if (!updated) {
    throw new ConflictError('Reimbursement claim is no longer Pending');
  }

  await recordAudit({
    req,
    action: 'REIMBURSEMENT_CANCELLED',
    resourceType: 'ReimbursementClaim',
    resourceId: updated.claimCode,
    details: { employeeId: updated.employeeId, claimedAmount: updated.claimedAmount },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function decideReimbursementClaim(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const claim = await findClaimByParam(req.params.id);
  const reportingCtx = await getReportingContext(claim.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'REIMBURSEMENT', {
    targetEmployeeId: claim.employeeId,
    targetUserId: claim.userId,
    targetRole: claim.applicantRole,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  if (claim.status !== 'Pending') {
    throw new ConflictError(
      `Reimbursement claim ${claim.claimCode} has already been processed (current status: ${claim.status})`
    );
  }

  const decision = String(req.body.decision || '').trim();
  if (!['Approved', 'Rejected'].includes(decision)) {
    throw new ValidationError('Decision must be Approved or Rejected');
  }
  const remarks = String(req.body.remarks || '').trim();
  const now = req.body._testApprovalNow ? new Date(req.body._testApprovalNow) : new Date();

  if (decision === 'Rejected') {
    if (!remarks) {
      throw new ValidationError('A remark is required when rejecting a reimbursement claim');
    }

    const updated = await ReimbursementClaim.findOneAndUpdate(
      { _id: claim._id, status: 'Pending' },
      {
        $set: {
          status: 'Rejected',
          approvedAmount: 0,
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
    if (!updated) throw new ConflictError('Reimbursement claim has already been processed');

    const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
    const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
    const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
    if (employeeEmail) {
      await sendMail(buildReimbursementStatusEmail({ claim: updated, employeeEmail, eventType: 'Rejected' }));
    }

    await notifyUserByEmployeeId(updated.employeeId, {
      title: `Reimbursement Rejected (${updated.claimCode})`,
      message: `Your INR ${updated.claimedAmount.toFixed(2)} claim was rejected by ${req.user.name}. Reason: ${remarks}`,
      type: 'REIMBURSEMENT_REJECTED',
      relatedRecordId: updated.claimCode,
      relatedRoute: '/reimbursement',
    });

    await recordAudit({
      req,
      action: 'REIMBURSEMENT_REJECTED',
      resourceType: 'ReimbursementClaim',
      resourceId: updated.claimCode,
      details: { employeeId: updated.employeeId, claimedAmount: updated.claimedAmount, remarks },
    });

    return res.json({
      success: true,
      data: enrichClaimForActor(updated, req.user),
    });
  }

  // Approval path
  const requestedApproved =
    req.body.approvedAmount !== undefined && req.body.approvedAmount !== null && req.body.approvedAmount !== ''
      ? roundMoney(req.body.approvedAmount)
      : claim.claimedAmount;

  if (!Number.isFinite(requestedApproved) || requestedApproved <= 0 || requestedApproved > claim.claimedAmount) {
    throw new ValidationError(
      `Approved amount (${requestedApproved}) must be above 0 and cannot exceed claimed amount (${claim.claimedAmount})`
    );
  }
  if (requestedApproved < claim.claimedAmount && !remarks) {
    throw new ValidationError('A remark is required when reducing the approved reimbursement amount');
  }

  // Strict approval-month rule in IST
  const monthWindow = getApprovalMonthWindowIst(now);

  // Check if that approval month's payroll is already finalized (do NOT modify payroll; mark Separate Payment Required!)
  const finalizedPayroll = await Payroll.findOne({
    employeeId: claim.employeeId,
    month: monthWindow.approvalMonth,
    year: monthWindow.approvalYear,
    status: { $in: ['GENERATED', 'PAID'] },
  })
    .select('_id')
    .lean();

  const separatePaymentRequired = Boolean(finalizedPayroll);

  const updated = await ReimbursementClaim.findOneAndUpdate(
    { _id: claim._id, status: 'Pending' },
    {
      $set: {
        status: 'Approved',
        approvedAmount: requestedApproved,
        approvedAt: now,
        approvalMonth: monthWindow.approvalMonth,
        approvalYear: monthWindow.approvalYear,
        approvalMonthEndDateStr: monthWindow.approvalMonthEndDateStr,
        approvalMonthEndAt: monthWindow.approvalMonthEndAt,
        separatePaymentRequired,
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
    throw new ConflictError('Reimbursement claim has already been processed by another approver');
  }

  const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
  const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
  const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
  if (employeeEmail) {
    await sendMail(buildReimbursementStatusEmail({ claim: updated, employeeEmail, eventType: 'Approved' }));
  }

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Reimbursement Approved (${updated.claimCode})`,
    message: `INR ${updated.approvedAmount.toFixed(2)} approved for ${monthWindow.monthKey}${separatePaymentRequired ? ' (Separate Payment Required — payroll finalized).' : '.'}`,
    type: 'REIMBURSEMENT_APPROVED',
    relatedRecordId: updated.claimCode,
    relatedRoute: '/reimbursement',
  });

  await recordAudit({
    req,
    action: 'REIMBURSEMENT_APPROVED',
    resourceType: 'ReimbursementClaim',
    resourceId: updated.claimCode,
    details: {
      employeeId: updated.employeeId,
      claimedAmount: updated.claimedAmount,
      approvedAmount: updated.approvedAmount,
      approvalMonth: updated.approvalMonth,
      approvalYear: updated.approvalYear,
      separatePaymentRequired,
      remarks,
    },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function markReimbursementPaid(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const claim = await findClaimByParam(req.params.id);
  const reportingCtx = await getReportingContext(claim.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'REIMBURSEMENT', {
    targetEmployeeId: claim.employeeId,
    targetUserId: claim.userId,
    targetRole: claim.applicantRole,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }

  if (claim.status === 'Paid') {
    throw new ConflictError(`Reimbursement ${claim.claimCode} has already been marked as Paid`);
  }
  if (!['Approved', 'Overdue'].includes(claim.status)) {
    throw new ConflictError(`Only Approved or Overdue reimbursements can be marked Paid (current status: ${claim.status})`);
  }

  const paymentDate = String(req.body.paymentDate || getTodayDateString()).trim();
  const paymentMode = String(req.body.paymentMode || '').trim();
  const referenceNumber = String(req.body.referenceNumber || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    throw new ValidationError('Valid paymentDate (YYYY-MM-DD) is required');
  }
  if (!paymentMode) {
    throw new ValidationError('Payment mode (e.g. NEFT, IMPS, UPI, Payroll) is required');
  }
  if (!referenceNumber) {
    throw new ValidationError('Payment reference number is required');
  }

  const now = new Date();
  const updated = await ReimbursementClaim.findOneAndUpdate(
    { _id: claim._id, status: { $in: ['Approved', 'Overdue'] } },
    {
      $set: {
        status: 'Paid',
        paymentDetails: {
          paymentDate,
          paymentMode,
          referenceNumber,
          paidByUserId: req.user.id,
          paidByName: req.user.name,
          paidByRole: actorRole,
          paidAt: now,
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ConflictError('Reimbursement claim payment status changed concurrently');
  }

  const emp = await Employee.findOne({ employeeId: updated.employeeId }).lean();
  const usr = await User.findOne({ employeeId: updated.employeeId }).select('email').lean();
  const employeeEmail = emp?.officialEmail || usr?.email || emp?.personalEmail || '';
  if (employeeEmail) {
    await sendMail(buildReimbursementStatusEmail({ claim: updated, employeeEmail, eventType: 'Paid' }));
  }

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Reimbursement Paid (${updated.claimCode})`,
    message: `INR ${updated.approvedAmount.toFixed(2)} paid on ${paymentDate} via ${paymentMode} (Ref: ${referenceNumber}).`,
    type: 'REIMBURSEMENT_PAID',
    relatedRecordId: updated.claimCode,
    relatedRoute: '/reimbursement',
  });

  await recordAudit({
    req,
    action: 'REIMBURSEMENT_PAID',
    resourceType: 'ReimbursementClaim',
    resourceId: updated.claimCode,
    details: {
      employeeId: updated.employeeId,
      approvedAmount: updated.approvedAmount,
      paymentDate,
      paymentMode,
      referenceNumber,
    },
  });

  res.json({
    success: true,
    data: enrichClaimForActor(updated, req.user),
  });
}

export async function downloadReimbursementReceipt(req, res) {
  const claim = await findClaimByParam(req.params.id);
  const scope = await getVisibleScopeForActor(req.user);
  const isOwner = Boolean(req.user.employeeId && req.user.employeeId === claim.employeeId);
  const isDirectRm = scope.directReportIds.includes(claim.employeeId);

  if (!isOwner && !scope.unrestricted && !isDirectRm) {
    throw new AuthorizationError('Not authorized to access this reimbursement receipt');
  }

  const fullPath = resolveSafePrivatePath(claim.receipt?.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Receipt file missing on disk');
  }
  res.download(fullPath, claim.receipt.originalName || `${claim.claimCode}-receipt`);
}

export async function exportReimbursementsCsv(req, res) {
  const scope = await getVisibleScopeForActor(req.user);
  const filter = buildFilterFromQuery(req, scope);
  const claims = await ReimbursementClaim.find(filter).sort({ createdAt: -1 }).limit(2000).lean();

  const headers = [
    'Claim ID',
    'Employee ID',
    'Employee Name',
    'Department',
    'Category',
    'Expense Date',
    'Vendor',
    'Description',
    'Claimed Amount (INR)',
    'Approved Amount (INR)',
    'Status',
    'Approval Month',
    'Separate Payment Required',
    'Payment Date',
    'Payment Mode',
    'Reference Number',
    'Reviewer Remarks',
  ];

  const rows = claims.map((c) => [
    escapeCsvCell(c.claimCode),
    escapeCsvCell(c.employeeId),
    escapeCsvCell(c.employeeName),
    escapeCsvCell(c.department),
    escapeCsvCell(c.category),
    escapeCsvCell(c.expenseDate),
    escapeCsvCell(c.vendor),
    escapeCsvCell(c.description),
    escapeCsvCell(Number(c.claimedAmount || 0).toFixed(2)),
    escapeCsvCell(Number(c.approvedAmount || 0).toFixed(2)),
    escapeCsvCell(c.status),
    escapeCsvCell(
      c.approvalYear && c.approvalMonth
        ? `${c.approvalYear}-${String(c.approvalMonth).padStart(2, '0')}`
        : ''
    ),
    escapeCsvCell(c.separatePaymentRequired ? 'Yes' : 'No'),
    escapeCsvCell(c.paymentDetails?.paymentDate || ''),
    escapeCsvCell(c.paymentDetails?.paymentMode || ''),
    escapeCsvCell(c.paymentDetails?.referenceNumber || ''),
    escapeCsvCell(c.reviewRemarks || ''),
  ]);

  const csvContent = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="klubhrms-reimbursements.csv"');
  res.send(csvContent);
}

export async function triggerReimbursementOverdueCheck(req, res) {
  const actorRole = normalizeRole(req.user.role);
  if (actorRole !== ROLES.MANAGER && actorRole !== ROLES.CEO) {
    throw new AuthorizationError('Only Manager or CEO can trigger reimbursement overdue checks');
  }
  const marked = await runReimbursementOverdueCheck();
  res.json({
    success: true,
    count: marked.length,
    data: marked,
  });
}
