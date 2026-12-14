import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import Resignation, { RESIGNATION_STAGES } from '../models/Resignation.js';
import ResignationWorkflow from '../models/ResignationWorkflow.js';
import CompanySetting from '../models/CompanySetting.js';
import { isHrOrManagement, isManagementRole } from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';
import {
  evaluateWorkflowAuthority,
  getReportingContext,
  getReportingContextMap,
  getVisibleScopeForActor,
} from '../utils/reportingManagerHelper.js';

const DEFAULT_EXIT_CHECKLIST = [
  { key: 'laptop_returned', label: 'Company laptop returned', ownerTeam: 'IT' },
  { key: 'id_card_returned', label: 'ID card returned', ownerTeam: 'HR' },
  { key: 'assets_returned', label: 'Company assets returned', ownerTeam: 'IT' },
  { key: 'it_access_revoked', label: 'Pending IT access revoked', ownerTeam: 'IT' },
  { key: 'handover_docs', label: 'Handover documentation submitted', ownerTeam: 'HR' },
  { key: 'project_handover', label: 'Project handover completed', ownerTeam: 'MANAGEMENT' },
  { key: 'credentials_revoked', label: 'Company credentials transferred or revoked', ownerTeam: 'IT' },
  { key: 'financial_settlement', label: 'Pending financial settlement reviewed', ownerTeam: 'HR' },
  { key: 'exit_interview', label: 'Exit interview completed', ownerTeam: 'HR' },
  { key: 'final_documents', label: 'Final documents issued', ownerTeam: 'HR' },
];

async function findResignation(idOrCode) {
  const resig = await Resignation.findOne({
    $or: [
      { _id: idOrCode.match(/^[0-9a-fA-F]{24}$/) ? idOrCode : null },
      { resignationCode: idOrCode },
    ],
  });
  if (!resig) throw new NotFoundError('Resignation record not found');
  return resig;
}

