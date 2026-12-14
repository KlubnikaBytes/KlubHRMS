import crypto from 'crypto';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import AuditLog from '../models/AuditLog.js';
import EmailLog from '../models/EmailLog.js';
import CompanySetting from '../models/CompanySetting.js';
import env from '../config/env.js';
import {
  ALL_ROLE_VALUES,
  PERMISSIONS,
  ROLE_PERMISSION_MAP,
  ROLES,
  isManagementRole,
  normalizeRole,
} from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { encryptText, generateReadablePassword, hashToken } from '../utils/hash.js';
import { recordAudit } from '../services/auditService.js';
import { sendMail } from '../services/emailService.js';

function assertCanManageTargetRole(actorRole, targetRole) {
  const actor = normalizeRole(actorRole);
  const target = normalizeRole(targetRole);

  if (target === ROLES.SUPER_ADMIN && actor !== ROLES.SUPER_ADMIN) {
    throw new AuthorizationError('Only Super Admin can manage Super Admin accounts');
  }
  if ((target === ROLES.CEO || target === ROLES.MANAGER) && actor !== ROLES.SUPER_ADMIN) {
    throw new AuthorizationError('Only Super Admin can create or modify CEO or Manager accounts');
  }
  if (target === ROLES.HR && !isManagementRole(actor)) {
    throw new AuthorizationError('HR cannot create or modify HR or management accounts');
  }
}

export async function listUsers(req, res) {
  const actorRole = normalizeRole(req.user.role);
  const filter = {};
  if (actorRole !== ROLES.SUPER_ADMIN) {
    filter.role = { $ne: 'super_admin' };
  }
  if (req.query.role) {
    filter.role = req.query.role;
  }
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { username: rx }, { employeeId: rx }];
  }

  const users = await User.find(filter).sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: users.map((u) => ({ ...u, role: normalizeRole(u.role) })),
  });
}

export async function createUserAccount(req, res) {
  const {
    email,
    username,
    password,
    name,
    role = 'employee',
    designation = '',
    department = '',
    employeeId = null,
    branchIds = ['ALL'],
    sendActivationEmail = false,
  } = req.body;

  const targetRole = normalizeRole(role);
  assertCanManageTargetRole(req.user.role, targetRole);

  let resolvedEmployeeId = employeeId ? String(employeeId).trim() : undefined;
  if (!resolvedEmployeeId) {
    const prefix =
      targetRole === ROLES.CEO
        ? 'KB-CEO'
        : targetRole === ROLES.MANAGER
        ? 'KB-MGR'
        : targetRole === ROLES.HR
        ? 'KB-HR'
        : 'KB-EMP';
    let seq = (await User.countDocuments()) + 1;
    do {
      resolvedEmployeeId = `${prefix}-${String(seq).padStart(3, '0')}`;
      seq += 1;
    } while (
      (await Employee.exists({ employeeId: resolvedEmployeeId })) ||
      (await User.exists({ employeeId: resolvedEmployeeId }))
    );
  }

  const normalizedEmail =
    String(email || '').toLowerCase().trim() ||
    `${resolvedEmployeeId.toLowerCase()}@klubnikabytes.local`;
  const normalizedUsername = username
    ? String(username).toLowerCase().trim()
    : resolvedEmployeeId.toLowerCase();

  const conflict = await User.findOne({
    $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
  }).lean();
  if (conflict) {
    throw new ConflictError('A user with this email or username already exists');
  }

  const initialPass = password ? String(password) : generateReadablePassword();
  const passwordHash = await User.hashPassword(initialPass);

  let rawActivationToken = null;
  let activationTokenHash = null;
  let activationExpiresAt = null;
  if (sendActivationEmail) {
    rawActivationToken = crypto.randomBytes(32).toString('hex');
    activationTokenHash = hashToken(rawActivationToken);
    activationExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  }

  const user = await User.create({
    email: normalizedEmail,
    username: normalizedUsername,
    employeeId: resolvedEmployeeId,
    passwordHash,
    issuedPasswordEncrypted:
      targetRole === ROLES.SUPER_ADMIN ? null : encryptText(initialPass, env.JWT_SECRET),
    name: name.trim(),
    role: targetRole,
    branchIds: Array.isArray(branchIds) && branchIds.length ? branchIds : ['ALL'],
    isActive: true,
    isActivated: true,
    activationTokenHash,
    activationExpiresAt,
    mustChangePassword: Boolean(!password),
  });

  const resolvedDepartment =
    department.trim() ||
    (targetRole === ROLES.CEO || targetRole === ROLES.MANAGER
      ? 'Executive & Management'
      : targetRole === ROLES.HR
      ? 'Human Resources'
      : 'General');
  const resolvedDesignation =
    designation.trim() ||
    (targetRole === ROLES.CEO
      ? 'Chief Executive Officer'
      : targetRole === ROLES.MANAGER
      ? 'Manager'
      : targetRole === ROLES.HR
      ? 'HR Executive'
      : 'Staff');

  if (resolvedEmployeeId) {
    const existingEmp = await Employee.findOne({ employeeId: resolvedEmployeeId });
    if (!existingEmp) {
      await Employee.create({
        employeeId: resolvedEmployeeId,
        employeeName: name.trim(),
        officialEmail: normalizedEmail,
        department: resolvedDepartment,
        designation: resolvedDesignation,
        branch: 'HQ-MAIN',
        userId: user._id,
        assignedRole: targetRole,
        joiningDate: new Date(),
      });
    } else {
      existingEmp.userId = user._id;
      existingEmp.assignedRole = targetRole;
      existingEmp.department = resolvedDepartment;
      existingEmp.designation = resolvedDesignation;
      if (!existingEmp.officialEmail) existingEmp.officialEmail = normalizedEmail;
      await existingEmp.save();
    }
  }

  let emailResult = null;
  if (rawActivationToken) {
    const link = `${env.APP_PUBLIC_URL}/activate-account?token=${rawActivationToken}`;
    emailResult = await sendMail({
      channel: 'APP_AUTH',
      to: normalizedEmail,
      subject: 'Welcome to KlubHRMS (a Klubnika Bytes (KB) Product) – Your Account Credentials',
      text: `Hello ${user.name},\n\nYour KlubHRMS — a Klubnika Bytes (KB) product — account (${targetRole.toUpperCase()}) has been created.\nEmployee ID: ${resolvedEmployeeId}\nDesignation: ${resolvedDesignation}\nEmail: ${normalizedEmail}\n\nSet a custom password anytime here:\n${link}`,
      html: `<p>Hello <strong>${user.name}</strong>,</p><p>Your <strong>KlubHRMS — a Klubnika Bytes (KB) product</strong> account (<strong>${targetRole.toUpperCase()}</strong>) has been created.</p><p>Employee ID: <strong>${resolvedEmployeeId}</strong><br/>Designation: <strong>${resolvedDesignation}</strong></p><p><a href="${link}">Set Custom Password</a></p>`,
      relatedRecordId: String(user._id),
    });
  }

  await recordAudit({
    req,
    action: 'USER_ACCOUNT_CREATED',
    resourceType: 'User',
    resourceId: user._id,
    details: { email: user.email, role: targetRole, designation: resolvedDesignation, employeeId: resolvedEmployeeId },
  });

  res.status(201).json({
    success: true,
    data: {
      user: user.toJSON(),
      generatedCredentials: {
        employeeId: resolvedEmployeeId,
        username: user.username,
        email: user.email,
        password: initialPass,
        designation: resolvedDesignation,
        department: resolvedDepartment,
        role: targetRole,
      },
      emailResult,
    },
  });
}

