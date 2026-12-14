import fs from 'fs';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import CalendarEvent from '../models/CalendarEvent.js';
import CompOffClaim from '../models/CompOffClaim.js';
import ReimbursementClaim from '../models/ReimbursementClaim.js';
import Payroll from '../models/Payroll.js';
import Payslip from '../models/Payslip.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveType from '../models/LeaveType.js';
import CompanySetting from '../models/CompanySetting.js';
import env from '../config/env.js';
import { dayjs } from '../utils/timezone.js';
import { expireStaleCompOffs, round2 } from '../utils/compOffHelper.js';
import { markOverdueReimbursements, roundMoney } from '../utils/reimbursementHelper.js';
import { ROLES, isHrOrManagement, isManagementRole, normalizeRole } from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { getMonthLabel, savePayslipPdf } from '../services/payslipPdfService.js';
import { sendMail } from '../services/emailService.js';
import { notifyUserByEmployeeId } from '../services/notificationService.js';

function resolveEffectiveTargetRole(employee, linkedUser = null) {
  const rank = { super_admin: 5, ceo: 4, manager: 3, hr: 2, employee: 1 };
  const empRole = normalizeRole(employee?.assignedRole || ROLES.EMPLOYEE);
  const usrRole = linkedUser ? normalizeRole(linkedUser.role || ROLES.EMPLOYEE) : empRole;
  return (rank[usrRole] || 1) >= (rank[empRole] || 1) ? usrRole : empRole;
}

function canActorManagePayroll(actor, employee, effectiveTargetRole) {
  const actorRole = normalizeRole(actor.role);
  if (actorRole === ROLES.SUPER_ADMIN) return true;
  if (isManagementRole(actorRole)) {
    return effectiveTargetRole !== ROLES.SUPER_ADMIN;
  }
  if (actorRole === ROLES.HR) {
    const isSelf = Boolean(actor.employeeId && employee?.employeeId === actor.employeeId);
    // HR can view/download her own payslips once approved by leadership,
    // but cannot edit her own salary profile or generate/modify her own payslip (HRM-06).
    return !isSelf && effectiveTargetRole === ROLES.EMPLOYEE;
  }
  return false;
}

async function getEffectiveRoleForEmployee(employee) {
  const linkedUser = await User.findOne({
    $or: [
      ...(employee.userId ? [{ _id: employee.userId }] : []),
      { employeeId: employee.employeeId },
    ],
  })
    .select('role')
    .lean();
  return resolveEffectiveTargetRole(employee, linkedUser);
}

async function assertCanManageEmployeePayroll(actor, employee) {
  const effectiveTargetRole = await getEffectiveRoleForEmployee(employee);
  if (!canActorManagePayroll(actor, employee, effectiveTargetRole)) {
    throw new AuthorizationError(
      'HR can only manage payslips and salary profiles for herself and staff employees (not CEO or Manager).'
    );
  }
  return effectiveTargetRole;
}

async function getRestrictedEmployeeIdsForHr(actorEmployeeId) {
  const [privilegedEmps, privilegedUsers] = await Promise.all([
    Employee.find({
      assignedRole: { $in: ['super_admin', 'ceo', 'manager', 'hr', 'admin'] },
    })
      .select('employeeId')
      .lean(),
    User.find({
      role: { $in: ['super_admin', 'ceo', 'manager', 'hr', 'admin'] },
      employeeId: { $ne: null },
    })
      .select('employeeId')
      .lean(),
  ]);

  const restricted = new Set([
    ...privilegedEmps.map((e) => e.employeeId),
    ...privilegedUsers.map((u) => u.employeeId),
  ]);
  if (actorEmployeeId) restricted.delete(actorEmployeeId);
  return Array.from(restricted);
}

