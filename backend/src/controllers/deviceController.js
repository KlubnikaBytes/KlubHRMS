import mongoose from 'mongoose';
import BiometricDevice from '../models/BiometricDevice.js';
import DeviceLog from '../models/DeviceLog.js';
import env from '../config/env.js';
import { createTeamOfficeAdapter } from '../integrations/teamoffice/index.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { generateSecureToken, hashToken } from '../utils/hash.js';
import { assertBranchAccess, resolveBranchScope } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { emitBranchEvent } from '../sockets/index.js';
import { setActiveZ900Host } from '../services/z900LanSyncService.js';

async function findDeviceByParam(idOrDeviceId) {
  const query = mongoose.isValidObjectId(idOrDeviceId)
    ? { $or: [{ _id: idOrDeviceId }, { deviceId: idOrDeviceId }] }
    : { deviceId: idOrDeviceId };
  const device = await BiometricDevice.findOne(query);
  if (!device) {
    throw new NotFoundError(`Biometric device '${idOrDeviceId}' not found`);
  }
  return device;
}

export async function registerDevice(req, res) {
  const {
    deviceId,
    deviceName,
    model = 'Z900',
    manufacturer = 'TeamOffice',
    serialNumber,
    ipAddress,
    connectionType = 'wifi',
    protocol = env.DEVICE_PROTOCOL,
    branchId,
    configuration = {},
  } = req.body;

  assertBranchAccess(req, branchId);

  const existing = await BiometricDevice.findOne({ deviceId: deviceId.trim() });
  if (existing) {
    throw new ConflictError(`Device with deviceId '${deviceId}' already exists`);
  }

  const rawDeviceToken = generateSecureToken(24);
  const deviceAuthTokenHash = hashToken(rawDeviceToken);

  const device = await BiometricDevice.create({
    deviceId: deviceId.trim(),
    deviceName: deviceName.trim(),
    model: model.trim(),
    manufacturer: manufacturer.trim(),
    serialNumber: serialNumber ? serialNumber.trim() : undefined,
    ipAddress: ipAddress ? ipAddress.trim() : null,
    connectionType,
    protocol,
    branchId: branchId.trim(),
    status: protocol === 'unconfigured' ? 'unconfigured' : 'offline',
    configuration: {
      timezone: env.TIMEZONE,
      pushPath: env.DEVICE_PUSH_PATH,
      heartbeatIntervalSec: 60,
      protocolVerified: protocol !== 'unconfigured' && env.DEVICE_PROTOCOL_VERIFIED,
      ...configuration,
    },
    deviceAuthTokenHash,
  });

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: device.branchId,
    eventType: 'registration',
    level: 'info',
    protocol: device.protocol,
    message: `Device '${device.deviceName}' (${device.manufacturer} ${device.model}) registered`,
    ipAddress: req.ip,
  });

  await recordAudit({
    req,
    action: 'DEVICE_REGISTERED',
    resourceType: 'BiometricDevice',
    resourceId: device.deviceId,
    branchId: device.branchId,
  });

  emitBranchEvent(device.branchId, 'device:status', {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    branchId: device.branchId,
    status: device.status,
    lastConnectedAt: device.lastConnectedAt,
  });

  res.status(201).json({
    success: true,
    data: {
      device: device.toJSON(),
      // Returned once at registration so administrator/sync-agent can store it securely
      deviceAuthToken: rawDeviceToken,
    },
  });
}

export async function listDevices(req, res) {
  const branchScope = resolveBranchScope(req, req.query.branchId || null);
  const filter = {};
  if (branchScope) filter.branchId = branchScope;
  if (req.query.status) filter.status = req.query.status;

  const devices = await BiometricDevice.find(filter).sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: devices,
  });
}

export async function getDevice(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);
  res.json({
    success: true,
    data: device.toJSON(),
  });
}

export async function updateDevice(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const updates = req.body;
  if (updates.branchId) {
    assertBranchAccess(req, updates.branchId);
  }

  const allowedFields = [
    'deviceName',
    'model',
    'manufacturer',
    'serialNumber',
    'ipAddress',
    'connectionType',
    'protocol',
    'branchId',
    'status',
  ];

  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      device[field] = updates[field];
    }
  }

  if (updates.configuration && typeof updates.configuration === 'object') {
    device.configuration = {
      ...(device.configuration || {}),
      ...updates.configuration,
    };
  }

  await device.save();
  if (updates.ipAddress && device.protocol === 'lan_sync_agent') {
    setActiveZ900Host(updates.ipAddress);
  }

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: device.branchId,
    eventType: 'config_updated',
    level: 'info',
    protocol: device.protocol,
    message: `Device configuration updated by ${req.user.email}`,
    ipAddress: req.ip,
  });

  await recordAudit({
    req,
    action: 'DEVICE_UPDATED',
    resourceType: 'BiometricDevice',
    resourceId: device.deviceId,
    branchId: device.branchId,
  });

  emitBranchEvent(device.branchId, 'device:status', {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    branchId: device.branchId,
    status: device.status,
    lastConnectedAt: device.lastConnectedAt,
  });

  res.json({
    success: true,
    data: device.toJSON(),
  });
}

export async function getDeviceStatus(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const adapter = createTeamOfficeAdapter();
  const capabilities = adapter.getCapabilities();

  res.json({
    success: true,
    data: {
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      branchId: device.branchId,
      status: device.status,
      protocol: device.protocol,
      lastConnectedAt: device.lastConnectedAt,
      lastSyncAt: device.lastSyncAt,
      adapterCapabilities: capabilities,
    },
  });
}

export async function getDeviceLogs(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const page = Math.max(Number(req.query.page) || 1, 1);

  const [logs, total] = await Promise.all([
    DeviceLog.find({ deviceId: device.deviceId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    DeviceLog.countDocuments({ deviceId: device.deviceId }),
  ]);

  res.json({
    success: true,
    data: logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
}

export async function testDeviceConnection(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const adapter = createTeamOfficeAdapter();
  const result = await adapter.testConnection(device);

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: device.branchId,
    eventType: 'connection_test',
    level: result.reachable ? 'info' : 'warn',
    protocol: device.protocol,
    message: result.message,
    ipAddress: req.ip,
    metadata: result,
  });

  res.json({
    success: true,
    data: result,
  });
}

export async function syncDeviceAttendance(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const adapter = createTeamOfficeAdapter();

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: device.branchId,
    eventType: 'sync_attempt',
    level: adapter.isReady() ? 'info' : 'warn',
    protocol: device.protocol,
    message: adapter.isReady()
      ? `Manual sync initiated by ${req.user.email}`
      : `Sync blocked: protocol '${adapter.protocolName}' is unverified/unconfigured`,
    ipAddress: req.ip,
  });

  const result = await adapter.syncTransactions(device);
  res.json({
    success: true,
    data: result,
  });
}

export async function rotateDeviceToken(req, res) {
  const device = await findDeviceByParam(req.params.id);
  assertBranchAccess(req, device.branchId);

  const rawDeviceToken = generateSecureToken(24);
  device.deviceAuthTokenHash = hashToken(rawDeviceToken);
  await device.save();
  if (updates.ipAddress && device.protocol === 'lan_sync_agent') {
    setActiveZ900Host(updates.ipAddress);
  }

  await recordAudit({
    req,
    action: 'DEVICE_TOKEN_ROTATED',
    resourceType: 'BiometricDevice',
    resourceId: device.deviceId,
    branchId: device.branchId,
  });

  res.json({
    success: true,
    data: {
      deviceId: device.deviceId,
      deviceAuthToken: rawDeviceToken,
    },
  });
}
