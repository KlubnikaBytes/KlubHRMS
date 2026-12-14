import mongoose from 'mongoose';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import BiometricDevice from '../models/BiometricDevice.js';
import DeviceLog from '../models/DeviceLog.js';
import env from '../config/env.js';
import { createTeamOfficeAdapter, Z900_PROTOCOL_INFO } from '../integrations/teamoffice/index.js';
import { processAttendanceTransaction } from '../services/attendanceService.js';
import {
  AuthorizationError,
  NotFoundError,
  ProtocolUnconfiguredError,
  ValidationError,
} from '../utils/errors.js';
import { assertBranchAccess, resolveBranchScope } from '../middleware/auth.js';
import { getTodayDateString } from '../utils/timezone.js';
import { escapeCsvCell } from '../utils/sanitize.js';
import { recordAudit } from '../services/auditService.js';
import { isHrOrManagement } from '../config/permissions.js';
import AttendanceRegularization from '../models/AttendanceRegularization.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import Employee from '../models/Employee.js';
import {
  getCompanyDailyAttendanceSummary,
  getEmployeeAttendanceSummary,
} from '../services/attendanceAnalyticsService.js';
import { notifyRoles, notifyUserByEmployeeId } from '../services/notificationService.js';

function buildAttendanceFilter(req) {
  const branchScope = resolveBranchScope(req, req.query.branchId || null);
  const filter = {};
  if (branchScope) filter.branchId = branchScope;

  if (!isHrOrManagement(req.user?.role)) {
    filter.employeeId = req.user?.employeeId || '__NONE__';
  } else if (req.query.employeeId) {
    filter.employeeId = req.query.employeeId;
  }

  if (req.query.includeTestData !== 'true') {
    filter.isTestData = false;
  }

  if (req.query.deviceId) filter.deviceId = req.query.deviceId;
  if (req.query.punchType) filter.punchType = req.query.punchType;
  if (req.query.verificationMethod) filter.verificationMethod = req.query.verificationMethod;
  if (req.query.isMapped !== undefined && req.query.isMapped !== '') {
    filter.isMapped = req.query.isMapped === 'true';
  }
  if (req.query.date) {
    filter.punchDate = req.query.date;
  } else if (req.query.fromDate || req.query.toDate) {
    filter.punchDate = {};
    if (req.query.fromDate) filter.punchDate.$gte = req.query.fromDate;
    if (req.query.toDate) filter.punchDate.$lte = req.query.toDate;
  }

  if (req.query.search) {
    const regex = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { employeeName: regex },
      { employeeId: regex },
      { deviceUserId: regex },
      { deviceName: regex },
    ];
  }

  return filter;
}

/**
 * Authenticated biometric device push endpoint.
 * Rejects payloads with 501 PROTOCOL_UNCONFIGURED unless DEVICE_PROTOCOL
 * is configured and DEVICE_PROTOCOL_VERIFIED=true.
 */
export async function devicePush(req, res) {
  const adapter = createTeamOfficeAdapter();
  const device = req.device;

  if (!adapter.isReady()) {
    await DeviceLog.create({
      deviceId: device.deviceId,
      branchId: device.branchId,
      eventType: 'protocol_unconfigured',
      level: 'warn',
      protocol: env.DEVICE_PROTOCOL,
      message: 'Received device push while Z900 protocol is unverified/unconfigured',
      ipAddress: req.ip,
    });

    throw new ProtocolUnconfiguredError(
      'TeamOffice Z900 device push endpoint is inactive until the actual device firmware protocol is verified.',
      {
        deviceProtocol: env.DEVICE_PROTOCOL,
        protocolVerified: env.DEVICE_PROTOCOL_VERIFIED,
        missingRequirements: Z900_PROTOCOL_INFO.missingHardwareRequirements,
      }
    );
  }

  const parsedItems = adapter.parseDevicePayload(req.body, device);
  const results = [];

  for (const item of parsedItems) {
    const outcome = await processAttendanceTransaction({
      device,
      deviceUserId: item.deviceUserId,
      timestamp: item.timestamp,
      punchType: item.punchType,
      verificationMethod: item.verificationMethod,
      authStatus: item.authStatus,
      deviceSerialNumber: item.deviceSerialNumber,
      eventSequenceId: item.eventSequenceId,
      rawTransaction: item.rawTransaction,
      source: 'biometric_device',
      isTestData: false,
      ipAddress: req.ip,
    });
    results.push({
      duplicate: outcome.duplicate,
      transactionId: outcome.transaction?._id,
      transactionHash: outcome.transaction?.transactionHash,
      syncStatus: outcome.transaction?.syncStatus,
    });
  }

  res.status(200).json({
    success: true,
    data: {
      processed: results.length,
      inserted: results.filter((r) => !r.duplicate).length,
      duplicatesIgnored: results.filter((r) => r.duplicate).length,
      results,
    },
  });
}