async function computeMonthlyAttendanceForPayroll(employee, month, year) {
  const m = Number(month);
  const y = Number(year);
  const monthPrefix = `${y}-${String(m).padStart(2, '0')}`;
  const firstDay = dayjs(`${monthPrefix}-01`);
  const daysInMonth = firstDay.daysInMonth();
  const monthStart = `${monthPrefix}-01`;
  const monthEnd = `${monthPrefix}-${String(daysInMonth).padStart(2, '0')}`;

  const empWeeklyOffs =
    Array.isArray(employee.weeklyOffs) && employee.weeklyOffs.length ? employee.weeklyOffs : [0, 6];
  const offSet = new Set(empWeeklyOffs);

  let weekendDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = dayjs(`${monthPrefix}-${String(d).padStart(2, '0')}`).day();
    if (offSet.has(dow)) weekendDays += 1;
  }
  const payableDays = Math.max(0, daysInMonth - weekendDays);

  const txMatch = [{ employeeId: employee.employeeId }];
  if (employee.deviceUserId) {
    txMatch.push({ deviceUserId: String(employee.deviceUserId) });
  }

  // Ensure any lapsed approved Comp-Offs / overdue reimbursements are transitioned before reading payroll metrics
  await Promise.all([
    expireStaleCompOffs({ employeeId: employee.employeeId }),
    markOverdueReimbursements({ employeeId: employee.employeeId }),
  ]);

  const [transactions, holidayEvents, adjustedClaims, reimbClaims, approvedLeaves, leaveTypes] = await Promise.all([
    AttendanceTransaction.find({
      $or: txMatch,
      punchDate: { $regex: `^${monthPrefix}` },
      isTestData: false,
    })
      .select('punchDate')
      .lean(),
    CalendarEvent.find({
      eventType: 'HOLIDAY',
      startDate: { $lte: monthEnd },
      endDate: { $gte: monthStart },
    })
      .select('startDate endDate')
      .lean(),
    CompOffClaim.find({
      employeeId: employee.employeeId,
      status: { $in: ['Approved', 'Used', 'Expired'] },
      'adjustments.adjustmentDate': { $regex: `^${monthPrefix}` },
    })
      .select('claimCode adjustments')
      .lean(),
    ReimbursementClaim.find({
      employeeId: employee.employeeId,
      approvalYear: y,
      approvalMonth: m,
      status: { $in: ['Approved', 'Paid', 'Overdue'] },
      separatePaymentRequired: false,
    })
      .select('claimCode category expenseDate approvedAmount status includedInPayrollId')
      .lean(),
    LeaveApplication.find({
      employeeId: employee.employeeId,
      status: 'APPROVED',
      startDate: { $lte: monthEnd },
      endDate: { $gte: monthStart },
    })
      .select('leaveTypeCode startDate endDate dayMode')
      .lean(),
    LeaveType.find().select('code isPaid').lean(),
  ]);

  const leavePaidMap = new Map(leaveTypes.map((t) => [String(t.code).toUpperCase(), Boolean(t.isPaid)]));
  const paidLeaveByDate = new Map();
  const explicitLwpByDate = new Map();
  for (const lv of approvedLeaves) {
    const isPaid = leavePaidMap.get(String(lv.leaveTypeCode || '').toUpperCase()) ?? (lv.leaveTypeCode !== 'LWP');
    const unit = lv.dayMode === 'HALF_DAY' ? 0.5 : 1;
    let cur = dayjs(lv.startDate < monthStart ? monthStart : lv.startDate);
    const end = dayjs(lv.endDate > monthEnd ? monthEnd : lv.endDate);
    while (cur.isBefore(end) || cur.isSame(end, 'day')) {
      const ds = cur.format('YYYY-MM-DD');
      if (isPaid) {
        paidLeaveByDate.set(ds, Math.min(1, round2((paidLeaveByDate.get(ds) || 0) + unit)));
      } else {
        explicitLwpByDate.set(ds, Math.min(1, round2((explicitLwpByDate.get(ds) || 0) + unit)));
      }
      cur = cur.add(1, 'day');
    }
  }

  const compOffCreditByDate = new Map();
  let compOffUsedDays = 0;
  const compOffAdjustedDates = [];
  for (const claim of adjustedClaims) {
    for (const adj of claim.adjustments || []) {
      if (String(adj.adjustmentDate || '').startsWith(monthPrefix)) {
        const usedVal = Math.max(0, Number(adj.daysUsed || 0));
        const prev = compOffCreditByDate.get(adj.adjustmentDate) || 0;
        compOffCreditByDate.set(adj.adjustmentDate, Math.min(1, round2(prev + usedVal)));
        compOffUsedDays = round2(compOffUsedDays + usedVal);
        compOffAdjustedDates.push({
          claimCode: claim.claimCode,
          date: adj.adjustmentDate,
          daysUsed: usedVal,
          targetType: adj.targetType,
        });
      }
    }
  }

  const punchedDates = new Set(transactions.map((t) => t.punchDate));
  const holidayDates = new Set();
  for (const ev of holidayEvents) {
    let cur = dayjs(ev.startDate < monthStart ? monthStart : ev.startDate);
    const end = dayjs(ev.endDate > monthEnd ? monthEnd : ev.endDate);
    while (cur.isBefore(end) || cur.isSame(end, 'day')) {
      holidayDates.add(cur.format('YYYY-MM-DD'));
      cur = cur.add(1, 'day');
    }
  }

  const now = dayjs().tz(env.TIMEZONE);
  let cutoffDay = daysInMonth;
  if (y > now.year() || (y === now.year() && m > now.month() + 1)) {
    cutoffDay = 0;
  } else if (y === now.year() && m === now.month() + 1) {
    cutoffDay = now.date();
  }

  const joiningDateStr = employee.joiningDate
    ? dayjs(employee.joiningDate).tz(env.TIMEZONE).format('YYYY-MM-DD')
    : null;

  let leavesTaken = 0;
  let lopDays = 0;
  let elapsedWeekdays = 0;
  for (let d = 1; d <= cutoffDay; d++) {
    const dateStr = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    if (joiningDateStr && dateStr < joiningDateStr) continue;
    const dow = dayjs(dateStr).day();
    if (offSet.has(dow) || holidayDates.has(dateStr)) continue;
    elapsedWeekdays += 1;

    const compOffCover = Math.min(1, compOffCreditByDate.get(dateStr) || 0);
    const paidCover = Math.min(1, paidLeaveByDate.get(dateStr) || 0);
    const explicitLwp = Math.min(1, explicitLwpByDate.get(dateStr) || 0);
    const hasPunch = punchedDates.has(dateStr);

    if (explicitLwp > 0 && !hasPunch) {
      const effectiveLwp = Math.max(0, round2(explicitLwp - compOffCover));
      leavesTaken = round2(leavesTaken + effectiveLwp);
      lopDays = round2(lopDays + effectiveLwp);
    } else if (!hasPunch) {
      // Uncovered absence (after Comp-Off and approved Paid Leave) counts as unpaid LOP (HRM-04)
      const totalCover = Math.min(1, round2(compOffCover + paidCover));
      const uncoveredAbsent = Math.max(0, round2(1 - totalCover));
      const dayLeave = round2(paidCover + uncoveredAbsent);
      leavesTaken = round2(leavesTaken + dayLeave);
      lopDays = round2(lopDays + uncoveredAbsent);
    } else if (paidCover > 0) {
      leavesTaken = round2(leavesTaken + paidCover);
    }
  }

  const pendingPayrollReimbursements = reimbClaims.filter((r) => r.status === 'Approved');
  const reimbursementTotal = roundMoney(
    pendingPayrollReimbursements.reduce((acc, r) => acc + Number(r.approvedAmount || 0), 0)
  );
  const reimbursementSummaryClaims = pendingPayrollReimbursements.map((r) => ({
    claimCode: r.claimCode,
    category: r.category,
    expenseDate: r.expenseDate,
    approvedAmount: r.approvedAmount,
  }));

  return {
    employeeId: employee.employeeId,
    month: m,
    year: y,
    daysInMonth,
    weekendDays,
    payableDays,
    elapsedWeekdays,
    presentDays: punchedDates.size,
    holidayDays: holidayDates.size,
    compOffUsedDays,
    compOffAdjustedDates,
    reimbursementTotal,
    reimbursementClaims: reimbursementSummaryClaims,
    leavesTaken,
    lopDays,
  };
}

