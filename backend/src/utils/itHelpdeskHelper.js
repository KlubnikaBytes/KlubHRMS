import { isHrOrManagement } from '../config/permissions.js';

const IT_TAG_REGEX = /(\bit\b|it\s*support|it\s*help\s*desk|it\s*admin|sysadmin|system\s*admin|^(?!.*\bhr\b).*help\s*desk)/i;

export function normalizeUniqueTags(primaryValue = '', listValues = []) {
  const seen = new Set();
  const result = [];
  const rawList = [];
  if (Array.isArray(listValues)) {
    rawList.push(...listValues);
  }
  if (primaryValue) {
    rawList.push(primaryValue);
  }
  for (const item of rawList) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

export function hasItHelpdeskRoleTags(departments = [], designations = []) {
  const all = [...(departments || []), ...(designations || [])];
  return all.some((tag) => IT_TAG_REGEX.test(String(tag || '').trim()));
}

export function isEmployeeItSupportAgent(employee) {
  if (!employee) return false;
  if (employee.isItHelpdeskAgent) return true;
  return hasItHelpdeskRoleTags(
    [employee.department, ...(employee.departments || [])],
    [employee.designation, ...(employee.designations || [])]
  );
}

export function canUserHandleItTickets(user) {
  if (!user) return false;
  return isHrOrManagement(user.role) || Boolean(user.isItSupportAgent);
}