export async function submitResignation(req, res) {
  const empId = req.user.employeeId || req.body.employeeId;
  if (!empId) throw new ValidationError('Employee ID is required');

  const employee = await Employee.findOne({ employeeId: empId }).lean();
  if (!employee) throw new NotFoundError('Employee not found');

  const activeExisting = await Resignation.findOne({
    employeeId: empId,
    stage: { $nin: ['REJECTED', 'WITHDRAWN', 'RESIGNATION_COMPLETED'] },
  }).lean();
  if (activeExisting) {
    throw new ConflictError(`An active resignation (${activeExisting.resignationCode}) is already in progress`);
  }

  const settings = (await CompanySetting.findOne({ key: 'GLOBAL' }).lean()) || {};
  const resignationCode = `KB-RES-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const submissionDate = new Date().toISOString().slice(0, 10);
  const noticePeriodDays = Number(req.body.noticePeriodDays ?? settings.defaultNoticePeriodDays ?? 30);

  const supportingDocument = req.file
    ? {
        originalName: req.file.originalname,
        storageKey: path.join('resignations', req.file.filename),
        mimeType: req.file.mimetype,
        size: req.file.size,
      }
    : undefined;

  const resignation = await Resignation.create({
    resignationCode,
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    designation: employee.designation,
    department: employee.department,
    submissionDate,
    proposedLastWorkingDay: req.body.proposedLastWorkingDay,
    noticePeriodDays,
    reason: req.body.reason.trim(),
    detailedRemarks: req.body.detailedRemarks || '',
    supportingDocument,
    stage: 'RESIGNATION_SUBMITTED',
    exitChecklist: DEFAULT_EXIT_CHECKLIST.map((item) => ({ ...item, completed: false })),
  });

  await ResignationWorkflow.create({
    resignationId: resignation._id,
    resignationCode: resignation.resignationCode,
    employeeId: employee.employeeId,
    fromStage: null,
    toStage: 'RESIGNATION_SUBMITTED',
    action: 'SUBMITTED',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    remarks: req.body.detailedRemarks || req.body.reason,
  });

  await recordAudit({
    req,
    action: 'RESIGNATION_SUBMITTED',
    resourceType: 'Resignation',
    resourceId: resignation.resignationCode,
    details: { employeeId: employee.employeeId, proposedLastWorkingDay: resignation.proposedLastWorkingDay },
  });

  const reportingCtx = await getReportingContext(employee.employeeId);
  if (reportingCtx?.hasDelegatedEmployeeManager && reportingCtx.reportingManagerId) {
    await notifyUserByEmployeeId(reportingCtx.reportingManagerId, {
      title: `Resignation Submitted — Action Required (${resignation.resignationCode})`,
      message: `${employee.employeeName} (Direct Report) initiated resignation (Proposed LWD: ${resignation.proposedLastWorkingDay}).`,
      type: 'RESIGNATION_SUBMITTED',
      relatedRecordId: resignation.resignationCode,
      relatedRoute: '/resignation',
    });
    await notifyRoles(
      ['super_admin', 'ceo', 'manager', 'hr'],
      {
        title: `Resignation Submitted (RM: ${reportingCtx.reportingManagerName})`,
        message: `${employee.employeeName} initiated resignation (View Only — Managed by ${reportingCtx.reportingManagerName}).`,
        type: 'RESIGNATION_SUBMITTED',
        relatedRecordId: resignation.resignationCode,
        relatedRoute: '/resignation',
      },
      req.user.id
    );
  } else {
    await notifyRoles(['super_admin', 'ceo', 'manager', 'hr'], {
      title: `Resignation Submitted (${resignation.resignationCode})`,
      message: `${employee.employeeName} initiated resignation (Proposed LWD: ${resignation.proposedLastWorkingDay}).`,
      type: 'RESIGNATION_SUBMITTED',
      relatedRecordId: resignation.resignationCode,
      relatedRoute: '/resignation',
    });
  }

  res.status(201).json({ success: true, data: resignation });
}

export async function listResignations(req, res) {
  const scope = await getVisibleScopeForActor(req.user);
  const filter = {};
  if (!scope.unrestricted) {
    filter.employeeId = { $in: scope.allowedEmployeeIds.length ? scope.allowedEmployeeIds : ['__NONE__'] };
  } else if (req.query.employeeId) {
    filter.employeeId = req.query.employeeId;
  }
  if (req.query.stage) filter.stage = req.query.stage;

  const list = await Resignation.find(filter).sort({ createdAt: -1 }).lean();
  const ctxMap = await getReportingContextMap(list.map((r) => r.employeeId));
  const enriched = list.map((r) => {
    const auth = evaluateWorkflowAuthority(req.user, ctxMap.get(r.employeeId), 'RESIGNATION', {
      targetEmployeeId: r.employeeId,
    });
    return {
      ...r,
      canManage: auth.canApprove,
      approvalRestrictionReason: auth.reason,
      reportingManagerId: auth.reportingManagerId,
      reportingManagerName: auth.reportingManagerName,
      managedByDelegatedRm: auth.managedByDelegatedRm,
    };
  });
  res.json({
    success: true,
    data: enriched,
    meta: {
      isReportingManager: scope.isReportingManager,
      directReportIds: scope.directReportIds,
    },
  });
}

export async function getResignationDetail(req, res) {
  const resignation = await findResignation(req.params.id);
  const scope = await getVisibleScopeForActor(req.user);
  const isOwner = resignation.employeeId === req.user.employeeId;
  const isDirectRm = scope.directReportIds.includes(resignation.employeeId);
  if (!scope.unrestricted && !isOwner && !isDirectRm) {
    throw new AuthorizationError('Not authorized to view this resignation');
  }
  const [history, reportingCtx] = await Promise.all([
    ResignationWorkflow.find({ resignationId: resignation._id }).sort({ timestamp: 1 }).lean(),
    getReportingContext(resignation.employeeId),
  ]);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'RESIGNATION', {
    targetEmployeeId: resignation.employeeId,
  });
  const resigObj = resignation.toObject ? resignation.toObject() : resignation;
  res.json({
    success: true,
    data: {
      resignation: {
        ...resigObj,
        canManage: auth.canApprove,
        approvalRestrictionReason: auth.reason,
        reportingManagerId: auth.reportingManagerId,
        reportingManagerName: auth.reportingManagerName,
        managedByDelegatedRm: auth.managedByDelegatedRm,
      },
      history,
    },
  });
}

export async function managementDecisionOnResignation(req, res) {
  const resignation = await findResignation(req.params.id);
  const reportingCtx = await getReportingContext(resignation.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'RESIGNATION', {
    targetEmployeeId: resignation.employeeId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }
  const { decision, approvedLastWorkingDay, noticePeriodExceptionApproved, remarks = '' } = req.body;
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new ValidationError('Decision must be APPROVED or REJECTED');
  }

  const prevStage = resignation.stage;
  resignation.managementDecision = decision;
  resignation.managementRemarks = remarks;

  if (decision === 'APPROVED') {
    resignation.approvedLastWorkingDay = approvedLastWorkingDay || resignation.proposedLastWorkingDay;
    if (noticePeriodExceptionApproved !== undefined) {
      resignation.noticePeriodExceptionApproved = Boolean(noticePeriodExceptionApproved);
    }
    resignation.stage = 'NOTICE_PERIOD';
    await Employee.updateOne(
      { employeeId: resignation.employeeId },
      { $set: { status: 'notice_period', lastWorkingDay: new Date(resignation.approvedLastWorkingDay) } }
    );
  } else {
    resignation.stage = 'REJECTED';
  }

  await resignation.save();

  await ResignationWorkflow.create({
    resignationId: resignation._id,
    resignationCode: resignation.resignationCode,
    employeeId: resignation.employeeId,
    fromStage: prevStage,
    toStage: resignation.stage,
    action: `MANAGEMENT_${decision}`,
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    remarks,
  });

  await recordAudit({
    req,
    action: `RESIGNATION_MANAGEMENT_${decision}`,
    resourceType: 'Resignation',
    resourceId: resignation.resignationCode,
    details: { approvedLastWorkingDay: resignation.approvedLastWorkingDay, remarks },
  });

  await notifyUserByEmployeeId(resignation.employeeId, {
    title: `Resignation ${decision}`,
    message: `Your resignation (${resignation.resignationCode}) was ${decision.toLowerCase()} by ${req.user.name}.`,
    type: decision === 'APPROVED' ? 'RESIGNATION_APPROVED' : 'RESIGNATION_REJECTED',
    relatedRecordId: resignation.resignationCode,
    relatedRoute: '/resignation',
  });

  res.json({ success: true, data: resignation });
}

export async function updateResignationStageAndChecklist(req, res) {
  const resignation = await findResignation(req.params.id);
  const reportingCtx = await getReportingContext(resignation.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'RESIGNATION', {
    targetEmployeeId: resignation.employeeId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }
  const prevStage = resignation.stage;

  if (req.body.stage) {
    if (!RESIGNATION_STAGES.includes(req.body.stage)) {
      throw new ValidationError('Invalid resignation stage');
    }
    if (req.body.stage === 'RESIGNATION_COMPLETED') {
      throw new ValidationError('Use the separation finalization endpoint to complete separation');
    }
    resignation.stage = req.body.stage;
  }

  if (req.body.hrRemarks !== undefined) resignation.hrRemarks = req.body.hrRemarks;
  if (req.body.exitInterviewSummary !== undefined) resignation.exitInterviewSummary = req.body.exitInterviewSummary;
  if (req.body.finalSettlementNotes !== undefined) resignation.finalSettlementNotes = req.body.finalSettlementNotes;

  if (Array.isArray(req.body.exitChecklist)) {
    for (const patch of req.body.exitChecklist) {
      const item = resignation.exitChecklist.find((i) => i.key === patch.key);
      if (item) {
        if (patch.completed !== undefined) {
          item.completed = Boolean(patch.completed);
          item.completedBy = item.completed ? req.user.name : null;
          item.completedAt = item.completed ? new Date() : null;
        }
        if (patch.remarks !== undefined) item.remarks = patch.remarks;
      }
    }
  }

  await resignation.save();

  await ResignationWorkflow.create({
    resignationId: resignation._id,
    resignationCode: resignation.resignationCode,
    employeeId: resignation.employeeId,
    fromStage: prevStage,
    toStage: resignation.stage,
    action: 'STAGE_CHECKLIST_UPDATED',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    remarks: req.body.remarks || req.body.hrRemarks || 'Updated resignation workflow',
  });

  await recordAudit({
    req,
    action: 'RESIGNATION_WORKFLOW_UPDATED',
    resourceType: 'Resignation',
    resourceId: resignation.resignationCode,
    details: { stage: resignation.stage },
  });

  await notifyUserByEmployeeId(resignation.employeeId, {
    title: 'Resignation Progress Updated',
    message: `Your resignation (${resignation.resignationCode}) is now in stage: ${resignation.stage}.`,
    type: 'RESIGNATION_STAGE_UPDATED',
    relatedRecordId: resignation.resignationCode,
    relatedRoute: '/resignation',
  });

  res.json({ success: true, data: resignation });
}

export async function finalizeSeparation(req, res) {
  const resignation = await findResignation(req.params.id);
  const reportingCtx = await getReportingContext(resignation.employeeId);
  const auth = evaluateWorkflowAuthority(req.user, reportingCtx, 'RESIGNATION', {
    targetEmployeeId: resignation.employeeId,
  });
  if (!auth.canApprove) {
    throw new AuthorizationError(auth.reason);
  }
  const prevStage = resignation.stage;
  const actualLastWorkingDay =
    req.body.actualLastWorkingDay ||
    resignation.approvedLastWorkingDay ||
    resignation.proposedLastWorkingDay;
  const revokeAccess = req.body.revokeAccess !== false;

  resignation.stage = 'RESIGNATION_COMPLETED';
  resignation.actualLastWorkingDay = actualLastWorkingDay;
  resignation.separationFinalized = true;
  if (req.body.finalSettlementNotes) resignation.finalSettlementNotes = req.body.finalSettlementNotes;
  if (revokeAccess) resignation.accessRevokedAt = new Date();
  await resignation.save();

  // Preserve historical employee, attendance, payroll & documents; only mark separated
  await Employee.updateOne(
    { employeeId: resignation.employeeId },
    {
      $set: {
        status: 'separated',
        lastWorkingDay: new Date(actualLastWorkingDay),
        separatedAt: new Date(),
      },
    }
  );

  if (revokeAccess) {
    await User.updateOne(
      { employeeId: resignation.employeeId },
      { $set: { isActive: false }, $inc: { tokenVersion: 1 } }
    );
  }

  await ResignationWorkflow.create({
    resignationId: resignation._id,
    resignationCode: resignation.resignationCode,
    employeeId: resignation.employeeId,
    fromStage: prevStage,
    toStage: 'RESIGNATION_COMPLETED',
    action: 'SEPARATION_FINALIZED',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    remarks: `Actual LWD: ${actualLastWorkingDay}; Access revoked: ${revokeAccess}`,
  });

  await recordAudit({
    req,
    action: 'RESIGNATION_SEPARATION_FINALIZED',
    resourceType: 'Resignation',
    resourceId: resignation.resignationCode,
    details: { employeeId: resignation.employeeId, actualLastWorkingDay, revokeAccess },
  });

  res.json({ success: true, data: resignation });
}

export async function withdrawResignation(req, res) {
  const resignation = await findResignation(req.params.id);
  const isOwner = resignation.employeeId === req.user.employeeId;
  if (!isHrOrManagement(req.user.role) && !isOwner) {
    throw new AuthorizationError('Not authorized to withdraw this resignation');
  }
  if (resignation.stage === 'RESIGNATION_COMPLETED') {
    throw new ValidationError('Completed separation cannot be withdrawn');
  }

  const prevStage = resignation.stage;
  resignation.stage = 'WITHDRAWN';
  resignation.withdrawalReason = req.body.reason || 'Withdrawn';
  await resignation.save();

  await Employee.updateOne(
    { employeeId: resignation.employeeId, status: 'notice_period' },
    { $set: { status: 'active', lastWorkingDay: null } }
  );

  await ResignationWorkflow.create({
    resignationId: resignation._id,
    resignationCode: resignation.resignationCode,
    employeeId: resignation.employeeId,
    fromStage: prevStage,
    toStage: 'WITHDRAWN',
    action: 'WITHDRAWN',
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    remarks: resignation.withdrawalReason,
  });

  await recordAudit({
    req,
    action: 'RESIGNATION_WITHDRAWN',
    resourceType: 'Resignation',
    resourceId: resignation.resignationCode,
  });

  res.json({ success: true, data: resignation });
}

export async function downloadResignationDocument(req, res) {
  const resignation = await findResignation(req.params.id);
  const scope = await getVisibleScopeForActor(req.user);
  const isOwner = resignation.employeeId === req.user.employeeId;
  const isDirectRm = scope.directReportIds.includes(resignation.employeeId);
  if (!scope.unrestricted && !isOwner && !isDirectRm) {
    throw new AuthorizationError('Not authorized');
  }
  if (!resignation.supportingDocument?.storageKey) {
    throw new NotFoundError('No supporting document attached');
  }
  const fullPath = resolveSafePrivatePath(resignation.supportingDocument.storageKey);
  if (!fs.existsSync(fullPath)) throw new NotFoundError('Document missing on disk');
  res.download(fullPath, resignation.supportingDocument.originalName);
}