export async function getPayrollAttendanceMetrics(req, res) {
  const employeeId = String(req.query.employeeId || '').trim();
  const month = Number(req.query.month) || dayjs().tz(env.TIMEZONE).month() + 1;
  const year = Number(req.query.year) || dayjs().tz(env.TIMEZONE).year();
  if (!employeeId) {
    throw new ValidationError('employeeId is required');
  }
  if (month < 1 || month > 12 || year < 2000) {
    throw new ValidationError('Valid month (1-12) and year are required');
  }

  const employee = await Employee.findOne({ employeeId }).lean();
  if (!employee) throw new NotFoundError(`Employee '${employeeId}' not found`);

  await assertCanManageEmployeePayroll(req.user, employee);
  const metrics = await computeMonthlyAttendanceForPayroll(employee, month, year);
  res.json({ success: true, data: metrics });
}

function sumComponents(obj = {}, keys = []) {
  return keys.reduce((acc, k) => acc + Math.max(0, Number(obj?.[k] || 0)), 0);
}

const EARNING_KEYS = [
  'basicSalary',
  'hra',
  'conveyanceAllowance',
  'specialAllowance',
  'otherEarnings',
  'performanceIncentive',
  'overtimePay',
];

const DEDUCTION_KEYS = ['professionalTax', 'providentFund', 'tds', 'otherDeductions'];

export async function listSalaryProfiles(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const filter = { status: { $ne: 'terminated' } };
  if (req.query.employeeId) filter.employeeId = req.query.employeeId;

  const employees = await Employee.find(filter)
    .select(
      'employeeId employeeName department designation officialEmail status joiningDate workLocation assignedRole userId +salaryProfile'
    )
    .sort({ employeeName: 1 })
    .lean();

  const empIds = employees.map((e) => e.employeeId);
  const linkedUsers = await User.find({ employeeId: { $in: empIds } })
    .select('employeeId role')
    .lean();
  const userRoleMap = new Map(linkedUsers.map((u) => [u.employeeId, u]));

  const visible = [];
  for (const emp of employees) {
    const effectiveRole = resolveEffectiveTargetRole(emp, userRoleMap.get(emp.employeeId));
    const canManagePayroll = canActorManagePayroll(req.user, emp, effectiveRole);
    if (actorRole === ROLES.HR && !canManagePayroll) {
      continue;
    }
    visible.push({
      ...emp,
      effectiveRole,
      canManagePayroll,
    });
  }

  res.json({ success: true, data: visible });
}

