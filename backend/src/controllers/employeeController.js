import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import Employee from '../models/Employee.js';
import EmployeeDeviceMapping from '../models/EmployeeDeviceMapping.js';
import User from '../models/User.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Shift from '../models/Shift.js';
import LeaveType from '../models/LeaveType.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveApplication from '../models/LeaveApplication.js';
import Payslip from '../models/Payslip.js';
import ITTicket from '../models/ITTicket.js';
import Resignation from '../models/Resignation.js';
import PerformanceImprovementPlan from '../models/PerformanceImprovementPlan.js';
import EmployeeDocument from '../models/EmployeeDocument.js';
import { canHrViewerSeePipInManagementQueue } from '../utils/pipHelper.js';
import AuditLog from '../models/AuditLog.js';
import env from '../config/env.js';
import {
  ROLES,
  isHrOrManagement,
  isManagementRole,
  normalizeRole,
} from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { decryptText, encryptText, generateReadablePassword, hashToken } from '../utils/hash.js';
import { assertBranchAccess, resolveBranchScope } from '../middleware/auth.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { sendMail } from '../services/emailService.js';
import { getEmployeeAttendanceSummary } from '../services/attendanceAnalyticsService.js';
import { syncAndListLeaveBalances } from '../services/leaveAccrualService.js';
import {
  hasItHelpdeskRoleTags,
  normalizeUniqueTags,
} from '../utils/itHelpdeskHelper.js';
import { hasHrHelpdeskRoleTags } from '../utils/hrHelpdeskHelper.js';
import { syncEmployeeDisplayName } from '../utils/syncEmployeeName.js';

async function syncMasterDepartmentsAndDesignations(departments = [], designations = []) {
  const primaryDepartment = departments[0] || 'General';
  for (const deptName of departments) {
    await Department.findOneAndUpdate(
      { name: deptName },
      { $setOnInsert: { name: deptName } },
      { upsert: true }
    );
  }
  for (const desigTitle of designations) {
    await Designation.findOneAndUpdate(
      { title: desigTitle },
      { $setOnInsert: { title: desigTitle, department: primaryDepartment } },
      { upsert: true }
    );
  }
}

async function findEmployeeByParam(idOrEmpId) {
  const query = mongoose.isValidObjectId(idOrEmpId)
    ? { $or: [{ _id: idOrEmpId }, { employeeId: idOrEmpId }] }
    : { employeeId: idOrEmpId };
  const employee = await Employee.findOne(query);
  if (!employee) {
    throw new NotFoundError(`Employee '${idOrEmpId}' not found`);
  }
  return employee;
}

function assertEmployeeReadAccess(req, employee) {
  if (isHrOrManagement(req.user.role)) {
    assertBranchAccess(req, employee.branch);
    return;
  }
  if (!req.user.employeeId || req.user.employeeId !== employee.employeeId) {
    throw new AuthorizationError('Employees can only access their own profile');
  }
}

async function ensureDefaultLeaveBalancesForEmployee(employeeId) {
  const year = new Date().getFullYear();
  await syncAndListLeaveBalances({ employeeIds: [employeeId], year });
}

async function resolveValidatedReportingManager({
  targetEmployeeId = null,
  targetRole = ROLES.EMPLOYEE,
  reportingManagerId = null,
}) {
  const cleanMgrId = reportingManagerId ? String(reportingManagerId).trim() : null;
  if (!cleanMgrId) {
    return { reportingManagerId: null, reportingManagerName: '' };
  }

  const normalizedTarget = normalizeRole(targetRole);
  if ([ROLES.SUPER_ADMIN, ROLES.CEO, ROLES.MANAGER].includes(normalizedTarget)) {
    throw new ValidationError(
      'Upper management (CEO, Main Manager, Super Admin) cannot be assigned under a reporting manager'
    );
  }

  if (targetEmployeeId && cleanMgrId === targetEmployeeId) {
    throw new ValidationError('An employee cannot be assigned as their own reporting manager');
  }

  const [mgrEmp, mgrUser] = await Promise.all([
    Employee.findOne({ employeeId: cleanMgrId })
      .select('employeeId employeeName assignedRole reportingManagerId status')
      .lean(),
    User.findOne({ employeeId: cleanMgrId, isActive: true }).select('role').lean(),
  ]);
  if (!mgrEmp) {
    throw new ValidationError(`Reporting manager '${cleanMgrId}' does not exist`);
  }
  if (targetEmployeeId && mgrEmp.reportingManagerId === targetEmployeeId) {
    throw new ValidationError('Circular reporting hierarchy is not allowed');
  }

  const mgrRole = normalizeRole(mgrUser?.role || mgrEmp.assignedRole || ROLES.EMPLOYEE);
  if (normalizedTarget === ROLES.HR && mgrRole === ROLES.EMPLOYEE) {
    throw new ValidationError('HR cannot report to a standard employee');
  }

  return {
    reportingManagerId: mgrEmp.employeeId,
    reportingManagerName: mgrEmp.employeeName || cleanMgrId,
  };
}