export async function listAttendance(req, res) {
  const filter = buildAttendanceFilter(req);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Number(req.query.limit) || 25, 200);

  const [records, total] = await Promise.all([
    AttendanceTransaction.find(filter)
      .sort({ punchTimestamp: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AttendanceTransaction.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: records,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
}

export async function getTodayAttendance(req, res) {
  req.query.date = getTodayDateString();
  return listAttendance(req, res);
}

export async function getEmployeeAttendance(req, res) {
  if (
    !isHrOrManagement(req.user.role) &&
    req.params.employeeId !== req.user.employeeId
  ) {
    throw new AuthorizationError('Employees can only view their own attendance records');
  }
  req.query.employeeId = req.params.employeeId;
  return listAttendance(req, res);
}

export async function getAttendanceByDateRange(req, res) {
  if (!req.query.fromDate || !req.query.toDate) {
    throw new ValidationError('fromDate and toDate (YYYY-MM-DD) query parameters are required');
  }
  return listAttendance(req, res);
}

export async function getAttendanceById(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    throw new ValidationError('Invalid attendance transaction ID');
  }
  const tx = await AttendanceTransaction.findById(req.params.id).lean();
  if (!tx) throw new NotFoundError('Attendance transaction not found');
  if (!isHrOrManagement(req.user.role)) {
    if (!req.user.employeeId || tx.employeeId !== req.user.employeeId) {
      throw new AuthorizationError('Employees can only view their own attendance records');
    }
  } else {
    assertBranchAccess(req, tx.branchId);
  }

  res.json({
    success: true,
    data: tx,
  });
}

export async function getMyAttendanceSummary(req, res) {
  if (
    !isHrOrManagement(req.user.role) &&
    req.query.employeeId &&
    req.query.employeeId !== req.user.employeeId
  ) {
    throw new AuthorizationError('Employees can only view their own attendance summary');
  }
  const targetEmployeeId =
    isHrOrManagement(req.user.role) && req.query.employeeId
      ? req.query.employeeId
      : req.user.employeeId;
  if (!targetEmployeeId) {
    throw new ValidationError('No employee profile linked to this account');
  }
  const data = await getEmployeeAttendanceSummary({
    employeeId: targetEmployeeId,
    month: req.query.month,
    year: req.query.year,
    includeTestData: req.query.includeTestData === 'true',
  });
  res.json({ success: true, data });
}

export async function getDailyAttendanceSummary(req, res) {
  const rows = await getCompanyDailyAttendanceSummary({
    date: req.query.date || getTodayDateString(),
    department: req.query.department || null,
    designation: req.query.designation || null,
    status: req.query.status || null,
    employeeId: req.query.employeeId || null,
    includeTestData: req.query.includeTestData === 'true',
  });
  res.json({ success: true, data: rows });
}

export async function createAttendanceRegularization(req, res) {
  const empId = req.user.employeeId;
  if (!empId) {
    throw new ValidationError('Employee ID is required to submit a regularization request');
  }
  const emp = await Employee.findOne({ employeeId: empId }).lean();
  const { date, requestedInTime = '', requestedOutTime = '', requestType = 'MISSING_PUNCH', reason } = req.body;

  const reg = await AttendanceRegularization.create({
    employeeId: empId,
    employeeName: emp?.employeeName || req.user.name,
    department: emp?.department || '',
    date,
    requestedInTime,
    requestedOutTime,
    requestType,
    reason,
  });

  await recordAudit({
    req,
    action: 'ATTENDANCE_REGULARIZATION_SUBMITTED',
    resourceType: 'AttendanceRegularization',
    resourceId: reg._id,
    details: { employeeId: empId, date, requestType },
  });

  await notifyRoles(['super_admin', 'ceo', 'manager', 'hr'], {
    title: 'Attendance Regularization Request',
    message: `${reg.employeeName} requested regularization for ${date} (${requestType})`,
    type: 'REGULARIZATION_UPDATE',
    relatedRecordId: String(reg._id),
    relatedRoute: '/live',
  });

  res.status(201).json({ success: true, data: reg });
}

export async function listAttendanceRegularizations(req, res) {
  const filter = {};
  if (!isHrOrManagement(req.user.role)) {
    filter.employeeId = req.user.employeeId || '__NONE__';
  } else if (req.query.employeeId) {
    filter.employeeId = req.query.employeeId;
  }
  if (req.query.status) filter.status = req.query.status;

  const rows = await AttendanceRegularization.find(filter).sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: rows });
}