export async function updateSalaryProfile(req, res) {
  const employee = await Employee.findOne({ employeeId: req.params.employeeId }).select('+salaryProfile');
  if (!employee) throw new NotFoundError(`Employee '${req.params.employeeId}' not found`);

  await assertCanManageEmployeePayroll(req.user, employee);

  const current = employee.salaryProfile?.toObject?.() || {};
  const { workLocation, ...profilePatch } = req.body || {};
  if (typeof workLocation === 'string' && workLocation.trim()) {
    employee.workLocation = workLocation.trim();
  }
  if (profilePatch.panNumber !== undefined) {
    profilePatch.panNumber = String(profilePatch.panNumber || '').trim().toUpperCase();
  }
  if (profilePatch.pfNumber !== undefined) {
    profilePatch.pfNumber = String(profilePatch.pfNumber || '').trim().toUpperCase();
  }
  if (profilePatch.accountNumber !== undefined) {
    const cleanAcc = String(profilePatch.accountNumber || '').trim();
    profilePatch.accountNumber = cleanAcc;
    if (cleanAcc) {
      profilePatch.accountNumberLast4 = cleanAcc.slice(-4);
    }
  }
  employee.salaryProfile = {
    ...current,
    ...profilePatch,
  };
  await employee.save();

  await recordAudit({
    req,
    action: 'SALARY_PROFILE_UPDATED',
    resourceType: 'Employee',
    resourceId: employee.employeeId,
    details: { updatedFields: Object.keys(req.body || {}) },
  });

  res.json({
    success: true,
    data: {
      employeeId: employee.employeeId,
      employeeName: employee.employeeName,
      workLocation: employee.workLocation,
      salaryProfile: employee.salaryProfile,
    },
  });
}

async function resolveAndPersistEmployeeSalaryDefaults({
  employeeDoc,
  employeeDetails = {},
  earnings = null,
  deductions = null,
  saveProfileDefaults = true,
}) {
  const profile = employeeDoc?.salaryProfile?.toObject?.() || employeeDoc?.salaryProfile || {};
  const resolvedWorkLocation =
    String(
      employeeDetails?.workLocation !== undefined
        ? employeeDetails.workLocation
        : employeeDoc?.workLocation || 'Office'
    ).trim() || 'Office';
  const resolvedBankName = String(
    employeeDetails?.bankName !== undefined ? employeeDetails.bankName : profile.bankName || ''
  ).trim();
  const resolvedAccountNumber = String(
    employeeDetails?.accountNumber !== undefined
      ? employeeDetails.accountNumber
      : profile.accountNumber || ''
  ).trim();
  const resolvedAccountLast4 = resolvedAccountNumber
    ? resolvedAccountNumber.slice(-4)
    : String(
        employeeDetails?.accountNumberLast4 !== undefined
          ? employeeDetails.accountNumberLast4
          : profile.accountNumberLast4 || ''
      ).trim();
  const resolvedPanNumber = String(
    employeeDetails?.panNumber !== undefined ? employeeDetails.panNumber : profile.panNumber || ''
  )
    .trim()
    .toUpperCase();
  const resolvedPfNumber = String(
    employeeDetails?.pfNumber !== undefined ? employeeDetails.pfNumber : profile.pfNumber || ''
  )
    .trim()
    .toUpperCase();
  const resolvedUanNumber = String(
    employeeDetails?.uanNumber !== undefined ? employeeDetails.uanNumber : profile.uanNumber || ''
  ).trim();

  if (employeeDoc && saveProfileDefaults !== false) {
    employeeDoc.workLocation = resolvedWorkLocation;
    employeeDoc.salaryProfile = {
      ...profile,
      ...(earnings || {}),
      ...(deductions || {}),
      bankName: resolvedBankName,
      accountNumber: resolvedAccountNumber,
      accountNumberLast4: resolvedAccountLast4,
      panNumber: resolvedPanNumber,
      pfNumber: resolvedPfNumber,
      uanNumber: resolvedUanNumber,
    };
    await employeeDoc.save();
  }

  return {
    profile: employeeDoc?.salaryProfile || profile,
    resolvedWorkLocation,
    resolvedBankName,
    resolvedAccountNumber,
    resolvedAccountLast4,
    resolvedPanNumber,
    resolvedPfNumber,
    resolvedUanNumber,
  };
}