export async function updateUserAccount(req, res) {
  const user = await User.findById(req.params.id);
  if (!user) throw new NotFoundError('User not found');

  assertCanManageTargetRole(req.user.role, user.role);
  if (req.body.role) {
    assertCanManageTargetRole(req.user.role, req.body.role);
    user.role = normalizeRole(req.body.role);
  }

  if (req.body.name !== undefined) user.name = String(req.body.name).trim();
  if (req.body.username !== undefined) user.username = String(req.body.username).toLowerCase().trim() || undefined;
  if (req.body.email !== undefined) user.email = String(req.body.email).toLowerCase().trim();
  if (req.body.branchIds !== undefined && Array.isArray(req.body.branchIds)) {
    user.branchIds = req.body.branchIds;
  }
  if (req.body.isActive !== undefined) {
    if (String(user._id) === req.user.id && req.body.isActive === false) {
      throw new ValidationError('You cannot deactivate your own active account');
    }
    user.isActive = Boolean(req.body.isActive);
    if (!user.isActive) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }
  }
  if (req.body.newPassword) {
    user.passwordHash = await User.hashPassword(req.body.newPassword);
    user.issuedPasswordEncrypted =
      normalizeRole(user.role) === ROLES.SUPER_ADMIN
        ? null
        : encryptText(req.body.newPassword, env.JWT_SECRET);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
  }

  await user.save();

  await recordAudit({
    req,
    action: 'USER_ACCOUNT_UPDATED',
    resourceType: 'User',
    resourceId: user._id,
    details: { role: user.role, isActive: user.isActive },
  });

  res.json({ success: true, data: user.toJSON() });
}

export async function getAuditLogs(req, res) {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 40, 100);
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.resourceType) filter.resourceType = req.query.resourceType;

  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: logs,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  });
}

export async function getEmailLogs(req, res) {
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const logs = await EmailLog.find().sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ success: true, data: logs });
}

export async function getCompanySettings(_req, res) {
  let settings = await CompanySetting.findOne({ key: 'GLOBAL' }).lean();
  if (!settings) {
    settings = await CompanySetting.create({ key: 'GLOBAL' });
  }
  res.json({
    success: true,
    data: {
      settings,
      rolePermissions: ROLE_PERMISSION_MAP,
      allPermissions: Object.values(PERMISSIONS),
      roles: ALL_ROLE_VALUES,
    },
  });
}

export async function updateCompanySettings(req, res) {
  let settings = await CompanySetting.findOne({ key: 'GLOBAL' });
  if (!settings) settings = new CompanySetting({ key: 'GLOBAL' });

  const allowed = [
    'companyName',
    'brandName',
    'timezone',
    'defaultNoticePeriodDays',
    'defaultWeeklyOffs',
    'leaveApprovalPolicy',
    'authorizedSignatoryName',
    'authorizedSignatoryTitle',
    'companyAddress',
    'rolePermissionOverrides',
  ];
  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      settings[field] = req.body[field];
    }
  }
  await settings.save();

  await recordAudit({
    req,
    action: 'COMPANY_SETTINGS_UPDATED',
    resourceType: 'CompanySetting',
    resourceId: 'GLOBAL',
  });

  res.json({ success: true, data: settings });
}
