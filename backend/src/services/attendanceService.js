import BiometricDevice from '../models/BiometricDevice.js';
import Employee from '../models/Employee.js';
import EmployeeDeviceMapping from '../models/EmployeeDeviceMapping.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import DeviceLog from '../models/DeviceLog.js';
import { computeTransactionHash } from '../utils/hash.js';
import { parseDeviceTimestamp, formatTimeInZone } from '../utils/timezone.js';
import { ValidationError } from '../utils/errors.js';
import { classifyPunch } from './classificationService.js';
import { emitBranchEvent, emitEmployeeEvent } from '../sockets/index.js';
import { markLocallyEmittedTx } from './cloudAttendanceWatcher.js';
import { normalizePunchType, normalizeVerificationMethod } from '../integrations/teamoffice/HttpPushAdapter.js';
import logger from '../utils/logger.js';

/**
 * Resolves employee from explicit device-user mapping first, falling back to
 * Employee.deviceUserId only if unambiguous, without ever fabricating names.
 */
async function resolveEmployeeMapping(deviceId, deviceUserId) {
  const mapping = await EmployeeDeviceMapping.findOne({
    deviceId,
    deviceUserId,
    isActive: true,
  }).lean();

  if (mapping) {
    const employee = await Employee.findOne({ employeeId: mapping.employeeId }).lean();
    if (employee) {
      return {
        isMapped: true,
        employee,
        employeeId: employee.employeeId,
        employeeName: employee.employeeName,
        branchId: mapping.branchId || employee.branch,
      };
    }
    return {
      isMapped: true,
      employee: null,
      employeeId: mapping.employeeId,
      employeeName: mapping.employeeName,
      branchId: mapping.branchId,
    };
  }

  const employeeByPin = await Employee.findOne({
    deviceUserId,
    status: 'active',
  }).lean();

  if (employeeByPin) {
    return {
      isMapped: true,
      employee: employeeByPin,
      employeeId: employeeByPin.employeeId,
      employeeName: employeeByPin.employeeName,
      branchId: employeeByPin.branch,
    };
  }

  return {
    isMapped: false,
    employee: null,
    employeeId: null,
    employeeName: 'Unmapped Device User ID',
    branchId: null,
  };
}

/**
 * Processes a single attendance transaction end-to-end:
 * validate -> hash -> resolve employee -> classify -> save -> log -> emit Socket.IO
 */