export async function generatePayslip(req, res) {
  const {
    employeeId,
    month,
    year,
    earnings = {},
    deductions = {},
    employeeDetails = {},
    saveProfileDefaults = true,
    payableDays,
    leavesTaken,
    lopDays = 0,
    paymentDate = new Date().toISOString(),
    notes = '',
    allowRevision = false,
  } = req.body;

  const m = Number(month);
  const y = Number(year);
  if (!m || m < 1 || m > 12 || !y || y < 2000) {
    throw new ValidationError('Valid salary month (1-12) and year are required');
  }

  const employeeDoc = await Employee.findOne({ employeeId: employeeId.trim() }).select('+salaryProfile');
  if (!employeeDoc) throw new NotFoundError(`Employee '${employeeId}' not found`);
  const employee = employeeDoc.toObject();

  await assertCanManageEmployeePayroll(req.user, employee);

  const computedMetrics = await computeMonthlyAttendanceForPayroll(employee, m, y);
  const resolvedPayableDays =
    payableDays !== undefined && payableDays !== null && payableDays !== ''
      ? Math.max(0, Number(payableDays))
      : computedMetrics.payableDays;
  const resolvedLeavesTaken =
    leavesTaken !== undefined && leavesTaken !== null && leavesTaken !== ''
      ? Math.max(0, Number(leavesTaken))
      : computedMetrics.leavesTaken;
  const resolvedLopDays =
    req.body.lopDays !== undefined && req.body.lopDays !== null && req.body.lopDays !== ''
      ? Math.max(0, Number(req.body.lopDays))
      : computedMetrics.lopDays;

  if (resolvedLopDays > computedMetrics.daysInMonth) {
    throw new ValidationError(`LOP days (${resolvedLopDays}) cannot exceed days in month (${computedMetrics.daysInMonth})`);
  }

  const existingCount = await Payroll.countDocuments({
    employeeId: employee.employeeId,
    month: m,
    year: y,
  });

  if (existingCount > 0 && !allowRevision) {
    throw new ConflictError(
      `Payslip for ${employee.employeeName} (${m}/${y}) already exists. Enable authorized revision to supersede.`
    );
  }

  const revision = existingCount + 1;
  if (existingCount > 0) {
    await Payroll.updateMany(
      { employeeId: employee.employeeId, month: m, year: y, status: { $ne: 'SUPERSEDED' } },
      { $set: { status: 'SUPERSEDED' } }
    );
  }

  const profile = employee.salaryProfile || {};
  const finalEarnings = {};
  for (const k of EARNING_KEYS) {
    finalEarnings[k] = Number(earnings[k] !== undefined ? earnings[k] : profile[k] || 0);
  }
  const finalDeductions = {};
  for (const k of DEDUCTION_KEYS) {
    finalDeductions[k] = Number(deductions[k] !== undefined ? deductions[k] : profile[k] || 0);
  }

  const {
    profile: persistedProfile,
    resolvedWorkLocation,
    resolvedBankName,
    resolvedAccountNumber,
    resolvedAccountLast4,
    resolvedPanNumber,
    resolvedPfNumber,
    resolvedUanNumber,
  } = await resolveAndPersistEmployeeSalaryDefaults({
    employeeDoc,
    employeeDetails,
    earnings: finalEarnings,
    deductions: finalDeductions,
    saveProfileDefaults,
  });

  const grossSalary = sumComponents(finalEarnings, EARNING_KEYS);
  const baseDeductions = sumComponents(finalDeductions, DEDUCTION_KEYS);
  const lopBasisDays = Math.max(1, resolvedPayableDays || computedMetrics.payableDays || 22);
  const lopDeduction =
    resolvedLopDays > 0
      ? roundMoney(Math.min(grossSalary, (grossSalary / lopBasisDays) * resolvedLopDays))
      : 0;
  const totalDeductions = roundMoney(baseDeductions + lopDeduction);
  const reimbursementTotal = roundMoney(computedMetrics.reimbursementTotal || 0);
  const reimbursementClaims = computedMetrics.reimbursementClaims || [];
  // Keep Reimbursement as a separate line outside salary grossEarnings, added to take-home netPayable
  const netPayable = roundMoney(Math.max(0, grossSalary - totalDeductions) + reimbursementTotal);

  const payroll = await Payroll.create({
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    department: employee.department,
    designation: employee.designation,
    month: m,
    year: y,
    revision,
    earnings: finalEarnings,
    deductions: finalDeductions,
    grossSalary,
    lopDeduction,
    totalDeductions,
    reimbursementTotal,
    reimbursementClaims,
    netPayable,
    payableDays: resolvedPayableDays,
    leavesTaken: resolvedLeavesTaken,
    lopDays: resolvedLopDays,
    paymentDate: new Date(paymentDate),
    status: 'GENERATED',
    createdBy: req.user.id,
    createdByName: req.user.name,
    notes,
  });

  const payslipNumber = `KB-PAY-${y}${String(m).padStart(2, '0')}-${employee.employeeId}-R${revision}`;
  const companySetting = (await CompanySetting.findOne({ key: 'GLOBAL' }).lean()) || {};

  const payslip = new Payslip({
    payslipNumber,
    payrollId: payroll._id,
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    officialEmail: employee.officialEmail || employee.personalEmail || '',
    designation: employee.designation,
    department: employee.department,
    month: m,
    year: y,
    revision,
    paymentDate: payroll.paymentDate,
    earnings: finalEarnings,
    deductions: finalDeductions,
    grossSalary,
    lopDeduction,
    totalDeductions,
    reimbursementTotal,
    reimbursementClaims,
    netSalary: netPayable,
    payableDays: resolvedPayableDays,
    leavesTaken: resolvedLeavesTaken,
    lopDays: resolvedLopDays,
    joiningDate: employee.joiningDate || null,
    workLocation: resolvedWorkLocation,
    bankName: resolvedBankName,
    accountNumber: resolvedAccountNumber,
    accountNumberLast4: resolvedAccountLast4,
    panNumber: resolvedPanNumber,
    pfNumber: resolvedPfNumber,
    uanNumber: resolvedUanNumber,
    notes: String(notes || '').trim(),
    templateVersion: 4,
    generatedBy: req.user.id,
    generatedByName: req.user.name,
  });

  const pdfResult = await savePayslipPdf(payslip, companySetting, persistedProfile);
  payslip.pdfStorageKey = pdfResult.storageKey;
  await payslip.save();

  if (reimbursementClaims.length > 0) {
    await ReimbursementClaim.updateMany(
      {
        claimCode: { $in: reimbursementClaims.map((r) => r.claimCode) },
        status: 'Approved',
        separatePaymentRequired: false,
      },
      {
        $set: {
          includedInPayrollId: payroll._id,
          includedInPayslipNumber: payslip.payslipNumber,
        },
      }
    );
  }

  await recordAudit({
    req,
    action: 'PAYSLIP_GENERATED',
    resourceType: 'Payslip',
    resourceId: payslip.payslipNumber,
    details: { employeeId: employee.employeeId, month: m, year: y, netSalary: netPayable, revision },
  });

  await notifyUserByEmployeeId(employee.employeeId, {
    title: 'New Payslip Available',
    message: `Your salary payslip for ${getMonthLabel(m, y)} is ready to download.`,
    type: 'PAYSLIP_GENERATED',
    relatedRecordId: payslip.payslipNumber,
    relatedRoute: '/payroll',
  });

  res.status(201).json({ success: true, data: payslip });
}

