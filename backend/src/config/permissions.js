/**
 * Centralized Klubnika Bytes HRMS Role & Permission Matrix.
 *
 * Roles:
 *  - super_admin : Full organizational & system authority
 *  - ceo         : Identical management permissions to Manager (shared MANAGEMENT_PERMISSIONS)
 *  - manager     : Identical management permissions to CEO (shared MANAGEMENT_PERMISSIONS)
 *  - hr          : Daily HR operations (cannot create/modify super_admin, ceo, or manager)
 *  - employee    : Strict self-service only
 *
 * Legacy compatibility aliases:
 *  - hr_admin       -> mapped to 'hr' permissions
 *  - branch_manager -> mapped to 'manager' permissions
 *  - viewer         -> mapped to 'employee' permissions
 */

export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  CEO: 'ceo',
  MANAGER: 'manager',
  HR: 'hr',
  EMPLOYEE: 'employee',
});

export const ALL_ROLE_VALUES = Object.freeze([
  'super_admin',
  'ceo',
  'manager',
  'hr',
  'employee',
  'hr_admin',
  'branch_manager',
  'viewer',
]);

export const PERMISSIONS = Object.freeze({
  // Users & System
  MANAGE_SUPER_ADMIN: 'manage_super_admin',
  MANAGE_CEO_MANAGER: 'manage_ceo_manager',
  MANAGE_HR_ACCOUNTS: 'manage_hr_accounts',
  MANAGE_COMPANY_SETTINGS: 'manage_company_settings',
  MANAGE_ROLE_PERMISSIONS: 'manage_role_permissions',
  VIEW_AUDIT_LOGS: 'view_audit_logs',

  // Employees & Organization
  VIEW_ALL_EMPLOYEES: 'view_all_employees',
  CREATE_EMPLOYEE: 'create_employee',
  EDIT_EMPLOYEE: 'edit_employee',
  DEACTIVATE_EMPLOYEE: 'deactivate_employee',
  MANAGE_ORG_STRUCTURE: 'manage_org_structure',

  // Biometric & Attendance
  VIEW_ALL_ATTENDANCE: 'view_all_attendance',
  MANAGE_DEVICES: 'manage_devices',
  MANAGE_ATTENDANCE_REGULARIZATION: 'manage_attendance_regularization',
  MANUAL_ATTENDANCE: 'manual_attendance',

  // Leave
  VIEW_ALL_LEAVES: 'view_all_leaves',
  APPROVE_LEAVES: 'approve_leaves',
  MANAGE_LEAVE_TYPES_BALANCES: 'manage_leave_types_balances',

  // Payroll & Payslips
  VIEW_ALL_PAYROLL: 'view_all_payroll',
  MANAGE_PAYROLL: 'manage_payroll',
  EMAIL_PAYSLIPS: 'email_payslips',

  // IT Helpdesk
  VIEW_ALL_IT_TICKETS: 'view_all_it_tickets',
  MANAGE_IT_TICKETS: 'manage_it_tickets',

  // Resignation
  VIEW_ALL_RESIGNATIONS: 'view_all_resignations',
  MANAGE_RESIGNATION_STAGE: 'manage_resignation_stage',
  APPROVE_RESIGNATIONS: 'approve_resignations',
  FINALIZE_SEPARATION: 'finalize_separation',

  // Documents & Calendar & Reports
  VIEW_ALL_DOCUMENTS: 'view_all_documents',
  MANAGE_DOCUMENTS: 'manage_documents',
  MANAGE_CALENDAR: 'manage_calendar',
  VIEW_REPORTS: 'view_reports',
  EXPORT_PAYROLL_REPORTS: 'export_payroll_reports',

  // Self Service
  SELF_SERVICE: 'self_service',
});