export async function processAttendanceTransaction({
  device,
  deviceUserId,
  timestamp,
  punchType = null,
  verificationMethod = 'Unknown',
  authStatus = 'unknown',
  deviceSerialNumber = null,
  eventSequenceId = null,
  rawTransaction,
  source = 'biometric_device',
  isTestData = false,
  ipAddress = null,
  notes = null,
}) {
  if (!deviceUserId) {
    throw new ValidationError('deviceUserId is required');
  }

  const parsedTime = parseDeviceTimestamp(timestamp);
  if (!parsedTime) {
    throw new ValidationError(`Invalid punch timestamp: '${timestamp}'`);
  }

  const normalizedMethod = normalizeVerificationMethod(verificationMethod);
  const explicitType =
    source === 'manual_admin' && ['IN', 'OUT', 'BREAK_IN', 'BREAK_OUT'].includes(punchType)
      ? punchType
      : normalizePunchType(punchType);

  const transactionHash = computeTransactionHash({
    deviceId: device.deviceId,
    deviceUserId: String(deviceUserId).trim(),
    punchTimestampISO: parsedTime.punchTimestampISO,
    punchType: explicitType || 'UNKNOWN',
    verificationMethod: normalizedMethod,
    eventSequenceId,
  });

  // Check duplicate proactively (exact hash OR same-second biometric punch regardless of vmode/verificationMethod)
  const existing = await AttendanceTransaction.findOne({
    $or: [
      { transactionHash },
      ...(source === 'biometric_device'
        ? [
            {
              deviceId: device.deviceId,
              deviceUserId: String(deviceUserId).trim(),
              punchTimestamp: parsedTime.punchTimestamp,
              isTestData,
            },
          ]
        : []),
    ],
  }).lean();
  if (existing) {
    if (existing.verificationMethod === 'Unknown' && normalizedMethod !== 'Unknown') {
      await AttendanceTransaction.updateOne(
        { _id: existing._id },
        { $set: { verificationMethod: normalizedMethod } }
      );
      existing.verificationMethod = normalizedMethod;
    }
    await DeviceLog.create({
      deviceId: device.deviceId,
      branchId: device.branchId,
      eventType: 'duplicate_rejected',
      level: 'warn',
      protocol: device.protocol,
      message: `Duplicate punch suppressed for deviceUserId=${deviceUserId} at ${parsedTime.punchDate} ${parsedTime.punchTime}`,
      ipAddress,
      metadata: { transactionHash, isTestData },
    });

    return {
      duplicate: true,
      transaction: existing,
    };
  }

  const mapping = await resolveEmployeeMapping(device.deviceId, String(deviceUserId).trim());

  let classified;
  if (source === 'manual_admin' && explicitType) {
    classified = { punchType: explicitType, punchTypeSource: 'manual' };
  } else {
    classified = await classifyPunch({
      explicitPunchType: explicitType,
      employee: mapping.employee,
      punchDate: parsedTime.punchDate,
      punchTimestamp: parsedTime.punchTimestamp,
      isTestData,
    });
  }

  const effectiveBranchId = device.branchId || mapping.branchId || 'DEFAULT';

  let saved;
  try {
    saved = await AttendanceTransaction.create({
      employeeId: mapping.employeeId,
      deviceUserId: String(deviceUserId).trim(),
      employeeName: mapping.employeeName,
      isMapped: mapping.isMapped,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      deviceSerialNumber: deviceSerialNumber || device.serialNumber || null,
      branchId: effectiveBranchId,
      punchTimestamp: parsedTime.punchTimestamp,
      punchDate: parsedTime.punchDate,
      punchTime: parsedTime.punchTime,
      punchType: classified.punchType,
      punchTypeSource: classified.punchTypeSource,
      verificationMethod: normalizedMethod,
      authStatus,
      rawTransaction: rawTransaction ?? { deviceUserId, timestamp, verificationMethod, punchType },
      receivedAt: new Date(),
      transactionHash,
      syncStatus: mapping.isMapped ? 'synced' : 'unmapped',
      source,
      isTestData,
      notes,
    });
  } catch (err) {
    if (err.code === 11000) {
      const dup = await AttendanceTransaction.findOne({ transactionHash }).lean();
      return { duplicate: true, transaction: dup };
    }
    throw err;
  }

  // Only mark device online on real biometric device communications (not simulator test runs)
  const now = new Date();
  if (!isTestData && source === 'biometric_device') {
    const previousStatus = device.status;
    await BiometricDevice.updateOne(
      { _id: device._id },
      {
        $set: {
          lastConnectedAt: now,
          lastSyncAt: now,
          status: 'online',
        },
      }
    );

    if (previousStatus !== 'online') {
      emitBranchEvent(effectiveBranchId, 'device:status', {
        deviceId: device.deviceId,
        deviceName: device.deviceName,
        branchId: effectiveBranchId,
        status: 'online',
        lastConnectedAt: now,
      });
    }
  }

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: effectiveBranchId,
    eventType: 'punch_received',
    level: mapping.isMapped ? 'info' : 'warn',
    protocol: device.protocol,
    message: `${isTestData ? '[TEST DATA] ' : ''}Punch received for ${mapping.employeeName} (deviceUserId=${deviceUserId})`,
    ipAddress,
    metadata: {
      transactionId: saved._id,
      employeeId: mapping.employeeId,
      punchType: saved.punchType,
      verificationMethod: saved.verificationMethod,
      isMapped: mapping.isMapped,
      isTestData,
    },
  });

  const socketPayload = {
    ...saved.toJSON(),
    displayTime: formatTimeInZone(saved.punchTimestamp),
  };

  markLocallyEmittedTx(saved._id);
  emitBranchEvent(effectiveBranchId, 'attendance:new-punch', socketPayload);
  if (saved.employeeId) {
    emitEmployeeEvent(saved.employeeId, 'attendance:new-punch', socketPayload);
  }
  emitBranchEvent(effectiveBranchId, 'attendance:sync', {
    deviceId: device.deviceId,
    branchId: effectiveBranchId,
    syncedAt: now,
    count: 1,
    isTestData,
  });

  logger.info('Attendance transaction recorded', {
    transactionId: saved._id,
    deviceId: device.deviceId,
    employeeId: saved.employeeId,
    isMapped: saved.isMapped,
    isTestData,
  });

  return {
    duplicate: false,
    transaction: saved,
  };
}