export async function listPayslips(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const filter = {};
  if (!isHrOrManagement(actorRole)) {
    filter.employeeId = req.user.employeeId || '__NONE__';
  } else {
    if (actorRole === ROLES.HR) {
      const restrictedIds = await getRestrictedEmployeeIdsForHr(req.user.employeeId);
      if (req.query.employeeId) {
        if (restrictedIds.includes(req.query.employeeId)) {
          return res.json({ success: true, data: [] });
        }
        filter.employeeId = req.query.employeeId;
      } else if (restrictedIds.length > 0) {
        filter.employeeId = { $nin: restrictedIds };
      }
    } else if (req.query.employeeId) {
      filter.employeeId = req.query.employeeId;
    }
  }

  if (req.query.month) filter.month = Number(req.query.month);
  if (req.query.year) filter.year = Number(req.query.year);

  const payslips = await Payslip.find(filter).sort({ year: -1, month: -1, createdAt: -1 }).limit(200).lean();
  res.json({ success: true, data: payslips });
}

async function ensurePayslipPdfOnDisk(payslip) {
  let pdfPath = payslip.pdfStorageKey ? resolveSafePrivatePath(payslip.pdfStorageKey) : null;
  if (!pdfPath || !fs.existsSync(pdfPath) || payslip.templateVersion !== 4) {
    const [companySetting, employee, payroll] = await Promise.all([
      CompanySetting.findOne({ key: 'GLOBAL' }).lean(),
      Employee.findOne({ employeeId: payslip.employeeId }).select('+salaryProfile').lean(),
      Payroll.findById(payslip.payrollId).lean(),
    ]);
    if (employee) {
      if (!payslip.joiningDate) payslip.joiningDate = employee.joiningDate || null;
      payslip.workLocation = employee.workLocation || payslip.workLocation || 'Kolkata';
      const sp = employee.salaryProfile || {};
      payslip.bankName = payslip.bankName || sp.bankName || '';
      payslip.accountNumber = payslip.accountNumber || sp.accountNumber || '';
      payslip.accountNumberLast4 = payslip.accountNumberLast4 || sp.accountNumberLast4 || '';
      payslip.panNumber = payslip.panNumber || sp.panNumber || '';
      payslip.pfNumber = payslip.pfNumber || sp.pfNumber || '';
      payslip.uanNumber = payslip.uanNumber || sp.uanNumber || '';
    }
    if (payroll) {
      if (payslip.payableDays == null) payslip.payableDays = payroll.payableDays;
      if (payslip.leavesTaken == null) payslip.leavesTaken = payroll.leavesTaken;
      if (payslip.lopDays == null) payslip.lopDays = payroll.lopDays;
      if (!payslip.notes && payroll.notes) payslip.notes = payroll.notes;
    }
    const saved = await savePayslipPdf(payslip, companySetting || {}, employee?.salaryProfile || null);
    payslip.pdfStorageKey = saved.storageKey;
    payslip.templateVersion = 4;
    await payslip.save();
    pdfPath = resolveSafePrivatePath(saved.storageKey);
  }
  return pdfPath;
}

