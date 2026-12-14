import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import { isEmployeeItSupportAgent } from '../utils/itHelpdeskHelper.js';
import { isEmployeeHrSupportAgent } from '../utils/hrHelpdeskHelper.js';
import {
  getPermissionsForRole,
  hasPermission,
  isHrOrManagement,
  normalizeRole,
} from '../config/permissions.js';
import { AuthenticationError, AuthorizationError } from '../utils/errors.js';

export async function authenticateJWT(req, _res, next) {
  const header = req.headers.authorization;
  const bearerToken =
    header && header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const cookieToken = req.cookies?.kb_access_token || null;
  const token = bearerToken || cookieToken;

  if (!token) {
    return next(new AuthenticationError('Missing or invalid Authorization header'));
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    const user = await User.findById(payload.sub)
      .select('email username employeeId name role branchIds isActive tokenVersion')
      .lean();

    if (!user || !user.isActive) {
      return next(new AuthenticationError('Account is deactivated or no longer exists'));
    }

    if (
      typeof payload.tv === 'number' &&
      typeof user.tokenVersion === 'number' &&
      payload.tv !== user.tokenVersion
    ) {
      return next(new AuthenticationError('Session has been revoked; please sign in again'));
    }

    const normalizedRole = normalizeRole(user.role);
    const linkedEmployee = user.employeeId
      ? await Employee.findOne({ employeeId: user.employeeId })
          .select('department departments designation designations isItHelpdeskAgent isHrHelpdeskAgent assignedRole')
          .lean()
      : null;
    const isItSupportAgent = isEmployeeItSupportAgent(linkedEmployee);
    const canManageItHelpdesk = isHrOrManagement(normalizedRole) || isItSupportAgent;
    const isHrSupportAgent = isEmployeeHrSupportAgent(linkedEmployee);
    const canManageHrHelpdesk = isHrOrManagement(normalizedRole) || isHrSupportAgent;

    req.user = {
      id: String(user._id),
      email: user.email,
      username: user.username || null,
      employeeId: user.employeeId || null,
      name: user.name,
      role: normalizedRole,
      rawRole: user.role,
      isItSupportAgent,
      canManageItHelpdesk,
      isHrSupportAgent,
      canManageHrHelpdesk,
      branchIds: Array.isArray(user.branchIds) && user.branchIds.length ? user.branchIds : ['ALL'],
      permissions: getPermissionsForRole(normalizedRole),
    };
    return next();
  } catch {
    return next(new AuthenticationError('Invalid or expired JWT token'));
  }
}

export function requireRole(...allowedRoles) {
  const normalizedAllowed = new Set(allowedRoles.map(normalizeRole));
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AuthenticationError());
    }
    const userRole = normalizeRole(req.user.role);
    if (!normalizedAllowed.has(userRole) && !allowedRoles.includes(req.user.rawRole)) {
      return next(new AuthorizationError(`Role '${userRole}' is not authorized for this action`));
    }
    return next();
  };
}

export function requirePermission(...requiredPermissions) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AuthenticationError());
    }
    const ok = requiredPermissions.every((perm) => hasPermission(req.user.role, perm));
    if (!ok) {
      return next(
        new AuthorizationError(`Role '${req.user.role}' lacks required permission`)
      );
    }
    return next();
  };
}

export function resolveBranchScope(req, requestedBranchId = null) {
  if (!req.user) return null;
  const isGlobal = isHrOrManagement(req.user.role) || req.user.branchIds.includes('ALL');

  if (isGlobal) {
    return requestedBranchId || null;
  }

  if (requestedBranchId) {
    if (!req.user.branchIds.includes(requestedBranchId)) {
      throw new AuthorizationError(`Access denied for branch '${requestedBranchId}'`);
    }
    return requestedBranchId;
  }

  if (req.user.branchIds.length === 1) {
    return req.user.branchIds[0];
  }

  return { $in: req.user.branchIds };
}

export function assertBranchAccess(req, branchId) {
  if (!branchId || !req.user) return;
  const isGlobal = isHrOrManagement(req.user.role) || req.user.branchIds.includes('ALL');
  if (!isGlobal && !req.user.branchIds.includes(branchId)) {
    throw new AuthorizationError(`Access denied for branch '${branchId}'`);
  }
}
