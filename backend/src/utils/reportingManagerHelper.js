import Employee from '../models/Employee.js';
import User from '../models/User.js';
import { ROLES, isHrOrManagement, normalizeRole } from '../config/permissions.js';

const EXECUTIVE_MANAGER_ROLES = new Set([ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER]);

/**
 * Fetches all active/notice-period employees directly reporting to `actorEmployeeId`.
 */
export async function getDirectReportsForActor(actorEmployeeId) {
  const cleanId = String(actorEmployeeId || '').trim();
  if (!cleanId) {
    return { directReportIds: [], directReports: [] };
  }

  const directReports = await Employee.find({
    reportingManagerId: cleanId,
    status: { $nin: ['terminated', 'separated', 'inactive'] },
  })
    .select('employeeId employeeName department designation officialEmail personalEmail status assignedRole weeklyOffs')
    .sort({ employeeName: 1 })
    .lean();

  return {
    directReportIds: directReports.map((e) => e.employeeId),
    directReports,
  };
}

/**
 * Determines which employeeIds an actor may view in module queues.
 * HR / Management see all employees; employees who are Reporting Managers see self + direct reports.
 */
export async function getVisibleScopeForActor(actorUser) {
  const actorRole = normalizeRole(actorUser?.role);
  const myEmpId = actorUser?.employeeId ? String(actorUser.employeeId).trim() : null;
  const { directReportIds, directReports } = await getDirectReportsForActor(myEmpId);
  const isReportingManager = directReportIds.length > 0;

  if (isHrOrManagement(actorRole)) {
    return {
      unrestricted: true,
      allowedEmployeeIds: null,
      directReportIds,
      directReports,
      isReportingManager,
    };
  }

  const allowedSet = new Set();
  if (myEmpId) allowedSet.add(myEmpId);
  for (const id of directReportIds) allowedSet.add(id);

  return {
    unrestricted: false,
    allowedEmployeeIds: Array.from(allowedSet),
    directReportIds,
    directReports,
    isReportingManager,
  };
}

/**
 * Batch-resolves reporting manager metadata for a list of target employeeIds without N+1 queries.
 */