export async function downloadPayslipPdf(req, res) {
  const payslip = await Payslip.findOne({
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { payslipNumber: req.params.id },
    ],
  });
  if (!payslip) throw new NotFoundError('Payslip not found');

  const actorRole = normalizeRole(req.user.role);
  if (!isHrOrManagement(actorRole) && payslip.employeeId !== req.user.employeeId) {
    throw new AuthorizationError('Employees can only download their own payslips');
  }
  if (actorRole === ROLES.HR && payslip.employeeId !== req.user.employeeId) {
    const employee = await Employee.findOne({ employeeId: payslip.employeeId }).lean();
    if (employee) {
      await assertCanManageEmployeePayroll(req.user, employee);
    } else {
      throw new AuthorizationError('HR cannot download payslips of executive or management members');
    }
  }

  const pdfPath = await ensurePayslipPdfOnDisk(payslip);
  const stat = fs.statSync(pdfPath);
  const disposition =
    req.query.download === '1' || req.query.download === 'true' ? 'attachment' : 'inline';

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${disposition}; filename="${payslip.payslipNumber}.pdf"`);
  fs.createReadStream(pdfPath).pipe(res);
}

async function findPayslipWithPayrollAccess(req) {
  const payslip = await Payslip.findOne({
    $or: [
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      { payslipNumber: req.params.id },
    ],
  });
  if (!payslip) throw new NotFoundError('Payslip not found');

  const employee = await Employee.findOne({ employeeId: payslip.employeeId }).lean();
  if (employee) {
    await assertCanManageEmployeePayroll(req.user, employee);
  } else if (normalizeRole(req.user.role) === ROLES.HR && payslip.employeeId !== req.user.employeeId) {
    throw new AuthorizationError('HR cannot modify payslips of executive or management members');
  }
  return { payslip, employee };
}

export async function emailPayslip(req, res) {
  const { payslip, employee } = await findPayslipWithPayrollAccess(req);
  const recipientEmail =
    req.body?.recipientEmail || employee?.officialEmail || payslip.officialEmail || employee?.personalEmail;

  if (!recipientEmail) {
    throw new ValidationError('Employee has no official email configured to deliver payslip');
  }

  const pdfPath = await ensurePayslipPdfOnDisk(payslip);

  const periodLabel = getMonthLabel(payslip.month, payslip.year);
  const subject = `Salary Payslip – ${periodLabel} – Klubnika Bytes`;
  const text = [
    `Dear ${payslip.employeeName},`,
    ``,
    `Please find attached your salary payslip for ${periodLabel}.`,
    `For any clarification regarding your salary statement, please contact the HR department.`,
    ``,
    `Regards,`,
    `HR Department`,
    `Klubnika Bytes`,
  ].join('\n');

  const emailResult = await sendMail({
    channel: 'PAYSLIP',
    to: recipientEmail,
    subject,
    text,
    attachments: [
      {
        filename: `${payslip.payslipNumber}.pdf`,
        path: pdfPath,
        contentType: 'application/pdf',
      },
    ],
    relatedRecordId: payslip.payslipNumber,
  });

  payslip.emailStatus = emailResult.sent ? 'SENT' : 'FAILED';
  payslip.emailedTo = recipientEmail;
  if (emailResult.sent) payslip.emailedAt = new Date();
  await payslip.save();

  await recordAudit({
    req,
    action: emailResult.sent ? 'PAYSLIP_EMAILED' : 'PAYSLIP_EMAIL_FAILED',
    resourceType: 'Payslip',
    resourceId: payslip.payslipNumber,
    details: { to: recipientEmail, status: emailResult.status, error: emailResult.error || null },
  });

  if (emailResult.sent) {
    await notifyUserByEmployeeId(payslip.employeeId, {
      title: 'Payslip Emailed',
      message: `Your payslip for ${periodLabel} was emailed to ${recipientEmail}.`,
      type: 'PAYSLIP_EMAILED',
      relatedRecordId: payslip.payslipNumber,
      relatedRoute: '/payroll',
    });
  }

  res.json({
    success: true,
    data: { payslip, emailResult },
  });
}

export async function updatePayslip(req, res) {
  const { payslip } = await findPayslipWithPayrollAccess(req);
  const {
    earnings = {},
    deductions = {},
    employeeDetails = {},
    saveProfileDefaults = true,
    payableDays,
    leavesTaken,
    lopDays,
    paymentDate,
    notes,
  } = req.body || {};

  const employeeDoc = await Employee.findOne({ employeeId: payslip.employeeId }).select('+salaryProfile');

  const finalEarnings = {};
  for (const k of EARNING_KEYS) {
    finalEarnings[k] = Number(
      earnings[k] !== undefined ? earnings[k] : payslip.earnings?.[k] || 0
    );
  }
  const finalDeductions = {};
  for (const k of DEDUCTION_KEYS) {
    finalDeductions[k] = Number(
      deductions[k] !== undefined ? deductions[k] : payslip.deductions?.[k] || 0
    );
  }

  const grossSalary = sumComponents(finalEarnings, EARNING_KEYS);
  const totalDeductions = sumComponents(finalDeductions, DEDUCTION_KEYS);
  const reimbTotal = roundMoney(payslip.reimbursementTotal || 0);
  const netPayable = roundMoney(Math.max(0, grossSalary - totalDeductions) + reimbTotal);

  const {
    profile: persistedProfile,
    resolvedWorkLocation,
    resolvedBankName,
    resolvedAccountNumber,
    resolvedAccountLast4,
    resolvedPanNumber,
    resolvedPfNumber,
    resolvedUanNumber,
  } = await resolveAndPersistEmployeeSalaryDefaults({
    employeeDoc,
    employeeDetails: {
      workLocation: employeeDetails?.workLocation ?? payslip.workLocation,
      bankName: employeeDetails?.bankName ?? payslip.bankName,
      accountNumber: employeeDetails?.accountNumber ?? payslip.accountNumber,
      accountNumberLast4: employeeDetails?.accountNumberLast4 ?? payslip.accountNumberLast4,
      panNumber: employeeDetails?.panNumber ?? payslip.panNumber,
      pfNumber: employeeDetails?.pfNumber ?? payslip.pfNumber,
      uanNumber: employeeDetails?.uanNumber ?? payslip.uanNumber,
    },
    earnings: finalEarnings,
    deductions: finalDeductions,
    saveProfileDefaults,
  });

  if (payableDays !== undefined && payableDays !== null && payableDays !== '') {
    payslip.payableDays = Math.max(0, Number(payableDays));
  }
  if (leavesTaken !== undefined && leavesTaken !== null && leavesTaken !== '') {
    payslip.leavesTaken = Math.max(0, Number(leavesTaken));
  }
  if (lopDays !== undefined && lopDays !== null && lopDays !== '') {
    payslip.lopDays = Math.max(0, Number(lopDays));
  }
  if (paymentDate) {
    payslip.paymentDate = new Date(paymentDate);
  }
  if (notes !== undefined) {
    payslip.notes = String(notes || '').trim();
  }

  const updLopDays = Number(payslip.lopDays || 0);
  const updBasisDays = Math.max(1, Number(payslip.payableDays || 22));
  const lopDeduction =
    updLopDays > 0
      ? roundMoney(Math.min(grossSalary, (grossSalary / updBasisDays) * updLopDays))
      : 0;
  const totalDeductionsWithLop = roundMoney(totalDeductions + lopDeduction);
  const netPayableWithLop = roundMoney(
    Math.max(0, grossSalary - totalDeductionsWithLop) + reimbTotal
  );

  payslip.earnings = finalEarnings;
  payslip.deductions = finalDeductions;
  payslip.grossSalary = grossSalary;
  payslip.lopDeduction = lopDeduction;
  payslip.totalDeductions = totalDeductionsWithLop;
  payslip.netSalary = netPayableWithLop;
  payslip.workLocation = resolvedWorkLocation;
  payslip.bankName = resolvedBankName;
  payslip.accountNumber = resolvedAccountNumber;
  payslip.accountNumberLast4 = resolvedAccountLast4;
  payslip.panNumber = resolvedPanNumber;
  payslip.pfNumber = resolvedPfNumber;
  payslip.uanNumber = resolvedUanNumber;
  payslip.templateVersion = 4;

  const companySetting = (await CompanySetting.findOne({ key: 'GLOBAL' }).lean()) || {};
  const pdfResult = await savePayslipPdf(payslip, companySetting, persistedProfile);
  payslip.pdfStorageKey = pdfResult.storageKey;
  await payslip.save();

  if (payslip.payrollId) {
    await Payroll.updateOne(
      { _id: payslip.payrollId },
      {
        $set: {
          earnings: finalEarnings,
          deductions: finalDeductions,
          grossSalary,
          lopDeduction,
          totalDeductions: totalDeductionsWithLop,
          netPayable: netPayableWithLop,
          payableDays: payslip.payableDays,
          leavesTaken: payslip.leavesTaken,
          lopDays: payslip.lopDays,
          paymentDate: payslip.paymentDate,
          notes: payslip.notes,
        },
      }
    );
  }

  await recordAudit({
    req,
    action: 'PAYSLIP_UPDATED',
    resourceType: 'Payslip',
    resourceId: payslip.payslipNumber,
    details: {
      employeeId: payslip.employeeId,
      month: payslip.month,
      year: payslip.year,
      netSalary: netPayable,
    },
  });

  res.json({ success: true, data: payslip });
}

export async function deletePayslip(req, res) {
  const { payslip } = await findPayslipWithPayrollAccess(req);

  if (payslip.pdfStorageKey) {
    try {
      const pdfPath = resolveSafePrivatePath(payslip.pdfStorageKey);
      if (fs.existsSync(pdfPath)) {
        fs.unlinkSync(pdfPath);
      }
    } catch {
      // Ignore missing or invalid local PDF path during deletion cleanup
    }
  }

  await Payslip.deleteOne({ _id: payslip._id });
  if (payslip.payrollId) {
    await ReimbursementClaim.updateMany(
      { includedInPayrollId: payslip.payrollId },
      { $set: { includedInPayrollId: null, includedInPayslipNumber: null } }
    );
    await Payroll.deleteOne({ _id: payslip.payrollId });
  }

  // If previous revisions remain for the same month/year, restore the newest remaining one
  const latestRemaining = await Payroll.findOne({
    employeeId: payslip.employeeId,
    month: payslip.month,
    year: payslip.year,
  }).sort({ revision: -1 });
  if (latestRemaining && latestRemaining.status === 'SUPERSEDED') {
    latestRemaining.status = 'GENERATED';
    await latestRemaining.save();
  }

  await recordAudit({
    req,
    action: 'PAYSLIP_DELETED',
    resourceType: 'Payslip',
    resourceId: payslip.payslipNumber,
    details: {
      employeeId: payslip.employeeId,
      month: payslip.month,
      year: payslip.year,
      revision: payslip.revision,
    },
  });

  res.json({
    success: true,
    message: `Payslip ${payslip.payslipNumber} deleted`,
    data: { deletedPayslipNumber: payslip.payslipNumber },
  });
}
