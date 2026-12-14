import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import env from '../config/env.js';
import { getPermissionsForRole, isHrOrManagement, normalizeRole } from '../config/permissions.js';
import { isEmployeeItSupportAgent } from '../utils/itHelpdeskHelper.js';
import { isEmployeeHrSupportAgent } from '../utils/hrHelpdeskHelper.js';
import { getDirectReportsForActor } from '../utils/reportingManagerHelper.js';
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { hashToken } from '../utils/hash.js';
import { recordAudit } from '../services/auditService.js';
import { sendMail } from '../services/emailService.js';

function signAccessToken(user) {
  const normalizedRole = normalizeRole(user.role);
  return jwt.sign(
    {
      sub: String(user._id),
      email: user.email,
      username: user.username || null,
      employeeId: user.employeeId || null,
      name: user.name,
      role: normalizedRole,
      tv: user.tokenVersion || 0,
      branchIds: user.branchIds,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

function signRefreshToken(user, sessionId, rememberMe = false) {
  return jwt.sign(
    {
      sub: String(user._id),
      sid: sessionId,
      tv: user.tokenVersion || 0,
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: rememberMe ? env.JWT_REFRESH_EXPIRES_IN : '24h' }
  );
}

function getCookieOptions() {
  const isProd = env.NODE_ENV === 'production';
  const sameSite = env.COOKIE_SAMESITE || 'lax';
  return {
    httpOnly: true,
    sameSite,
    secure: isProd || sameSite === 'none',
  };
}

function setAuthCookies(res, accessToken, refreshToken, rememberMe = false) {
  const base = getCookieOptions();
  res.cookie('kb_access_token', accessToken, {
    ...base,
    maxAge: 12 * 60 * 60 * 1000,
  });
  res.cookie('kb_refresh_token', refreshToken, {
    ...base,
    maxAge: rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000,
  });
}

function formatUserResponse(userDoc, linkedEmployee = null, reportingTeam = null) {
  const obj = typeof userDoc.toJSON === 'function' ? userDoc.toJSON() : { ...userDoc };
  const normalizedRole = normalizeRole(obj.role);
  const isItSupportAgent = isEmployeeItSupportAgent(linkedEmployee);
  const canManageItHelpdesk = isHrOrManagement(normalizedRole) || isItSupportAgent;
  const isHrSupportAgent = isEmployeeHrSupportAgent(linkedEmployee);
  const canManageHrHelpdesk = isHrOrManagement(normalizedRole) || isHrSupportAgent;
  const directReportIds = reportingTeam?.directReportIds || [];
  const directReports = reportingTeam?.directReports || [];
  return {
    ...obj,
    role: normalizedRole,
    rawRole: obj.role,
    isItSupportAgent,
    canManageItHelpdesk,
    isHrSupportAgent,
    canManageHrHelpdesk,
    directReportIds,
    directReports,
    directReportCount: directReportIds.length,
    isReportingManager: directReportIds.length > 0,
    permissions: getPermissionsForRole(normalizedRole),
  };
}

export async function getBootstrapStatus(_req, res) {
  const count = await User.countDocuments();
  res.json({
    success: true,
    data: {
      hasAdminUser: count > 0,
    },
  });
}

export async function registerUser(req, res) {
  const existingUsers = await User.countDocuments();

  // Once an initial admin exists, only super_admin can create via /auth/register
  if (existingUsers > 0) {
    if (!req.user || req.user.role !== 'super_admin') {
      throw new AuthorizationError('Only super_admin can create additional user accounts');
    }
  }

  const { email, password, name, role, branchIds, username, employeeId } = req.body;
  const normalizedEmail = String(email).toLowerCase().trim();

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new ConflictError(`User with email '${normalizedEmail}' already exists`);
  }

  const passwordHash = await User.hashPassword(password);
  const assignedRole = existingUsers === 0 ? 'super_admin' : normalizeRole(role || 'hr');
  const assignedBranches =
    existingUsers === 0 ? ['ALL'] : Array.isArray(branchIds) && branchIds.length ? branchIds : ['ALL'];

  const user = await User.create({
    email: normalizedEmail,
    username: username ? String(username).toLowerCase().trim() : undefined,
    employeeId: employeeId ? String(employeeId).trim() : undefined,
    passwordHash,
    name: name.trim(),
    role: assignedRole,
    branchIds: assignedBranches,
    isActive: true,
    isActivated: true,
  });

  await recordAudit({
    req,
    action: existingUsers === 0 ? 'INITIAL_ADMIN_SETUP' : 'USER_CREATED',
    resourceType: 'User',
    resourceId: user._id,
    details: { email: user.email, role: user.role, branchIds: user.branchIds },
  });

  const sessionId = crypto.randomUUID();
  const token = signAccessToken(user);
  const refreshToken = signRefreshToken(user, sessionId, false);
  setAuthCookies(res, token, refreshToken, false);

  res.status(201).json({
    success: true,
    data: {
      user: formatUserResponse(user),
      token,
    },
  });
}

export async function login(req, res) {
  const rawIdentifier = req.body.identifier ?? req.body.email;
  const { password, rememberMe = false } = req.body;
  if (!rawIdentifier || !password) {
    throw new ValidationError('Email / Employee ID / Username and password are required');
  }

  const idTrimmed = String(rawIdentifier).trim();
  const idLower = idTrimmed.toLowerCase();

  const user = await User.findOne({
    $or: [
      { email: idLower },
      { username: idLower },
      { employeeId: idTrimmed },
    ],
  }).select('+passwordHash +loginHistory +sessions');

  if (!user) {
    throw new AuthenticationError('Invalid credentials');
  }

  if (!user.isActive) {
    throw new AuthenticationError('Account is deactivated. Contact HR or Super Admin.');
  }

  const valid = await user.verifyPassword(password);
  if (!valid) {
    user.loginHistory = [
      { timestamp: new Date(), ipAddress: req.ip, userAgent: req.headers['user-agent'] || '', success: false },
      ...(user.loginHistory || []),
    ].slice(0, 50);
    await user.save();
    throw new AuthenticationError('Invalid credentials');
  }

  const sessionId = crypto.randomUUID();
  const token = signAccessToken(user);
  const refreshToken = signRefreshToken(user, sessionId, Boolean(rememberMe));
  const expiresAt = new Date(
    Date.now() + (rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000)
  );

  user.lastLoginAt = new Date();
  user.loginHistory = [
    { timestamp: new Date(), ipAddress: req.ip, userAgent: req.headers['user-agent'] || '', success: true },
    ...(user.loginHistory || []),
  ].slice(0, 50);

  const activeSessions = (user.sessions || []).filter((s) => s.expiresAt > new Date()).slice(0, 9);
  user.sessions = [
    {
      sessionId,
      refreshTokenHash: hashToken(refreshToken),
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip,
      rememberMe: Boolean(rememberMe),
      expiresAt,
    },
    ...activeSessions,
  ];
  await user.save();

  setAuthCookies(res, token, refreshToken, Boolean(rememberMe));

  await recordAudit({
    req: { ...req, user: { id: user._id, email: user.email, role: user.role } },
    action: 'USER_LOGIN',
    resourceType: 'User',
    resourceId: user._id,
  });

  const [linkedEmployee, reportingTeam] = await Promise.all([
    user.employeeId
      ? Employee.findOne({ employeeId: user.employeeId })
          .select('department departments designation designations isItHelpdeskAgent isHrHelpdeskAgent assignedRole')
          .lean()
      : null,
    user.employeeId ? getDirectReportsForActor(user.employeeId) : null,
  ]);

  res.json({
    success: true,
    data: {
      user: formatUserResponse(user, linkedEmployee, reportingTeam),
      token,
      refreshToken,
    },
  });
}

export async function refreshSession(req, res) {
  const incomingRefresh = req.cookies?.kb_refresh_token || req.body?.refreshToken;
  if (!incomingRefresh) {
    throw new AuthenticationError('Refresh token missing');
  }

  let decoded;
  try {
    decoded = jwt.verify(incomingRefresh, env.JWT_REFRESH_SECRET);
  } catch {
    throw new AuthenticationError('Invalid or expired refresh token');
  }

  const user = await User.findById(decoded.sub).select('+sessions');
  if (!user || !user.isActive) {
    throw new AuthenticationError('User account inactive');
  }

  const incomingHash = hashToken(incomingRefresh);
  const sessionIdx = (user.sessions || []).findIndex(
    (s) => s.sessionId === decoded.sid && s.refreshTokenHash === incomingHash && s.expiresAt > new Date()
  );
  if (sessionIdx === -1) {
    throw new AuthenticationError('Session revoked or expired');
  }

  const rememberMe = Boolean(user.sessions[sessionIdx].rememberMe);
  const newSessionId = crypto.randomUUID();
  const newAccessToken = signAccessToken(user);
  const newRefreshToken = signRefreshToken(user, newSessionId, rememberMe);

  user.sessions[sessionIdx] = {
    sessionId: newSessionId,
    refreshTokenHash: hashToken(newRefreshToken),
    userAgent: req.headers['user-agent'] || user.sessions[sessionIdx].userAgent,
    ipAddress: req.ip,
    rememberMe,
    expiresAt: new Date(Date.now() + (rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000)),
  };
  await user.save();

  setAuthCookies(res, newAccessToken, newRefreshToken, rememberMe);

  const [linkedEmployee, reportingTeam] = await Promise.all([
    user.employeeId
      ? Employee.findOne({ employeeId: user.employeeId })
          .select('department departments designation designations isItHelpdeskAgent isHrHelpdeskAgent assignedRole')
          .lean()
      : null,
    user.employeeId ? getDirectReportsForActor(user.employeeId) : null,
  ]);

  res.json({
    success: true,
    data: {
      user: formatUserResponse(user, linkedEmployee, reportingTeam),
      token: newAccessToken,
      refreshToken: newRefreshToken,
    },
  });
}

export async function logout(req, res) {
  const incomingRefresh = req.cookies?.kb_refresh_token || req.body?.refreshToken;
  if (incomingRefresh && req.user?.id) {
    const incomingHash = hashToken(incomingRefresh);
    await User.updateOne(
      { _id: req.user.id },
      { $pull: { sessions: { refreshTokenHash: incomingHash } } }
    );
  }
  const base = getCookieOptions();
  res.clearCookie('kb_access_token', base);
  res.clearCookie('kb_refresh_token', base);
  res.json({ success: true, message: 'Logged out' });
}

export async function getCurrentUser(req, res) {
  const user = await User.findById(req.user.id);
  if (!user || !user.isActive) {
    throw new AuthenticationError('User account no longer active');
  }
  const [employee, reportingTeam] = await Promise.all([
    user.employeeId ? Employee.findOne({ employeeId: user.employeeId }).lean() : null,
    user.employeeId ? getDirectReportsForActor(user.employeeId) : null,
  ]);

  res.json({
    success: true,
    data: {
      ...formatUserResponse(user, employee, reportingTeam),
      employeeProfile: employee,
    },
  });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user.id).select('+passwordHash +sessions');
  if (!user || !user.isActive) {
    throw new AuthenticationError('User not found or inactive');
  }

  const valid = await user.verifyPassword(currentPassword);
  if (!valid) {
    throw new AuthenticationError('Current password is incorrect');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.issuedPasswordEncrypted = null;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.sessions = [];
  await user.save();

  await recordAudit({
    req,
    action: 'PASSWORD_CHANGED',
    resourceType: 'User',
    resourceId: user._id,
  });

  const sessionId = crypto.randomUUID();
  const token = signAccessToken(user);
  const refreshToken = signRefreshToken(user, sessionId, false);
  setAuthCookies(res, token, refreshToken, false);

  res.json({
    success: true,
    message: 'Password updated successfully',
    data: { token },
  });
}

export async function forgotPassword(req, res) {
  const identifier = String(req.body.email || req.body.identifier || '').trim();
  const user = await User.findOne({
    $or: [
      { email: identifier.toLowerCase() },
      { username: identifier.toLowerCase() },
      { employeeId: identifier },
    ],
  });

  // Always respond identically to avoid account enumeration
  if (user && user.isActive) {
    const rawToken = crypto.randomBytes(32).toString('hex');
    user.passwordResetTokenHash = hashToken(rawToken);
    user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    const resetLink = `${env.APP_PUBLIC_URL}/reset-password?token=${rawToken}`;
    await sendMail({
      channel: 'APP_AUTH',
      to: user.email,
      subject: 'KlubHRMS (a Klubnika Bytes (KB) Product) Password Reset Request',
      text: `Hello ${user.name},\n\nReset your KlubHRMS — a Klubnika Bytes (KB) product — password using the link below (valid for 1 hour):\n${resetLink}\n\nIf you did not request this, ignore this email.\n\nRegards,\nKlubHRMS — a Klubnika Bytes (KB) product`,
      html: `<p>Hello <strong>${user.name}</strong>,</p><p>Reset your <strong>KlubHRMS — a Klubnika Bytes (KB) product</strong> password using the link below (valid for 1 hour):</p><p><a href="${resetLink}">${resetLink}</a></p>`,
      relatedRecordId: String(user._id),
    });
  }

  res.json({
    success: true,
    message: 'If a matching active account exists, a password reset link has been emailed.',
  });
}

export async function resetPassword(req, res) {
  const { token, newPassword } = req.body;
  const tokenHash = hashToken(String(token).trim());

  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +passwordResetTokenHash +passwordResetExpiresAt +sessions');

  if (!user || !user.isActive) {
    throw new ValidationError('Invalid or expired password reset token');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.issuedPasswordEncrypted = null;
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.sessions = [];
  await user.save();

  await recordAudit({
    req: { ...req, user: { id: user._id, email: user.email, role: user.role } },
    action: 'PASSWORD_RESET_COMPLETED',
    resourceType: 'User',
    resourceId: user._id,
  });

  res.json({ success: true, message: 'Password reset successful. You may now sign in.' });
}

export async function activateAccount(req, res) {
  const { token, newPassword } = req.body;
  const tokenHash = hashToken(String(token).trim());

  const user = await User.findOne({
    activationTokenHash: tokenHash,
    activationExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +activationTokenHash +activationExpiresAt');

  if (!user) {
    throw new ValidationError('Invalid or expired account activation token');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.issuedPasswordEncrypted = null;
  user.activationTokenHash = null;
  user.activationExpiresAt = null;
  user.isActivated = true;
  user.isActive = true;
  user.mustChangePassword = false;
  await user.save();

  await recordAudit({
    req: { ...req, user: { id: user._id, email: user.email, role: user.role } },
    action: 'ACCOUNT_ACTIVATED',
    resourceType: 'User',
    resourceId: user._id,
  });

  res.json({ success: true, message: 'Account activated successfully. You may now sign in.' });
}

export async function getMySessionsAndHistory(req, res) {
  const user = await User.findById(req.user.id).select('+sessions +loginHistory').lean();
  if (!user) throw new NotFoundError('User not found');

  res.json({
    success: true,
    data: {
      activeSessions: (user.sessions || [])
        .filter((s) => s.expiresAt > new Date())
        .map((s) => ({
          sessionId: s.sessionId,
          userAgent: s.userAgent,
          ipAddress: s.ipAddress,
          rememberMe: s.rememberMe,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
        })),
      loginHistory: user.loginHistory || [],
    },
  });
}