export async function decideAttendanceRegularization(req, res) {
  const { decision, remarks = '' } = req.body;
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new ValidationError('Decision must be APPROVED or REJECTED');
  }

  const updated = await AttendanceRegularization.findOneAndUpdate(
    { _id: req.params.id, status: 'PENDING' },
    {
      $set: {
        status: decision,
        reviewedBy: req.user.id,
        reviewedByName: req.user.name,
        reviewedByRole: req.user.role,
        reviewedAt: new Date(),
        remarks,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new ValidationError('Regularization request not found or already processed');
  }

  if (decision === 'APPROVED') {
    await AttendanceSummary.findOneAndUpdate(
      { employeeId: updated.employeeId, date: updated.date },
      {
        $set: {
          status: 'PRESENT',
          regularized: true,
          missingPunch: false,
          notes: `Regularized (${updated.requestType}) by ${req.user.name}: ${remarks}`,
        },
      },
      { upsert: true }
    );
  }

  await recordAudit({
    req,
    action: `ATTENDANCE_REGULARIZATION_${decision}`,
    resourceType: 'AttendanceRegularization',
    resourceId: updated._id,
    details: { employeeId: updated.employeeId, date: updated.date, remarks },
  });

  await notifyUserByEmployeeId(updated.employeeId, {
    title: `Attendance Regularization ${decision}`,
    message: `Your regularization request for ${updated.date} was ${decision.toLowerCase()}.`,
    type: 'REGULARIZATION_UPDATE',
    relatedRecordId: String(updated._id),
    relatedRoute: '/live',
  });

  res.json({ success: true, data: updated });
}

export async function createManualAttendance(req, res) {
  const {
    deviceId,
    deviceUserId,
    timestamp,
    punchType,
    verificationMethod = 'Manual',
    notes = 'Manual entry by administrator',
  } = req.body;

  const device = await BiometricDevice.findOne({ deviceId: deviceId.trim() });
  if (!device) {
    throw new NotFoundError(`Device '${deviceId}' not found`);
  }
  assertBranchAccess(req, device.branchId);

  const result = await processAttendanceTransaction({
    device,
    deviceUserId,
    timestamp,
    punchType,
    verificationMethod,
    authStatus: 'success',
    rawTransaction: {
      manualEntryBy: req.user.email,
      deviceId,
      deviceUserId,
      timestamp,
      punchType,
      notes,
    },
    source: 'manual_admin',
    isTestData: false,
    ipAddress: req.ip,
    notes,
  });

  await recordAudit({
    req,
    action: 'MANUAL_ATTENDANCE_CREATED',
    resourceType: 'AttendanceTransaction',
    resourceId: result.transaction?._id,
    branchId: device.branchId,
    details: { deviceId, deviceUserId, punchType, duplicate: result.duplicate },
  });

  res.status(result.duplicate ? 200 : 201).json({
    success: true,
    data: result.transaction,
    duplicate: result.duplicate,
  });
}

export async function simulatePunch(req, res) {
  if (env.NODE_ENV === 'production' || !env.SIMULATOR_ENABLED) {
    throw new AuthorizationError('Simulated punch endpoint is disabled in this environment');
  }

  const {
    deviceId,
    deviceUserId,
    timestamp = new Date().toISOString(),
    punchType = null,
    verificationMethod = 'Face',
  } = req.body;

  const device = await BiometricDevice.findOne({ deviceId: deviceId.trim() });
  if (!device) {
    throw new NotFoundError(`Device '${deviceId}' not found`);
  }
  assertBranchAccess(req, device.branchId);

  const result = await processAttendanceTransaction({
    device,
    deviceUserId,
    timestamp,
    punchType,
    verificationMethod,
    authStatus: 'success',
    rawTransaction: {
      simulated: true,
      label: 'TEST DATA',
      triggeredBy: req.user.email,
      deviceId: device.deviceId,
      deviceUserId,
      timestamp,
      punchType,
      verificationMethod,
    },
    source: 'test_simulator',
    isTestData: true,
    ipAddress: req.ip,
    notes: 'TEST DATA - Simulated Biometric Punch',
  });

  res.status(result.duplicate ? 200 : 201).json({
    success: true,
    data: result.transaction,
    duplicate: result.duplicate,
  });
}

export async function exportAttendanceCsv(req, res) {
  const filter = buildAttendanceFilter(req);
  const records = await AttendanceTransaction.find(filter)
    .sort({ punchTimestamp: -1 })
    .limit(10000)
    .lean();

  const headers = [
    'Transaction ID',
    'Employee Name',
    'Employee ID',
    'Device User ID',
    'Mapped',
    'Device Name',
    'Device ID',
    'Device Serial',
    'Branch',
    'Date',
    'Time',
    'Punch Type',
    'Punch Type Source',
    'Verification Method',
    'Sync Status',
    'Source',
    'Data Label',
  ];

  const rows = [headers.map(escapeCsvCell).join(',')];

  for (const r of records) {
    rows.push(
      [
        r._id,
        r.employeeName || 'Unmapped Device User ID',
        r.employeeId || '',
        r.deviceUserId,
        r.isMapped ? 'Yes' : 'No',
        r.deviceName || '',
        r.deviceId,
        r.deviceSerialNumber || '',
        r.branchId || '',
        r.punchDate,
        r.punchTime,
        r.punchType,
        r.punchTypeSource,
        r.verificationMethod,
        r.syncStatus,
        r.source,
        r.isTestData ? 'TEST DATA' : 'LIVE BIOMETRIC',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csv = rows.join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${getTodayDateString()}.csv"`);
  res.send(csv);
}