export async function createEmployee(req, res) {
  const {
    employeeId,
    employeeName,
    personalEmail = '',
    officialEmail = '',
    mobileNumber = '',
    dateOfBirth = null,
    gender = '',
    presentAddress = '',
    permanentAddress = '',
    emergencyContact = {},
    department = '',
    departments = [],
    designation = '',
    designations = [],
    isItHelpdeskAgent,
    isHrHelpdeskAgent,
    branch = 'HQ-MAIN',
    employmentType = 'Full-Time',
    joiningDate = null,
    reportingManagerId = null,
    reportingManagerName = '',
    workLocation = 'Office',
    probationPeriodDays = 90,
    workSchedule = 'Mon-Fri (10:00 - 18:00)',
    weeklyOffs = [0, 6],
    deviceUserId = null,
    deviceId = null,
    status = 'active',
    shiftConfig = {},
    assignedRole = 'employee',
    loginEmail = '',
    username = '',
    initialPassword = '',
    createLoginAccount = false,
    sendActivationEmail = false,
  } = req.body;

  assertBranchAccess(req, branch);

  const cleanEmpInput = String(employeeId || '').trim();
  let finalEmployeeId = cleanEmpInput;
  if (!finalEmployeeId) {
    const total = await Employee.countDocuments();
    let seq = total + 1;
    do {
      finalEmployeeId = `KB-EMP-${String(seq).padStart(3, '0')}`;
      seq += 1;
    } while (await Employee.exists({ employeeId: finalEmployeeId }));
  }

  const existing = await Employee.findOne({ employeeId: finalEmployeeId });
  if (existing) {
    throw new ConflictError(`Employee with employeeId '${finalEmployeeId}' already exists`);
  }

  const resolvedDepartments = normalizeUniqueTags(department, departments);
  const resolvedDesignations = normalizeUniqueTags(designation, designations);
  const primaryDepartment = resolvedDepartments[0] || 'General';
  const primaryDesignation = resolvedDesignations[0] || 'Staff';
  const finalDepartments = resolvedDepartments.length ? resolvedDepartments : [primaryDepartment];
  const finalDesignations = resolvedDesignations.length ? resolvedDesignations : [primaryDesignation];
  const helpdeskFlag =
    typeof isItHelpdeskAgent === 'boolean'
      ? isItHelpdeskAgent
      : hasItHelpdeskRoleTags(finalDepartments, finalDesignations);
  const hrHelpdeskFlag =
    typeof isHrHelpdeskAgent === 'boolean'
      ? isHrHelpdeskAgent
      : hasHrHelpdeskRoleTags(finalDepartments, finalDesignations);

  // Ensure all Departments & Designations exist in master tables
  await syncMasterDepartmentsAndDesignations(finalDepartments, finalDesignations);

  const targetRole = normalizeRole(assignedRole);
  if ((targetRole === ROLES.SUPER_ADMIN || targetRole === ROLES.CEO || targetRole === ROLES.MANAGER) && req.user.role !== ROLES.SUPER_ADMIN) {
    throw new AuthorizationError('Only Super Admin can assign Super Admin, CEO, or Manager role');
  }
  if (targetRole === ROLES.HR && !isManagementRole(req.user.role)) {
    throw new AuthorizationError('Only Super Admin, CEO, or Manager can assign HR role');
  }

  const validatedRm = await resolveValidatedReportingManager({
    targetEmployeeId: finalEmployeeId,
    targetRole,
    reportingManagerId,
  });

  const employee = await Employee.create({
    employeeId: finalEmployeeId,
    employeeName: employeeName.trim(),
    personalEmail: String(personalEmail || '').toLowerCase().trim(),
    officialEmail: String(officialEmail || loginEmail || '').toLowerCase().trim(),
    mobileNumber: String(mobileNumber || '').trim(),
    dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
    gender: gender || '',
    presentAddress: String(presentAddress || '').trim(),
    permanentAddress: String(permanentAddress || '').trim(),
    emergencyContact,
    department: primaryDepartment,
    departments: finalDepartments,
    designation: primaryDesignation,
    designations: finalDesignations,
    isItHelpdeskAgent: helpdeskFlag,
    isHrHelpdeskAgent: hrHelpdeskFlag,
    branch: branch.trim(),
    employmentType,
    joiningDate: joiningDate ? new Date(joiningDate) : new Date(),
    reportingManagerId: validatedRm.reportingManagerId,
    reportingManagerName: validatedRm.reportingManagerName,
    workLocation,
    probationPeriodDays,
    workSchedule,
    weeklyOffs,
    deviceUserId: deviceUserId ? String(deviceUserId).trim() : null,
    assignedRole: targetRole,
    status,
    shiftConfig,
  });

  let mapping = null;
  if (deviceId && deviceUserId) {
    mapping = await EmployeeDeviceMapping.findOneAndUpdate(
      { deviceId: deviceId.trim(), deviceUserId: String(deviceUserId).trim(), isActive: true },
      {
        $set: {
          employeeId: employee.employeeId,
          employeeName: employee.employeeName,
          branchId: employee.branch,
          isActive: true,
        },
      },
      { upsert: true, new: true }
    );
  }

  // Optional / Onboarding Login Account creation
  let userAccount = null;
  let emailResult = null;
  let generatedCredentials = null;
  const shouldCreateLogin = Boolean(
    createLoginAccount || initialPassword || sendActivationEmail || loginEmail
  );

  if (shouldCreateLogin) {
    const effectiveLoginEmail =
      String(loginEmail || officialEmail || personalEmail || '').toLowerCase().trim() ||
      `${finalEmployeeId.toLowerCase()}@klubnikabytes.local`;

    const existingUser = await User.findOne({ email: effectiveLoginEmail });
    if (existingUser) {
      throw new ConflictError(`Login account with email '${effectiveLoginEmail}' already exists`);
    }

    const rawPass = initialPassword ? String(initialPassword) : generateReadablePassword();
    const passwordHash = await User.hashPassword(rawPass);
    const derivedUsername = username
      ? String(username).toLowerCase().trim()
      : finalEmployeeId.toLowerCase();

    let rawActivationToken = null;
    let activationTokenHash = null;
    let activationExpiresAt = null;
    if (sendActivationEmail) {
      rawActivationToken = crypto.randomBytes(32).toString('hex');
      activationTokenHash = hashToken(rawActivationToken);
      activationExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    }

    userAccount = await User.create({
      email: effectiveLoginEmail,
      username: derivedUsername,
      employeeId: employee.employeeId,
      passwordHash,
      issuedPasswordEncrypted:
        targetRole === ROLES.SUPER_ADMIN ? null : encryptText(rawPass, env.JWT_SECRET),
      name: employee.employeeName,
      role: targetRole,
      branchIds: [employee.branch],
      isActive: true,
      isActivated: true,
      activationTokenHash,
      activationExpiresAt,
      mustChangePassword: Boolean(!initialPassword),
    });

    employee.userId = userAccount._id;
    if (!employee.officialEmail) {
      employee.officialEmail = effectiveLoginEmail;
    }
    await employee.save();

    generatedCredentials = {
      employeeId: employee.employeeId,
      username: userAccount.username,
      email: userAccount.email,
      password: rawPass,
      designation: employee.designation,
      department: employee.department,
      role: targetRole,
    };

    if (rawActivationToken) {
      const link = `${env.APP_PUBLIC_URL}/activate-account?token=${rawActivationToken}`;
      emailResult = await sendMail({
        channel: 'APP_AUTH',
        to: effectiveLoginEmail,
        subject: `Welcome to Klubnika Bytes (KB) – Your KlubHRMS Login (${employee.employeeId})`,
        text: `Hello ${employee.employeeName},\n\nWelcome to Klubnika Bytes (KB)! Your KlubHRMS — a Klubnika Bytes (KB) product — account has been created.\nEmployee ID: ${employee.employeeId}\nUsername: ${userAccount.username}\nDesignation: ${employee.designation}\n\nActivate or change your password here:\n${link}`,
        html: `<p>Hello <strong>${employee.employeeName}</strong>,</p><p>Welcome to <strong>Klubnika Bytes (KB)</strong>! Your <strong>KlubHRMS — a Klubnika Bytes (KB) product</strong> account is ready.</p><p>Employee ID: <strong>${employee.employeeId}</strong><br/>Designation: <strong>${employee.designation}</strong></p><p><a href="${link}" style="display:inline-block;background:#E23A48;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;">Set New Password</a></p>`,
        relatedRecordId: employee.employeeId,
      });
    }
  }

  await ensureDefaultLeaveBalancesForEmployee(employee.employeeId);

  await recordAudit({
    req,
    action: 'EMPLOYEE_CREATED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    branchId: employee.branch,
    details: { hasLogin: Boolean(userAccount), deviceUserId: employee.deviceUserId, designation: employee.designation },
  });

  res.status(201).json({
    success: true,
    data: {
      employee: employee.toJSON(),
      mapping: mapping ? mapping.toJSON() : null,
      userAccount: userAccount ? userAccount.toJSON() : null,
      generatedCredentials,
      emailResult,
    },
  });
}