export async function getReportingContextMap(employeeIds = []) {
  const cleanIds = Array.from(
    new Set((employeeIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  const ctxMap = new Map();
  if (!cleanIds.length) return ctxMap;

  const targetEmployees = await Employee.find({ employeeId: { $in: cleanIds } })
    .select(
      'employeeId employeeName department designation assignedRole reportingManagerId reportingManagerName officialEmail personalEmail'
    )
    .lean();

  const managerIds = Array.from(
    new Set(
      targetEmployees
        .map((e) => String(e.reportingManagerId || '').trim())
        .filter((mgrId) => mgrId && !cleanIds.includes(mgrId))
    )
  );
  const allLookupEmpIds = Array.from(new Set([...cleanIds, ...managerIds]));

  const [managerEmployees, allUsers] = await Promise.all([
    managerIds.length
      ? Employee.find({ employeeId: { $in: managerIds } })
          .select('employeeId employeeName assignedRole officialEmail personalEmail')
          .lean()
      : Promise.resolve([]),
    User.find({ employeeId: { $in: allLookupEmpIds }, isActive: true })
      .select('_id employeeId email role name')
      .lean(),
  ]);

  const empById = new Map();
  for (const e of managerEmployees) empById.set(e.employeeId, e);
  for (const e of targetEmployees) empById.set(e.employeeId, e);

  const userByEmpId = new Map();
  for (const u of allUsers) {
    if (u.employeeId) userByEmpId.set(u.employeeId, u);
  }

  for (const empId of cleanIds) {
    const emp = empById.get(empId) || null;
    const empUser = userByEmpId.get(empId) || null;
    const targetRole = normalizeRole(empUser?.role || emp?.assignedRole || ROLES.EMPLOYEE);

    const mgrId = emp?.reportingManagerId ? String(emp.reportingManagerId).trim() : null;
    const validMgrId = mgrId && mgrId !== empId ? mgrId : null;
    const mgrEmp = validMgrId ? empById.get(validMgrId) || null : null;
    const mgrUser = validMgrId ? userByEmpId.get(validMgrId) || null : null;
    const mgrRole = mgrEmp || mgrUser
      ? normalizeRole(mgrUser?.role || mgrEmp?.assignedRole || ROLES.EMPLOYEE)
      : null;

    // Delegated employee reporting manager applies ONLY to non-executive targets reporting to an
    // existing non-executive employee (never for CEO, Main Manager, or Super Admin targets).
    const hasDelegatedEmployeeManager = Boolean(
      !EXECUTIVE_MANAGER_ROLES.has(targetRole) &&
        validMgrId &&
        (mgrEmp || mgrUser) &&
        !EXECUTIVE_MANAGER_ROLES.has(mgrRole)
    );

    ctxMap.set(empId, {
      employeeId: empId,
      employeeName: emp?.employeeName || empId,
      targetRole,
      reportingManagerId: validMgrId,
      reportingManagerName:
        mgrEmp?.employeeName || mgrUser?.name || emp?.reportingManagerName || validMgrId || '',
      reportingManagerEmail: String(
        mgrEmp?.officialEmail || mgrUser?.email || mgrEmp?.personalEmail || ''
      ).trim(),
      reportingManagerUserId: mgrUser?._id ? String(mgrUser._id) : null,
      reportingManagerRole: mgrRole,
      hasDelegatedEmployeeManager,
    });
  }

  return ctxMap;
}

export async function getReportingContext(employeeId) {
  const map = await getReportingContextMap([employeeId]);
  return map.get(String(employeeId || '').trim()) || null;
}

/**
 * Evaluates whether `actorUser` may approve, decide, or manage `moduleName` for `reportingCtx`.
 *
 * Hierarchy Rule:
 * - Nobody can approve/decide/manage their own request or record.
 * - If the target employee has an assigned Employee Reporting Manager (`hasDelegatedEmployeeManager`),
 *   ONLY that assigned Reporting Manager can approve/reject/adjust/manage Leave, Comp-Off,
 *   Reimbursement, PIP, and Resignation for them. HR, Main Manager, and CEO can view all records
 *   but receive 403 view-only restriction on approvals/decisions.
 * - Otherwise, standard company role rules apply for each module.
 */
export function evaluateWorkflowAuthority(
  actorUser,
  reportingCtx,
  moduleName,
  options = {}
) {
  const actorRole = normalizeRole(actorUser?.role);
  const actorEmpId = actorUser?.employeeId ? String(actorUser.employeeId).trim() : null;
  const targetEmpId = reportingCtx?.employeeId || options.targetEmployeeId || null;
  const targetRole = normalizeRole(
    reportingCtx?.targetRole || options.targetRole || ROLES.EMPLOYEE
  );

  const isSelfByEmpId = Boolean(actorEmpId && targetEmpId && actorEmpId === targetEmpId);
  const isSelfByUserId = Boolean(
    actorUser?.id && options.targetUserId && String(actorUser.id) === String(options.targetUserId)
  );
  if (isSelfByEmpId || isSelfByUserId) {
    return {
      canApprove: false,
      isSelf: true,
      isDirectReportingManager: false,
      managedByDelegatedRm: Boolean(reportingCtx?.hasDelegatedEmployeeManager),
      reportingManagerId: reportingCtx?.reportingManagerId || null,
      reportingManagerName: reportingCtx?.reportingManagerName || '',
      reason: 'You cannot approve, reject, or manage your own request or record.',
    };
  }

  if (reportingCtx?.hasDelegatedEmployeeManager) {
    const isDirectRm = Boolean(actorEmpId && reportingCtx.reportingManagerId === actorEmpId);
    if (isDirectRm) {
      return {
        canApprove: true,
        isSelf: false,
        isDirectReportingManager: true,
        managedByDelegatedRm: true,
        reportingManagerId: reportingCtx.reportingManagerId,
        reportingManagerName: reportingCtx.reportingManagerName,
        reason: '',
      };
    }

    const mgrDisplay = reportingCtx.reportingManagerName
      ? `${reportingCtx.reportingManagerName} (${reportingCtx.reportingManagerId})`
      : reportingCtx.reportingManagerId;

    return {
      canApprove: false,
      isSelf: false,
      isDirectReportingManager: false,
      managedByDelegatedRm: true,
      reportingManagerId: reportingCtx.reportingManagerId,
      reportingManagerName: reportingCtx.reportingManagerName,
      reason: `Assigned Reporting Manager is ${mgrDisplay}. Only ${reportingCtx.reportingManagerName || 'their assigned manager'} can approve or manage this; HR, Main Manager, and CEO have view-only access.`,
    };
  }

  // Standard hierarchy (no delegated employee reporting manager)
  let canApprove = false;
  let reason = '';

  switch (moduleName) {
    case 'LEAVE':
      canApprove = [ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER].includes(actorRole);
      if (!canApprove) {
        reason = 'Only CEO or Manager (or assigned Reporting Manager) can approve or reject leave applications (HR is view-only / in CC)';
      }
      break;

    case 'COMPOFF':
      canApprove = actorRole === ROLES.MANAGER || actorRole === ROLES.CEO;
      if (!canApprove) {
        reason = 'Only Manager, CEO, or assigned Reporting Manager can approve or adjust Comp-Off claims (HR and Super Admin are view-only)';
      }
      break;

    case 'REIMBURSEMENT':
      if (actorRole !== ROLES.MANAGER && actorRole !== ROLES.CEO) {
        reason = 'Only Manager, CEO, or assigned Reporting Manager can approve, adjust, or pay reimbursements (HR and Super Admin are view-only)';
      } else if (targetRole === ROLES.MANAGER && actorRole !== ROLES.CEO) {
        reason = 'Manager reimbursement claims must be reviewed by the CEO';
      } else if (targetRole === ROLES.CEO && actorRole !== ROLES.MANAGER) {
        reason = 'CEO reimbursement claims must be reviewed by the Manager';
      } else {
        canApprove = true;
      }
      break;

    case 'PIP':
      if (options.isReduceDays) {
        if (![ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER].includes(actorRole)) {
          reason = 'Only Manager, CEO, or assigned Reporting Manager can reduce PIP working days';
          break;
        }
      }
      if (actorRole === ROLES.SUPER_ADMIN) {
        canApprove = targetRole !== ROLES.SUPER_ADMIN;
      } else if (actorRole === ROLES.CEO) {
        canApprove = [ROLES.MANAGER, ROLES.HR, ROLES.EMPLOYEE].includes(targetRole);
      } else if (actorRole === ROLES.MANAGER) {
        canApprove = [ROLES.HR, ROLES.EMPLOYEE].includes(targetRole);
      } else if (actorRole === ROLES.HR) {
        canApprove = targetRole === ROLES.EMPLOYEE;
      }
      if (!canApprove && !reason) {
        reason =
          targetRole === ROLES.HR
            ? 'HR employee PIPs can only be initiated and handled by Manager or CEO'
            : 'You are not authorized to manage a PIP for this employee or role';
      }
      break;

    case 'RESIGNATION':
      if (![ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER, ROLES.HR].includes(actorRole)) {
        reason = 'Only assigned Reporting Manager, HR, CEO, or Manager can manage resignations';
      } else if (
        actorRole === ROLES.HR &&
        [ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER].includes(targetRole)
      ) {
        reason = 'HR cannot decide executive or management resignations';
      } else {
        canApprove = true;
      }
      break;

    default:
      canApprove = false;
      reason = 'Not authorized';
  }

  return {
    canApprove,
    isSelf: false,
    isDirectReportingManager: false,
    managedByDelegatedRm: false,
    reportingManagerId: reportingCtx?.reportingManagerId || null,
    reportingManagerName: reportingCtx?.reportingManagerName || '',
    reason,
  };
}

export async function resolvePreferredEmailsForUsers(users = []) {
  const empIds = Array.from(
    new Set(users.map((u) => String(u.employeeId || '').trim()).filter(Boolean))
  );
  const empById = new Map();
  if (empIds.length) {
    const emps = await Employee.find({ employeeId: { $in: empIds } })
      .select('employeeId officialEmail personalEmail')
      .lean();
    for (const e of emps) empById.set(e.employeeId, e);
  }
  return users.map((u) => {
    const emp = u.employeeId ? empById.get(String(u.employeeId).trim()) : null;
    const preferred = String(emp?.officialEmail || u.email || emp?.personalEmail || '').trim();
    return { ...u, email: preferred };
  });
}

/**
 * Resolves email To / CC and active leadership + HR emails cleanly when an employee under a
 * delegated Reporting Manager submits or receives updates on a request.
 */
export async function getHierarchyEmailRecipients(targetEmployeeId, excludeEmails = []) {
  const ctx = await getReportingContext(targetEmployeeId);
  const [mgmtUsersRaw, hrUsersRaw] = await Promise.all([
    User.find({ role: { $in: ['manager', 'branch_manager', 'ceo'] }, isActive: true })
      .select('email role employeeId')
      .lean(),
    User.find({ role: { $in: ['hr', 'hr_admin'] }, isActive: true })
      .select('email role employeeId')
      .lean(),
  ]);

  const [mgmtUsers, hrUsers] = await Promise.all([
    resolvePreferredEmailsForUsers(mgmtUsersRaw),
    resolvePreferredEmailsForUsers(hrUsersRaw),
  ]);

  const excludeSet = new Set(
    (excludeEmails || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
  );
  const mgmtEmails = mgmtUsers
    .filter((u) => u.employeeId !== targetEmployeeId && u.email)
    .map((u) => u.email.trim())
    .filter((e) => !excludeSet.has(e.toLowerCase()));
  const hrEmails = hrUsers
    .filter((u) => u.employeeId !== targetEmployeeId && u.email)
    .map((u) => u.email.trim())
    .filter((e) => !excludeSet.has(e.toLowerCase()));

  const rmEmail = ctx?.hasDelegatedEmployeeManager ? ctx.reportingManagerEmail : '';

  return {
    ctx,
    hasDelegatedRm: Boolean(ctx?.hasDelegatedEmployeeManager),
    reportingManagerEmail: rmEmail,
    mgmtUsers,
    hrUsers,
    mgmtEmails: Array.from(new Set(mgmtEmails)),
    hrEmails: Array.from(new Set(hrEmails)),
  };
}
