import { isHrOrManagement } from '../config/permissions.js';

const HR_TAG_REGEX = /(\bhr\b|hr\s*support|hr\s*helpdesk|human\s*resources?|people\s*ops|people\s*operations)/i;

export function hasHrHelpdeskRoleTags(departments = [], designations = []) {
  const all = [...(departments || []), ...(designations || [])];
  return all.some((tag) => HR_TAG_REGEX.test(String(tag || '').trim()));
}

export function isEmployeeHrSupportAgent(employee) {
  if (!employee) return false;
  if (employee.isHrHelpdeskAgent) return true;
  if (String(employee.assignedRole || '').toLowerCase() === 'hr') return true;
  return hasHrHelpdeskRoleTags(
    [employee.department, ...(employee.departments || [])],
    [employee.designation, ...(employee.designations || [])]
  );
}

export function canUserHandleHrTickets(user) {
  if (!user) return false;
  return isHrOrManagement(user.role) || Boolean(user.isHrSupportAgent);
}
