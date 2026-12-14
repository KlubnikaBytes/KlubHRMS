import CompanySetting from '../models/CompanySetting.js';
import Employee from '../models/Employee.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveType from '../models/LeaveType.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { dayjs } from '../utils/timezone.js';

export const ANNUAL_PAID_LEAVE_QUOTA = 14;
export const MONTHLY_LEAVE_RATE = ANNUAL_PAID_LEAVE_QUOTA / 12; // 1.16666... -> 1.17/month
export const MONTHLY_LEAVE_DISPLAY = 1.17;
export const DEFAULT_ACCRUAL_START_DATE = '2026-12-01';

export function round2(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export const STANDARD_LEAVE_TYPES = [
  {
    code: 'ANNUAL',
    name: 'Annual Paid Leave',
    description: '14 paid leaves per year accrued monthly at 14/12 (~1.17 days/month) for all employees except CEO. Resets fresh every year.',
    defaultAnnualQuota: ANNUAL_PAID_LEAVE_QUOTA,
    isPaid: true,
    allowHalfDay: true,
    requiresDocument: false,
    carryForwardAllowed: false,
    maxCarryForwardDays: 0,
    isActive: true,
  },
  {
    code: 'LWP',
    name: 'Unpaid Leave',
    description: 'Leave Without Pay (no paid quota deduction).',
    defaultAnnualQuota: 0,
    isPaid: false,
    allowHalfDay: true,
    requiresDocument: false,
    carryForwardAllowed: false,
    maxCarryForwardDays: 0,
    isActive: true,
  },
];

/**
 * Ensures ANNUAL (14/yr, 1.17/mo) and LWP leave types are present.
 */
export async function ensureStandardLeaveTypes() {
  for (const lt of STANDARD_LEAVE_TYPES) {
    await LeaveType.findOneAndUpdate(
      { code: lt.code },
      {
        $setOnInsert: lt,
      },
      { upsert: true }
    );
  }
  return LeaveType.find({ isActive: true }).sort({ defaultAnnualQuota: -1, name: 1 }).lean();
}

/**
 * Computes monthly accrual (14/12 ~= 1.17 leaves per month) for an employee in a given year.
 * Every employee (including HR and Manager) receives this accrual EXCEPT CEO.
 */
export function computeMonthlyLeaveAccrual(
  employee,
  year = dayjs().tz(env.TIMEZONE).year(),
  {
    nowDate = dayjs().tz(env.TIMEZONE),
    policyStartDate = DEFAULT_ACCRUAL_START_DATE,
    annualQuota = ANNUAL_PAID_LEAVE_QUOTA,
    linkedUserRole = null,
  } = {}
) {
  const effectiveRole = String(linkedUserRole || employee?.assignedRole || 'employee').toLowerCase();
  if (effectiveRole === 'ceo') {
    return {
      exempt: true,
      annualQuota: 0,
      monthlyRate: 0,
      monthsCredited: 0,
      accruedDays: 0,
    };
  }

  const targetYear = Number(year);
  const nowYear = nowDate.year();
  const nowMonth = nowDate.month() + 1;

  if (targetYear > nowYear) {
    return {
      exempt: false,
      annualQuota,
      monthlyRate: round2(annualQuota / 12),
      monthsCredited: 0,
      accruedDays: 0,
    };
  }

  const policyStart = dayjs(policyStartDate || DEFAULT_ACCRUAL_START_DATE);
  const pYear = policyStart.isValid() ? policyStart.year() : 2026;
  const pMonth = policyStart.isValid() ? policyStart.month() + 1 : 12;

  let startMonth = 1;
  if (targetYear < pYear) {
    return {
      exempt: false,
      annualQuota,
      monthlyRate: round2(annualQuota / 12),
      monthsCredited: 0,
      accruedDays: 0,
    };
  }
  if (targetYear === pYear) {
    startMonth = pMonth;
  }

  // Respect joiningDate only if the employee joined AFTER policyStartDate
  if (employee?.joiningDate) {
    const j = dayjs(employee.joiningDate);
    if (j.isValid() && j.isAfter(policyStart, 'month')) {
      const jYear = j.year();
      const jMonth = j.month() + 1;
      if (targetYear < jYear) {
        return {
          exempt: false,
          annualQuota,
          monthlyRate: round2(annualQuota / 12),
          monthsCredited: 0,
          accruedDays: 0,
        };
      }
      if (targetYear === jYear) {
        startMonth = Math.max(startMonth, jMonth);
      }
    }
  }

  const endMonth = targetYear < nowYear ? 12 : nowMonth;
  const monthsCredited = endMonth >= startMonth ? endMonth - startMonth + 1 : 0;
  const accruedDays = Math.min(annualQuota, round2(monthsCredited * (annualQuota / 12)));

  return {
    exempt: false,
    annualQuota,
    monthlyRate: round2(annualQuota / 12),
    monthsCredited,
    accruedDays,
  };
}

/**
 * Syncs monthly accrued leave buckets into LeaveBalance for the requested employee(s) & year,
 * then returns enriched JSON balances with accrual metadata and employee details.
 */
export async function syncAndListLeaveBalances({
  employeeIds = null,
  year = dayjs().tz(env.TIMEZONE).year(),
  nowDate = dayjs().tz(env.TIMEZONE),
} = {}) {
  await ensureStandardLeaveTypes();

  const [setting, leaveTypes] = await Promise.all([
    CompanySetting.findOne({ key: 'GLOBAL' }).lean(),
    LeaveType.find({ isActive: true }).sort({ defaultAnnualQuota: -1, name: 1 }).lean(),
  ]);

  const policyStartDate = setting?.leaveAccrualStartDate || DEFAULT_ACCRUAL_START_DATE;
  const annualQuota = Number(setting?.annualLeaveQuota || ANNUAL_PAID_LEAVE_QUOTA);

  const empFilter = { status: { $nin: ['terminated', 'separated'] } };
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    empFilter.employeeId = { $in: employeeIds };
  }

  const employees = await Employee.find(empFilter).sort({ employeeName: 1 }).lean();
  if (employees.length === 0) return [];

  const empIdList = employees.map((e) => e.employeeId);
  const users = await User.find({ employeeId: { $in: empIdList } })
    .select('employeeId role')
    .lean();
  const userRoleMap = new Map(users.map((u) => [u.employeeId, u.role]));
  const empMap = new Map(employees.map((e) => [e.employeeId, e]));

  const existingBalances = await LeaveBalance.find({
    employeeId: { $in: empIdList },
    year: Number(year),
  });
  const existingKeyMap = new Map(
    existingBalances.map((b) => [`${b.employeeId}:${b.leaveTypeCode}`, b])
  );

  const accrualByEmp = new Map();
  const bulkOps = [];

  for (const emp of employees) {
    const linkedRole = userRoleMap.get(emp.employeeId) || emp.assignedRole || 'employee';
    const accrual = computeMonthlyLeaveAccrual(emp, year, {
      nowDate,
      policyStartDate,
      annualQuota,
      linkedUserRole: linkedRole,
    });
    accrualByEmp.set(emp.employeeId, { ...accrual, role: linkedRole });

    for (const lt of leaveTypes) {
      const key = `${emp.employeeId}:${lt.code}`;
      const existing = existingKeyMap.get(key);

      let targetAllocated = 0;
      if (lt.code === 'ANNUAL' || (lt.isPaid && lt.defaultAnnualQuota === annualQuota)) {
        targetAllocated = accrual.accruedDays;
      } else if (lt.isPaid && lt.defaultAnnualQuota > 0 && !accrual.exempt) {
        // Any custom paid leave type also accrues proportionally by month if not LWP
        targetAllocated = round2(accrual.monthsCredited * (lt.defaultAnnualQuota / 12));
      }

      if (!existing) {
        bulkOps.push({
          updateOne: {
            filter: { employeeId: emp.employeeId, leaveTypeCode: lt.code, year: Number(year) },
            update: {
              $setOnInsert: {
                employeeId: emp.employeeId,
                leaveTypeCode: lt.code,
                leaveTypeName: lt.name,
                year: Number(year),
                allocated: targetAllocated,
                used: 0,
                pending: 0,
                carriedForward: 0,
                manualOverride: false,
              },
            },
            upsert: true,
          },
        });
      } else if (!existing.manualOverride && (existing.allocated !== targetAllocated || existing.carriedForward !== 0)) {
        bulkOps.push({
          updateOne: {
            filter: { _id: existing._id },
            update: { $set: { allocated: targetAllocated, carriedForward: 0, leaveTypeName: lt.name } },
          },
        });
      }
    }
  }

  if (bulkOps.length > 0) {
    await LeaveBalance.bulkWrite(bulkOps);
  }

  const finalBalances = await LeaveBalance.find({
    employeeId: { $in: empIdList },
    year: Number(year),
  }).sort({ employeeId: 1, leaveTypeCode: 1 });

  return finalBalances.map((b) => {
    const json = b.toJSON();
    const emp = empMap.get(b.employeeId);
    const meta = accrualByEmp.get(b.employeeId) || {};
    return {
      ...json,
      employeeName: emp?.employeeName || '',
      department: emp?.department || '',
      designation: emp?.designation || '',
      role: meta.role || emp?.assignedRole || 'employee',
      exempt: Boolean(meta.exempt),
      annualQuota: meta.exempt ? 0 : annualQuota,
      monthlyRate: meta.exempt ? 0 : round2(annualQuota / 12),
      monthsCredited: meta.monthsCredited || 0,
    };
  });
}