export async function listEmployees(req, res) {
  const filter = {};
  if (!isHrOrManagement(req.user.role)) {
    filter.employeeId = req.user.employeeId || '__NONE__';
  } else {
    const branchScope = resolveBranchScope(req, req.query.branch || null);
    if (branchScope) filter.branch = branchScope;
  }

  if (req.query.department) {
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ department: req.query.department }, { departments: req.query.department }],
    });
  }
  if (req.query.designation) {
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [{ designation: req.query.designation }, { designations: req.query.designation }],
    });
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) {
    const regex = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { employeeName: regex },
      { employeeId: regex },
      { deviceUserId: regex },
      { officialEmail: regex },
      { department: regex },
      { departments: regex },
      { designation: regex },
      { designations: regex },
    ];
  }

  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 25, 200);

  const [employees, total, mappings] = await Promise.all([
    Employee.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Employee.countDocuments(filter),
    EmployeeDeviceMapping.find({ isActive: true }).lean(),
  ]);

  const empIds = employees.map((e) => e.employeeId);
  const [linkedUsers, empPips] = await Promise.all([
    User.find({ employeeId: { $in: empIds } })
      .select('employeeId email username role isActive +issuedPasswordEncrypted')
      .lean(),
    PerformanceImprovementPlan.find({ employeeId: { $in: empIds } })
      .select('employeeId pipCode status endDate reasonCategory targetRole')
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const pipMap = new Map();
  for (const p of empPips) {
    if (!canHrViewerSeePipInManagementQueue(req.user, p) && req.user.employeeId !== p.employeeId) continue;
    const entry = pipMap.get(p.employeeId) || { count: 0, activePip: null };
    entry.count += 1;
    if (!entry.activePip && (p.status === 'ACTIVE' || p.status === 'EXTENDED')) {
      entry.activePip = {
        pipCode: p.pipCode,
        status: p.status,
        endDate: p.endDate,
        reasonCategory: p.reasonCategory,
      };
    }
    pipMap.set(p.employeeId, entry);
  }

  const userByEmp = new Map(
    linkedUsers.map((u) => [
      u.employeeId,
      {
        employeeId: u.employeeId,
        email: u.email,
        username: u.username,
        role: normalizeRole(u.role),
        isActive: u.isActive,
        hasSavedPassword: Boolean(u.issuedPasswordEncrypted),
      },
    ])
  );
  const mappingByEmp = new Map();
  for (const m of mappings) {
    const arr = mappingByEmp.get(m.employeeId) || [];
    arr.push(m);
    mappingByEmp.set(m.employeeId, arr);
  }

  const enriched = employees.map((emp) => {
    const pipInfo = pipMap.get(emp.employeeId) || { count: 0, activePip: null };
    return {
      ...emp,
      deviceMappings: mappingByEmp.get(emp.employeeId) || [],
      loginAccount: userByEmp.get(emp.employeeId) || null,
      activePip: pipInfo.activePip,
      pipCount: pipInfo.count,
    };
  });

  res.json({
    success: true,
    data: enriched,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
}

export async function getEmployee(req, res) {
  const employee = await findEmployeeByParam(req.params.id);
  assertEmployeeReadAccess(req, employee);

  const deviceMappings = await EmployeeDeviceMapping.find({
    employeeId: employee.employeeId,
    isActive: true,
  }).lean();

  res.json({
    success: true,
    data: {
      ...employee.toJSON(),
      deviceMappings,
    },
  });
}

export async function getEmployeeFullProfile(req, res) {
  const targetParam = req.params.id === 'me' ? req.user.employeeId : req.params.id;
  if (!targetParam) {
    throw new NotFoundError('No employee profile linked to this account');
  }
  const employee = await Employee.findOne(
    mongoose.isValidObjectId(targetParam)
      ? { $or: [{ _id: targetParam }, { employeeId: targetParam }] }
      : { employeeId: targetParam }
  ).select('+salaryProfile');

  if (!employee) throw new NotFoundError('Employee not found');
  assertEmployeeReadAccess(req, employee);

  const empId = employee.employeeId;
  const year = new Date().getFullYear();

  const actorRole = normalizeRole(req.user.role);
  const linkedTargetUser = await User.findOne({
    $or: [
      ...(employee.userId ? [{ _id: employee.userId }] : []),
      { employeeId: employee.employeeId },
    ],
  })
    .select('role')
    .lean();
  const targetRole = normalizeRole(linkedTargetUser?.role || employee.assignedRole || ROLES.EMPLOYEE);
  const restrictPayrollForHr =
    actorRole === ROLES.HR &&
    targetRole !== ROLES.EMPLOYEE &&
    employee.employeeId !== req.user.employeeId;

  const [
    deviceMappings,
    attendanceSummary,
    leaveBalances,
    leaveApplications,
    rawPayslips,
    documents,
    tickets,
    resignation,
    auditEvents,
  ] = await Promise.all([
    EmployeeDeviceMapping.find({ employeeId: empId, isActive: true }).lean(),
    getEmployeeAttendanceSummary({ employeeId: empId }),
    syncAndListLeaveBalances({ employeeIds: [empId], year }),
    LeaveApplication.find({ employeeId: empId }).sort({ createdAt: -1 }).limit(15).lean(),
    restrictPayrollForHr
      ? Promise.resolve([])
      : Payslip.find({ employeeId: empId }).sort({ year: -1, month: -1 }).limit(12).lean(),
    EmployeeDocument.find({
      employeeId: empId,
      ...(isHrOrManagement(req.user.role) ? {} : { visibleToEmployee: true }),
    })
      .sort({ createdAt: -1 })
      .lean(),
    ITTicket.find({ employeeId: empId }).sort({ createdAt: -1 }).limit(15).lean(),
    Resignation.findOne({ employeeId: empId }).sort({ createdAt: -1 }).lean(),
    AuditLog.find({ resourceId: empId }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);

  // Unified Employee Activity Timeline
  const timeline = [];
  if (employee.joiningDate || employee.createdAt) {
    timeline.push({
      type: 'JOINED',
      title: 'Joined Klubnika Bytes',
      details: `${employee.designation} (${employee.department})`,
      timestamp: employee.joiningDate || employee.createdAt,
    });
  }
  for (const l of leaveApplications) {
    timeline.push({
      type: 'LEAVE',
      title: `Leave ${l.status}: ${l.leaveTypeName}`,
      details: `${l.startDate} to ${l.endDate} (${l.totalDays} days)`,
      timestamp: l.reviewedAt || l.createdAt,
    });
  }
  const payslips = rawPayslips;
  for (const p of payslips) {
    timeline.push({
      type: 'PAYSLIP',
      title: `Payslip ${p.payslipNumber}`,
      details: `Net INR ${p.netSalary} (${p.month}/${p.year})`,
      timestamp: p.createdAt,
    });
  }
  for (const t of tickets) {
    timeline.push({
      type: 'IT_TICKET',
      title: `IT Ticket ${t.ticketNumber}: ${t.title}`,
      details: `Status: ${t.status} (${t.priority})`,
      timestamp: t.createdAt,
    });
  }
  if (resignation) {
    timeline.push({
      type: 'RESIGNATION',
      title: `Resignation (${resignation.stage})`,
      details: `Proposed LWD: ${resignation.proposedLastWorkingDay}`,
      timestamp: resignation.createdAt,
    });
  }
  for (const a of auditEvents) {
    timeline.push({
      type: 'AUDIT',
      title: a.action,
      details: a.actorEmail ? `By ${a.actorEmail}` : '',
      timestamp: a.createdAt,
    });
  }
  timeline.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const profileObj = employee.toJSON();
  if (restrictPayrollForHr) {
    delete profileObj.salaryProfile;
  }
  // Salary structure is visible to HR/Management and the owning employee (read-only for employee)
  res.json({
    success: true,
    data: {
      employee: profileObj,
      deviceMappings,
      attendanceSummary,
      leaveBalances,
      leaveApplications,
      payslips,
      documents,
      tickets,
      resignation,
      timeline: timeline.slice(0, 30),
    },
  });
}

export async function updateEmployee(req, res) {
  const targetParam = req.params.id === 'me' ? req.user.employeeId : req.params.id;
  const employee = await findEmployeeByParam(targetParam);
  assertEmployeeReadAccess(req, employee);

  const updates = req.body;
  const isPrivileged = isHrOrManagement(req.user.role);

  if (!isPrivileged) {
    // Employees may ONLY edit permitted personal fields
    const selfAllowed = ['personalEmail', 'mobileNumber', 'presentAddress', 'permanentAddress', 'emergencyContact', 'gender'];
    for (const key of selfAllowed) {
      if (updates[key] !== undefined) {
        employee[key] = updates[key];
      }
    }
    await employee.save();
    await recordAudit({
      req,
      action: 'EMPLOYEE_SELF_PROFILE_UPDATED',
      resourceType: 'Employee',
      resourceId: employee.employeeId,
      branchId: employee.branch,
    });
    return res.json({ success: true, data: employee.toJSON() });
  }

  if (updates.branch) {
    assertBranchAccess(req, updates.branch);
  }

  const allowed = [
    'employeeName',
    'personalEmail',
    'officialEmail',
    'mobileNumber',
    'dateOfBirth',
    'gender',
    'presentAddress',
    'permanentAddress',
    'emergencyContact',
    'branch',
    'employmentType',
    'joiningDate',
    'reportingManagerId',
    'reportingManagerName',
    'workLocation',
    'probationPeriodDays',
    'workSchedule',
    'weeklyOffs',
    'deviceUserId',
    'status',
  ];

  if (updates.reportingManagerId !== undefined) {
    const effectiveTargetRole = normalizeRole(
      updates.assignedRole || employee.assignedRole || ROLES.EMPLOYEE
    );
    const validatedRm = await resolveValidatedReportingManager({
      targetEmployeeId: employee.employeeId,
      targetRole: effectiveTargetRole,
      reportingManagerId: updates.reportingManagerId,
    });
    employee.reportingManagerId = validatedRm.reportingManagerId;
    employee.reportingManagerName = validatedRm.reportingManagerName;
  }

  for (const key of allowed) {
    if (key === 'reportingManagerId' || key === 'reportingManagerName') continue;
    if (updates[key] !== undefined) {
      employee[key] = updates[key];
    }
  }

  if (
    updates.department !== undefined ||
    updates.departments !== undefined ||
    updates.designation !== undefined ||
    updates.designations !== undefined
  ) {
    const nextDepts =
      updates.departments !== undefined
        ? normalizeUniqueTags(updates.department || '', updates.departments)
        : updates.department !== undefined
          ? normalizeUniqueTags(updates.department, [
              updates.department,
              ...(employee.departments || []).filter((d) => d !== employee.department),
            ])
          : normalizeUniqueTags(employee.department, employee.departments);

    const nextDesigs =
      updates.designations !== undefined
        ? normalizeUniqueTags(updates.designation || '', updates.designations)
        : updates.designation !== undefined
          ? normalizeUniqueTags(updates.designation, [
              updates.designation,
              ...(employee.designations || []).filter((d) => d !== employee.designation),
            ])
          : normalizeUniqueTags(employee.designation, employee.designations);

    const finalDepts = nextDepts.length ? nextDepts : ['General'];
    const finalDesigs = nextDesigs.length ? nextDesigs : ['Staff'];

    employee.departments = finalDepts;
    employee.department = finalDepts[0];
    employee.designations = finalDesigs;
    employee.designation = finalDesigs[0];

    await syncMasterDepartmentsAndDesignations(finalDepts, finalDesigs);
  }

  if (updates.isItHelpdeskAgent !== undefined) {
    employee.isItHelpdeskAgent = Boolean(updates.isItHelpdeskAgent);
  } else if (
    updates.department !== undefined ||
    updates.departments !== undefined ||
    updates.designation !== undefined ||
    updates.designations !== undefined
  ) {
    employee.isItHelpdeskAgent = hasItHelpdeskRoleTags(employee.departments, employee.designations);
  }
  if (updates.isHrHelpdeskAgent !== undefined) {
    employee.isHrHelpdeskAgent = Boolean(updates.isHrHelpdeskAgent);
  } else if (
    updates.department !== undefined ||
    updates.departments !== undefined ||
    updates.designation !== undefined ||
    updates.designations !== undefined
  ) {
    employee.isHrHelpdeskAgent = hasHrHelpdeskRoleTags(employee.departments, employee.designations);
  }
  if (updates.shiftConfig && typeof updates.shiftConfig === 'object') {
    employee.shiftConfig = {
      ...(employee.shiftConfig?.toObject?.() || employee.shiftConfig || {}),
      ...updates.shiftConfig,
    };
  }
  if (updates.salaryProfile && typeof updates.salaryProfile === 'object') {
    const existingWithSalary = await Employee.findById(employee._id).select('+salaryProfile');
    employee.salaryProfile = {
      ...(existingWithSalary?.salaryProfile?.toObject?.() || {}),
      ...updates.salaryProfile,
    };
  }

  if (updates.assignedRole !== undefined) {
    const actorRole = normalizeRole(req.user.role);
    const nextRole = normalizeRole(updates.assignedRole);
    const currentTargetRole = normalizeRole(employee.assignedRole || ROLES.EMPLOYEE);
    if (nextRole !== currentTargetRole) {
      if (
        (nextRole === ROLES.SUPER_ADMIN || nextRole === ROLES.CEO || nextRole === ROLES.MANAGER ||
         currentTargetRole === ROLES.SUPER_ADMIN || currentTargetRole === ROLES.CEO || currentTargetRole === ROLES.MANAGER) &&
        actorRole !== ROLES.SUPER_ADMIN
      ) {
        throw new AuthorizationError('Only Super Admin can assign or change CEO, Manager, or Super Admin roles');
      }
      if (nextRole === ROLES.HR && !isManagementRole(actorRole)) {
        throw new AuthorizationError('Only CEO, Manager, or Super Admin can assign HR role');
      }
      employee.assignedRole = nextRole;
      if (employee.userId) {
        await User.updateOne(
          { _id: employee.userId },
          { $set: { role: nextRole }, $inc: { tokenVersion: 1 } }
        );
      }
    }
  }

  await employee.save();

  if (updates.employeeName !== undefined) {
    await syncEmployeeDisplayName(employee.employeeId, employee.employeeName);
  }

  await EmployeeDeviceMapping.updateMany(
    { employeeId: employee.employeeId, isActive: true },
    { $set: { employeeName: employee.employeeName, branchId: employee.branch } }
  );

  await recordAudit({
    req,
    action: 'EMPLOYEE_UPDATED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    branchId: employee.branch,
  });

  return res.json({
    success: true,
    data: employee.toJSON(),
  });
}

export async function setupEmployeeLogin(req, res) {
  const employee = await findEmployeeByParam(req.params.id);
  assertBranchAccess(req, employee.branch);

  const actorRole = normalizeRole(req.user.role);
  const requestedRole = normalizeRole(req.body.role || employee.assignedRole || 'employee');

  if (
    (requestedRole === ROLES.SUPER_ADMIN || requestedRole === ROLES.CEO || requestedRole === ROLES.MANAGER) &&
    actorRole !== ROLES.SUPER_ADMIN
  ) {
    throw new AuthorizationError('Only Super Admin can configure login access for CEO, Manager, or Super Admin');
  }
  if (requestedRole === ROLES.HR && !isManagementRole(actorRole)) {
    throw new AuthorizationError('Only CEO, Manager, or Super Admin can configure login access for HR');
  }

  let existingUser = null;
  if (employee.userId) {
    existingUser = await User.findById(employee.userId);
  }
  if (!existingUser) {
    existingUser = await User.findOne({ employeeId: employee.employeeId });
  }

  if (existingUser) {
    const existingTargetRole = normalizeRole(existingUser.role);
    if (
      (existingTargetRole === ROLES.SUPER_ADMIN ||
        existingTargetRole === ROLES.CEO ||
        existingTargetRole === ROLES.MANAGER) &&
      actorRole !== ROLES.SUPER_ADMIN
    ) {
      throw new AuthorizationError('Only Super Admin can modify CEO, Manager, or Super Admin credentials');
    }
    if (existingTargetRole === ROLES.HR && !isManagementRole(actorRole)) {
      throw new AuthorizationError('HR cannot modify another HR or management account password');
    }
  }

  const finalEmail =
    String(req.body.email || employee.officialEmail || existingUser?.email || '').toLowerCase().trim() ||
    `${employee.employeeId.toLowerCase()}@klubnikabytes.local`;
  const finalUsername =
    String(req.body.username || existingUser?.username || employee.employeeId).toLowerCase().trim();

  const emailConflict = await User.findOne({
    email: finalEmail,
    ...(existingUser ? { _id: { $ne: existingUser._id } } : {}),
  }).lean();
  if (emailConflict) {
    throw new ConflictError(`Email '${finalEmail}' is already assigned to another login account`);
  }

  const rawPassword = req.body.password ? String(req.body.password).trim() : generateReadablePassword();
  if (rawPassword.length < 8) {
    throw new ValidationError('Password must be at least 8 characters');
  }
  const passwordHash = await User.hashPassword(rawPassword);
  const issuedPasswordEncrypted =
    requestedRole === ROLES.SUPER_ADMIN ? null : encryptText(rawPassword, env.JWT_SECRET);

  let userAccount;
  if (existingUser) {
    existingUser.email = finalEmail;
    existingUser.username = finalUsername;
    existingUser.employeeId = employee.employeeId;
    existingUser.name = employee.employeeName;
    existingUser.role = requestedRole;
    existingUser.passwordHash = passwordHash;
    existingUser.issuedPasswordEncrypted = issuedPasswordEncrypted;
    existingUser.isActive = true;
    existingUser.isActivated = true;
    existingUser.mustChangePassword = false;
    existingUser.tokenVersion = (existingUser.tokenVersion || 0) + 1;
    await existingUser.save();
    userAccount = existingUser;
  } else {
    userAccount = await User.create({
      email: finalEmail,
      username: finalUsername,
      employeeId: employee.employeeId,
      name: employee.employeeName,
      role: requestedRole,
      passwordHash,
      issuedPasswordEncrypted,
      branchIds: [employee.branch || 'ALL'],
      isActive: true,
      isActivated: true,
      mustChangePassword: false,
    });
  }

  employee.userId = userAccount._id;
  employee.officialEmail = finalEmail;
  employee.assignedRole = requestedRole;
  await employee.save();

  await ensureDefaultLeaveBalancesForEmployee(employee.employeeId);

  await recordAudit({
    req,
    action: 'EMPLOYEE_LOGIN_CONFIGURED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    branchId: employee.branch,
    details: { email: finalEmail, role: requestedRole, resetExisting: Boolean(existingUser) },
  });

  res.json({
    success: true,
    data: {
      employee: employee.toJSON(),
      userAccount: userAccount.toJSON(),
      generatedCredentials: {
        employeeId: employee.employeeId,
        username: userAccount.username,
        email: userAccount.email,
        password: rawPassword,
        designation: employee.designation,
        department: employee.department,
        role: requestedRole,
      },
    },
  });
}

export async function getEmployeeLoginCredentials(req, res) {
  const employee = await findEmployeeByParam(req.params.id);
  assertBranchAccess(req, employee.branch);

  const actorRole = normalizeRole(req.user.role);
  let user = null;
  if (employee.userId) {
    user = await User.findById(employee.userId).select('+issuedPasswordEncrypted');
  }
  if (!user) {
    user = await User.findOne({ employeeId: employee.employeeId }).select('+issuedPasswordEncrypted');
  }
  if (!user) {
    throw new NotFoundError('Login account has not been set up for this employee yet');
  }

  const targetRole = normalizeRole(user.role);
  if (targetRole === ROLES.SUPER_ADMIN) {
    throw new AuthorizationError('Super Admin credentials cannot be viewed');
  }
  if ((targetRole === ROLES.CEO || targetRole === ROLES.MANAGER) && actorRole !== ROLES.SUPER_ADMIN) {
    throw new AuthorizationError('Only Super Admin can view CEO or Manager login credentials');
  }
  if (targetRole === ROLES.HR && !isManagementRole(actorRole)) {
    throw new AuthorizationError('HR cannot view another HR or management account password');
  }

  const savedPassword = user.issuedPasswordEncrypted
    ? decryptText(user.issuedPasswordEncrypted, env.JWT_SECRET)
    : null;

  await recordAudit({
    req,
    action: 'EMPLOYEE_CREDENTIALS_VIEWED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    branchId: employee.branch,
    details: { targetRole, hasSavedPassword: Boolean(savedPassword) },
  });

  res.json({
    success: true,
    data: {
      employeeId: employee.employeeId,
      name: employee.employeeName,
      username: user.username,
      email: user.email,
      role: targetRole,
      designation: employee.designation,
      department: employee.department,
      hasSavedPassword: Boolean(savedPassword),
      password: savedPassword,
    },
  });
}

export async function uploadProfilePhoto(req, res) {
  const targetParam = req.params.id === 'me' ? req.user.employeeId : req.params.id;
  const employee = await findEmployeeByParam(targetParam);
  assertEmployeeReadAccess(req, employee);

  if (!req.file) {
    throw new ValidationError('Profile photo file is required');
  }

  employee.profilePhotoStorageKey = path.join('photos', req.file.filename);
  await employee.save();

  res.json({
    success: true,
    data: { employeeId: employee.employeeId, hasPhoto: true },
  });
}

export async function getProfilePhoto(req, res) {
  const employee = await findEmployeeByParam(req.params.id);
  if (!employee.profilePhotoStorageKey) {
    throw new NotFoundError('No profile photo uploaded');
  }
  const fullPath = resolveSafePrivatePath(employee.profilePhotoStorageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Profile photo file missing');
  }
  res.sendFile(fullPath);
}

export async function deleteEmployee(req, res) {
  const employee = await findEmployeeByParam(req.params.id);
  assertBranchAccess(req, employee.branch);

  const mode = req.query.mode === 'hard' ? 'hard' : 'deactivate';

  if (mode === 'hard') {
    await EmployeeDeviceMapping.deleteMany({ employeeId: employee.employeeId });
    await Employee.deleteOne({ _id: employee._id });
  } else {
    employee.status = 'inactive';
    await employee.save();
    await EmployeeDeviceMapping.updateMany(
      { employeeId: employee.employeeId },
      { $set: { isActive: false } }
    );
    if (employee.userId) {
      await User.updateOne(
        { _id: employee.userId },
        { $set: { isActive: false }, $inc: { tokenVersion: 1 } }
      );
    }
  }

  await recordAudit({
    req,
    action: mode === 'hard' ? 'EMPLOYEE_DELETED' : 'EMPLOYEE_DEACTIVATED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    branchId: employee.branch,
  });

  res.json({
    success: true,
    message: mode === 'hard' ? 'Employee permanently deleted' : 'Employee deactivated',
  });
}

// Organization Master Data: Departments, Designations, Shifts
export async function listOrgMetadata(_req, res) {
  const [departments, designations, shifts] = await Promise.all([
    Department.find({ isActive: true }).sort({ name: 1 }).lean(),
    Designation.find({ isActive: true }).sort({ level: -1, title: 1 }).lean(),
    Shift.find({ isActive: true }).sort({ name: 1 }).lean(),
  ]);
  res.json({
    success: true,
    data: { departments, designations, shifts },
  });
}

function escapeOrgRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function createDepartment(req, res) {
  const cleanName = String(req.body.name || '').trim();
  if (!cleanName) throw new ValidationError('Department name is required');
  const existing = await Department.findOne({ name: new RegExp(`^${escapeOrgRegex(cleanName)}$`, 'i') });
  if (existing) throw new ConflictError(`Department '${existing.name}' already exists`);

  const { code = '', description = '' } = req.body;
  const dept = await Department.create({ name: cleanName, code: code.trim(), description: description.trim() });
  res.status(201).json({ success: true, data: dept });
}

export async function updateDepartment(req, res) {
  const dept = await Department.findById(req.params.id);
  if (!dept) throw new NotFoundError('Department not found');

  const oldName = dept.name;
  const nextName = req.body.name !== undefined ? String(req.body.name).trim() : oldName;
  if (!nextName) throw new ValidationError('Department name is required');

  if (nextName.toLowerCase() !== oldName.toLowerCase()) {
    const duplicate = await Department.findOne({
      _id: { $ne: dept._id },
      name: new RegExp(`^${escapeOrgRegex(nextName)}$`, 'i'),
    });
    if (duplicate) throw new ConflictError(`Department '${duplicate.name}' already exists`);
  }

  dept.name = nextName;
  if (req.body.code !== undefined) dept.code = String(req.body.code || '').trim().toUpperCase();
  if (req.body.description !== undefined) dept.description = String(req.body.description || '').trim();
  await dept.save();

  if (nextName !== oldName) {
    const affectedEmployees = await Employee.find({
      $or: [{ department: oldName }, { departments: oldName }],
    });
    for (const emp of affectedEmployees) {
      const updated = normalizeUniqueTags(
        '',
        normalizeUniqueTags(emp.department, emp.departments).map((d) => (d === oldName ? nextName : d))
      );
      emp.departments = updated.length ? updated : [nextName];
      emp.department = emp.departments[0];
      emp.isItHelpdeskAgent = Boolean(emp.isItHelpdeskAgent || hasItHelpdeskRoleTags(emp.departments, emp.designations));
      emp.isHrHelpdeskAgent = Boolean(emp.isHrHelpdeskAgent || hasHrHelpdeskRoleTags(emp.departments, emp.designations));
      await emp.save();
    }
    await Designation.updateMany({ department: oldName }, { $set: { department: nextName } });
  }

  await recordAudit({
    req,
    action: 'DEPARTMENT_UPDATED',
    resourceType: 'Department',
    resourceId: String(dept._id),
    details: { oldName, newName: dept.name },
  });

  res.json({ success: true, data: dept });
}

export async function deleteDepartment(req, res) {
  const dept = await Department.findByIdAndDelete(req.params.id);
  if (!dept) throw new NotFoundError('Department not found');

  const deletedName = dept.name;
  const affectedEmployees = await Employee.find({
    $or: [{ department: deletedName }, { departments: deletedName }],
  });
  for (const emp of affectedEmployees) {
    const remaining = normalizeUniqueTags(emp.department, emp.departments).filter((d) => d !== deletedName);
    emp.departments = remaining.length ? remaining : ['General'];
    emp.department = emp.departments[0];
    emp.isItHelpdeskAgent = hasItHelpdeskRoleTags(emp.departments, emp.designations);
    emp.isHrHelpdeskAgent = hasHrHelpdeskRoleTags(emp.departments, emp.designations);
    await emp.save();
  }

  await recordAudit({
    req,
    action: 'DEPARTMENT_DELETED',
    resourceType: 'Department',
    resourceId: String(dept._id),
    details: { deletedName },
  });

  res.json({ success: true, message: `Department '${deletedName}' deleted` });
}

export async function createDesignation(req, res) {
  const cleanTitle = String(req.body.title || '').trim();
  if (!cleanTitle) throw new ValidationError('Designation title is required');
  const existing = await Designation.findOne({ title: new RegExp(`^${escapeOrgRegex(cleanTitle)}$`, 'i') });
  if (existing) throw new ConflictError(`Designation '${existing.title}' already exists`);

  const { department = '', level = 1, description = '' } = req.body;
  const desig = await Designation.create({ title: cleanTitle, department, level, description });
  res.status(201).json({ success: true, data: desig });
}

export async function updateDesignation(req, res) {
  const desig = await Designation.findById(req.params.id);
  if (!desig) throw new NotFoundError('Designation not found');

  const oldTitle = desig.title;
  const nextTitle = req.body.title !== undefined ? String(req.body.title).trim() : oldTitle;
  if (!nextTitle) throw new ValidationError('Designation title is required');

  if (nextTitle.toLowerCase() !== oldTitle.toLowerCase()) {
    const duplicate = await Designation.findOne({
      _id: { $ne: desig._id },
      title: new RegExp(`^${escapeOrgRegex(nextTitle)}$`, 'i'),
    });
    if (duplicate) throw new ConflictError(`Designation '${duplicate.title}' already exists`);
  }

  desig.title = nextTitle;
  if (req.body.department !== undefined) desig.department = String(req.body.department || '').trim();
  if (req.body.level !== undefined) desig.level = Number(req.body.level) || 1;
  if (req.body.description !== undefined) desig.description = String(req.body.description || '').trim();
  await desig.save();

  if (nextTitle !== oldTitle) {
    const affectedEmployees = await Employee.find({
      $or: [{ designation: oldTitle }, { designations: oldTitle }],
    });
    for (const emp of affectedEmployees) {
      const updated = normalizeUniqueTags(
        '',
        normalizeUniqueTags(emp.designation, emp.designations).map((t) => (t === oldTitle ? nextTitle : t))
      );
      emp.designations = updated.length ? updated : [nextTitle];
      emp.designation = emp.designations[0];
      emp.isItHelpdeskAgent = Boolean(emp.isItHelpdeskAgent || hasItHelpdeskRoleTags(emp.departments, emp.designations));
      emp.isHrHelpdeskAgent = Boolean(emp.isHrHelpdeskAgent || hasHrHelpdeskRoleTags(emp.departments, emp.designations));
      await emp.save();
    }
  }

  await recordAudit({
    req,
    action: 'DESIGNATION_UPDATED',
    resourceType: 'Designation',
    resourceId: String(desig._id),
    details: { oldTitle, newTitle: desig.title },
  });

  res.json({ success: true, data: desig });
}

export async function deleteDesignation(req, res) {
  const desig = await Designation.findByIdAndDelete(req.params.id);
  if (!desig) throw new NotFoundError('Designation not found');

  const deletedTitle = desig.title;
  const affectedEmployees = await Employee.find({
    $or: [{ designation: deletedTitle }, { designations: deletedTitle }],
  });
  for (const emp of affectedEmployees) {
    const remaining = normalizeUniqueTags(emp.designation, emp.designations).filter((t) => t !== deletedTitle);
    emp.designations = remaining.length ? remaining : ['Staff'];
    emp.designation = emp.designations[0];
    emp.isItHelpdeskAgent = hasItHelpdeskRoleTags(emp.departments, emp.designations);
    emp.isHrHelpdeskAgent = hasHrHelpdeskRoleTags(emp.departments, emp.designations);
    await emp.save();
  }

  await recordAudit({
    req,
    action: 'DESIGNATION_DELETED',
    resourceType: 'Designation',
    resourceId: String(desig._id),
    details: { deletedTitle },
  });

  res.json({ success: true, message: `Designation '${deletedTitle}' deleted` });
}

export async function createShift(req, res) {
  const { name, startTime = '10:00', endTime = '18:00', graceMinutes = 15, weeklyOffs = [0, 6] } = req.body;
  const shift = await Shift.create({ name: name.trim(), startTime, endTime, graceMinutes, weeklyOffs });
  res.status(201).json({ success: true, data: shift });
}
