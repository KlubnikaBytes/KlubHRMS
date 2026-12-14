import env from '../config/env.js';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import Department from '../models/Department.js';
import Designation from '../models/Designation.js';
import Shift from '../models/Shift.js';
import LeaveType from '../models/LeaveType.js';
import CompanySetting from '../models/CompanySetting.js';
import logger from '../utils/logger.js';

const DEFAULT_DEPARTMENTS = [
  { name: 'Executive & Management', code: 'EXEC', description: 'Leadership & executive operations' },
  { name: 'Human Resources', code: 'HR', description: 'People operations, payroll & compliance' },
  { name: 'Engineering', code: 'ENG', description: 'Software & product engineering' },
  { name: 'Operations', code: 'OPS', description: 'Business operations & delivery' },
  { name: 'IT Support', code: 'IT', description: 'Internal IT helpdesk & infrastructure' },
  { name: 'General', code: 'GEN', description: 'General staff' },
];

const DEFAULT_DESIGNATIONS = [
  { title: 'Chief Executive Officer', department: 'Executive & Management', level: 10 },
  { title: 'Manager', department: 'Executive & Management', level: 8 },
  { title: 'HR Manager', department: 'Human Resources', level: 7 },
  { title: 'HR Executive', department: 'Human Resources', level: 5 },
  { title: 'HR Helpdesk', department: 'Human Resources', level: 5 },
  { title: 'Software Engineer', department: 'Engineering', level: 4 },
  { title: 'Senior Developer', department: 'Engineering', level: 6 },
  { title: 'IT Helpdesk', department: 'IT Support', level: 5 },
  { title: 'IT Administrator', department: 'IT Support', level: 5 },
  { title: 'Staff', department: 'General', level: 2 },
];

const DEFAULT_LEAVE_TYPES = [
  {
    code: 'ANNUAL',
    name: 'Annual Paid Leave',
    description: '14 paid leaves per year accrued monthly at 14/12 (~1.17 days/month) for all employees except CEO. Resets fresh every year.',
    defaultAnnualQuota: 14,
    isPaid: true,
    allowHalfDay: true,
    carryForwardAllowed: false,
    maxCarryForwardDays: 0,
  },
  { code: 'LWP', name: 'Unpaid Leave', defaultAnnualQuota: 0, isPaid: false, allowHalfDay: true },
];

async function bootstrapRoleAccount({
  role,
  email,
  password,
  name,
  username,
  employeeId = null,
  department = 'Executive & Management',
  designation = 'Manager',
}) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanPass = String(password || '');
  if (!cleanEmail || cleanPass.length < 8) return;

  const existingRoleUser = await User.findOne({ role }).lean();
  if (existingRoleUser) return;

  const existingByEmail = await User.findOne({ email: cleanEmail }).lean();
  if (existingByEmail) return;

  const passwordHash = await User.hashPassword(cleanPass);
  const user = await User.create({
    email: cleanEmail,
    username: username ? String(username).toLowerCase().trim() : undefined,
    employeeId: employeeId ? String(employeeId).trim() : undefined,
    name: String(name || role).trim(),
    passwordHash,
    role,
    branchIds: ['ALL'],
    isActive: true,
    isActivated: true,
  });

  if (employeeId) {
    const cleanEmpId = String(employeeId).trim();
    const existingEmp = await Employee.findOne({ employeeId: cleanEmpId });
    if (!existingEmp) {
      await Employee.create({
        employeeId: cleanEmpId,
        employeeName: user.name,
        officialEmail: cleanEmail,
        department,
        designation,
        branch: 'HQ-MAIN',
        userId: user._id,
        assignedRole: role,
        joiningDate: new Date(),
      });
    }
  }

  logger.info(`Bootstrapped initial ${role} account`, {
    email: cleanEmail,
    username,
    employeeId: employeeId || null,
  });
}

/**
 * Bootstraps initial Super Admin, CEO, and Manager accounts (if none exist)
 * and default HRMS master data. Never resets or recreates existing accounts.
 */
export async function runHrmsBootstrap() {
  try {
    await bootstrapRoleAccount({
      role: 'super_admin',
      email: env.SUPER_ADMIN_EMAIL || env.ADMIN_EMAIL,
      password: env.SUPER_ADMIN_PASSWORD || env.ADMIN_PASSWORD,
      name: env.SUPER_ADMIN_NAME || env.ADMIN_NAME || 'Super Administrator',
      username: env.SUPER_ADMIN_USERNAME || 'superadmin',
    });

    await bootstrapRoleAccount({
      role: 'ceo',
      email: env.CEO_EMAIL,
      password: env.CEO_PASSWORD,
      name: env.CEO_NAME || 'Klubnika Bytes CEO',
      username: env.CEO_USERNAME || 'ceo',
      employeeId: env.CEO_EMPLOYEE_ID || 'KB-CEO-001',
      department: 'Executive & Management',
      designation: 'Chief Executive Officer',
    });

    await bootstrapRoleAccount({
      role: 'manager',
      email: env.MANAGER_EMAIL,
      password: env.MANAGER_PASSWORD,
      name: env.MANAGER_NAME || 'Klubnika Bytes Manager',
      username: env.MANAGER_USERNAME || 'manager',
      employeeId: env.MANAGER_EMPLOYEE_ID || 'KB-MGR-001',
      department: 'Executive & Management',
      designation: 'Manager',
    });

    if ((await Department.countDocuments()) === 0) {
      await Department.insertMany(DEFAULT_DEPARTMENTS);
    }

    if ((await Designation.countDocuments()) === 0) {
      await Designation.insertMany(DEFAULT_DESIGNATIONS);
    }

    if ((await Shift.countDocuments()) === 0) {
      await Shift.create({
        name: 'General Shift',
        startTime: '10:00',
        endTime: '18:00',
        graceMinutes: 15,
        earlyDepartureThresholdMinutes: 15,
        weeklyOffs: [0, 6],
        isDefault: true,
        isActive: true,
      });
    } else {
      await Shift.updateMany(
        { startTime: '09:30', endTime: '18:30' },
        { $set: { startTime: '10:00', endTime: '18:00', weeklyOffs: [0, 6] } }
      );
    }

    // Migrate legacy default employee shift profiles (09:30-18:30 -> 10:00-18:00 Mon-Fri)
    await Employee.updateMany(
      { 'shiftConfig.shiftStart': '09:30', 'shiftConfig.shiftEnd': '18:30' },
      {
        $set: {
          'shiftConfig.shiftStart': '10:00',
          'shiftConfig.shiftEnd': '18:00',
          weeklyOffs: [0, 6],
        },
      }
    );
    await Employee.updateMany(
      { workSchedule: 'Mon-Fri (09:30 - 18:30)' },
      { $set: { workSchedule: 'Mon-Fri (10:00 - 18:00)' } }
    );

    if ((await LeaveType.countDocuments()) === 0) {
      await LeaveType.insertMany(DEFAULT_LEAVE_TYPES);
    }

    if ((await CompanySetting.countDocuments()) === 0) {
      await CompanySetting.create({
        key: 'GLOBAL',
        companyName: 'Klubnika Bytes',
        brandName: 'KlubHRMS — a Klubnika Bytes (KB) product',
        timezone: env.TIMEZONE,
      });
    }
  } catch (err) {
    logger.error('HRMS bootstrap error', { message: err.message });
  }
}