// Shared identical permission set for CEO and Manager
export const MANAGEMENT_PERMISSIONS = Object.freeze([
  PERMISSIONS.MANAGE_HR_ACCOUNTS,
  PERMISSIONS.VIEW_ALL_EMPLOYEES,
  PERMISSIONS.CREATE_EMPLOYEE,
  PERMISSIONS.EDIT_EMPLOYEE,
  PERMISSIONS.DEACTIVATE_EMPLOYEE,
  PERMISSIONS.MANAGE_ORG_STRUCTURE,
  PERMISSIONS.VIEW_ALL_ATTENDANCE,
  PERMISSIONS.MANAGE_DEVICES,
  PERMISSIONS.MANAGE_ATTENDANCE_REGULARIZATION,
  PERMISSIONS.MANUAL_ATTENDANCE,
  PERMISSIONS.VIEW_ALL_LEAVES,
  PERMISSIONS.APPROVE_LEAVES,
  PERMISSIONS.MANAGE_LEAVE_TYPES_BALANCES,
  PERMISSIONS.VIEW_ALL_PAYROLL,
  PERMISSIONS.MANAGE_PAYROLL,
  PERMISSIONS.EMAIL_PAYSLIPS,
  PERMISSIONS.VIEW_ALL_IT_TICKETS,
  PERMISSIONS.MANAGE_IT_TICKETS,
  PERMISSIONS.VIEW_ALL_RESIGNATIONS,
  PERMISSIONS.MANAGE_RESIGNATION_STAGE,
  PERMISSIONS.APPROVE_RESIGNATIONS,
  PERMISSIONS.FINALIZE_SEPARATION,
  PERMISSIONS.VIEW_ALL_DOCUMENTS,
  PERMISSIONS.MANAGE_DOCUMENTS,
  PERMISSIONS.MANAGE_CALENDAR,
  PERMISSIONS.VIEW_REPORTS,
  PERMISSIONS.EXPORT_PAYROLL_REPORTS,
  PERMISSIONS.SELF_SERVICE,
]);

export const HR_PERMISSIONS = Object.freeze([
  PERMISSIONS.VIEW_ALL_EMPLOYEES,
  PERMISSIONS.CREATE_EMPLOYEE,
  PERMISSIONS.EDIT_EMPLOYEE,
  PERMISSIONS.DEACTIVATE_EMPLOYEE,
  PERMISSIONS.MANAGE_ORG_STRUCTURE,
  PERMISSIONS.VIEW_ALL_ATTENDANCE,
  PERMISSIONS.MANAGE_DEVICES,
  PERMISSIONS.MANAGE_ATTENDANCE_REGULARIZATION,
  PERMISSIONS.MANUAL_ATTENDANCE,
  PERMISSIONS.VIEW_ALL_LEAVES,
  PERMISSIONS.MANAGE_LEAVE_TYPES_BALANCES,
  PERMISSIONS.VIEW_ALL_PAYROLL,
  PERMISSIONS.MANAGE_PAYROLL,
  PERMISSIONS.EMAIL_PAYSLIPS,
  PERMISSIONS.VIEW_ALL_IT_TICKETS,
  PERMISSIONS.MANAGE_IT_TICKETS,
  PERMISSIONS.VIEW_ALL_RESIGNATIONS,
  PERMISSIONS.MANAGE_RESIGNATION_STAGE,
  PERMISSIONS.APPROVE_RESIGNATIONS,
  PERMISSIONS.FINALIZE_SEPARATION,
  PERMISSIONS.VIEW_ALL_DOCUMENTS,
  PERMISSIONS.MANAGE_DOCUMENTS,
  PERMISSIONS.MANAGE_CALENDAR,
  PERMISSIONS.VIEW_REPORTS,
  PERMISSIONS.EXPORT_PAYROLL_REPORTS,
  PERMISSIONS.SELF_SERVICE,
]);

export const EMPLOYEE_PERMISSIONS = Object.freeze([PERMISSIONS.SELF_SERVICE]);

export const ROLE_PERMISSION_MAP = Object.freeze({
  [ROLES.SUPER_ADMIN]: Object.freeze(Object.values(PERMISSIONS)),
  [ROLES.CEO]: MANAGEMENT_PERMISSIONS,
  [ROLES.MANAGER]: MANAGEMENT_PERMISSIONS,
  [ROLES.HR]: HR_PERMISSIONS,
  [ROLES.EMPLOYEE]: EMPLOYEE_PERMISSIONS,
});

export function normalizeRole(role) {
  if (!role) return ROLES.EMPLOYEE;
  if (role === 'hr_admin') return ROLES.HR;
  if (role === 'branch_manager') return ROLES.MANAGER;
  if (role === 'viewer') return ROLES.EMPLOYEE;
  return role;
}

export function getPermissionsForRole(role) {
  const normalized = normalizeRole(role);
  return ROLE_PERMISSION_MAP[normalized] || EMPLOYEE_PERMISSIONS;
}

export function hasPermission(role, permission) {
  return getPermissionsForRole(role).includes(permission);
}

export function isManagementRole(role) {
  const n = normalizeRole(role);
  return n === ROLES.SUPER_ADMIN || n === ROLES.CEO || n === ROLES.MANAGER;
}

export function isHrOrManagement(role) {
  const n = normalizeRole(role);
  return n === ROLES.SUPER_ADMIN || n === ROLES.CEO || n === ROLES.MANAGER || n === ROLES.HR;
}
