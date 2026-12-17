import { execFile, spawn } from 'child_process';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import env from '../config/env.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import BiometricDevice from '../models/BiometricDevice.js';
import DeviceLog from '../models/DeviceLog.js';
import Employee from '../models/Employee.js';
import EmployeeDeviceMapping from '../models/EmployeeDeviceMapping.js';
import { emitBranchEvent } from '../sockets/index.js';
import { computeTransactionHash, generateSecureToken, hashToken } from '../utils/hash.js';
import logger from '../utils/logger.js';
import { parseDeviceTimestamp } from '../utils/timezone.js';
import { processAttendanceTransaction } from './attendanceService.js';
import { classifyPunch } from './classificationService.js';
import { normalizePunchType, normalizeVerificationMethod } from '../integrations/teamoffice/HttpPushAdapter.js';
import { syncEmployeeDisplayName } from '../utils/syncEmployeeName.js';
import { markLocallyEmittedTx } from './cloudAttendanceWatcher.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_EXE_PATH = path.resolve(__dirname, '../../native/z900-bridge/Z900Bridge.exe');

let syncInFlight = null;
let watchProcess = null;
let watchRestartTimer = null;
let heartbeatTimer = null;
let periodicLogSyncTimer = null;
let periodicUserSyncTimer = null;
let watcherStopping = false;
let watcherConnected = false;
let watchQueue = Promise.resolve();
let activeZ900Host = env.Z900_HOST;
let consecutiveWatchFailures = 0;
let discoveryInFlight = null;

async function resolveTargetHost(hostOrIp) {
  const raw = String(hostOrIp || '').trim();
  if (!raw || /^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) return raw;
  try {
    const resolved = await dns.lookup(raw, { family: 4 });
    return resolved?.address || raw;
  } catch {
    return raw;
  }
}

export function setActiveZ900Host(hostOrIp) {
  if (!hostOrIp || !String(hostOrIp).trim()) return;
  activeZ900Host = String(hostOrIp).trim();
  consecutiveWatchFailures = 0;
  if (watchProcess && !watcherStopping) {
    try {
      watchProcess.kill();
    } catch {
      // watcher auto-restarts on activeZ900Host
    }
  }
}

function isCloudRelayActive(device) {
  if (!device?.lastConnectedAt) return false;
  const ageMs = Date.now() - new Date(device.lastConnectedAt).getTime();
  return ageMs <= (env.DEVICE_OFFLINE_THRESHOLD_SEC || 300) * 1000;
}

function probeTcpPort(host, port, timeoutMs = 350) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

function getLocalIpv4Prefixes() {
  const prefixes = new Set();
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (
        info.address.startsWith('192.168.') ||
        info.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(info.address)
      ) {
        const parts = info.address.split('.');
        prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
      }
    }
  }
  return Array.from(prefixes);
}

/**
 * Automatically scans the local /24 LAN subnets for the TeamOffice Z900 TCP port
 * so DHCP IP changes (e.g. 192.168.1.2 -> 192.168.1.4) heal without manual intervention.
 */
async function discoverZ900LanHost({
  port = env.Z900_PORT,
  machineNo = env.Z900_MACHINE_NO,
  password = env.Z900_PASSWORD,
  excludeIp = null,
  expectedSerial = null,
} = {}) {
  if (discoveryInFlight) return discoveryInFlight;

  discoveryInFlight = (async () => {
    const prefixes = getLocalIpv4Prefixes();
    const candidates = [];
    for (const prefix of prefixes) {
      for (let i = 1; i <= 254; i++) {
        const ip = `${prefix}.${i}`;
        if (ip !== excludeIp) candidates.push(ip);
      }
    }

    const openHosts = [];
    const batchSize = 64;
    for (let i = 0; i < candidates.length; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (ip) => ((await probeTcpPort(ip, port, 1500)) ? ip : null))
      );
      for (const hit of results) {
        if (hit) openHosts.push(hit);
      }
    }

    let fallback = null;
    for (const ip of openHosts) {
      try {
        const snap = await runZ900Bridge({
          ip,
          port,
          machineNo,
          password,
          skipUsers: true,
          skipLogs: true,
        });
        if (expectedSerial && snap?.serialNumber === expectedSerial) {
          return { ip, snapshot: snap };
        }
        if (!fallback && snap?.serialNumber) {
          fallback = { ip, snapshot: snap };
        }
      } catch {
        // Ignore non-Z900 host listening on same port
      }
    }
    return fallback;
  })();

  try {
    return await discoveryInFlight;
  } finally {
    discoveryInFlight = null;
  }
}

/**
 * Executes the native SBXPCDLL64 bridge against the TeamOffice Z900 on the LAN.
 */
export async function runZ900Bridge({
  ip = env.Z900_HOST,
  port = env.Z900_PORT,
  machineNo = env.Z900_MACHINE_NO,
  password = env.Z900_PASSWORD,
  skipUsers = false,
  skipLogs = false,
} = {}) {
  if (!fs.existsSync(BRIDGE_EXE_PATH)) {
    throw new Error(`Z900 bridge executable not found at ${BRIDGE_EXE_PATH}`);
  }

  const resolvedIp = await resolveTargetHost(ip);
  const args = [
    '--ip',
    String(resolvedIp),
    '--port',
    String(port),
    '--machine',
    String(machineNo),
    '--password',
    String(password),
  ];
  if (skipUsers) args.push('--skip-users');
  if (skipLogs) args.push('--skip-logs');

  const { stdout } = await execFileAsync(BRIDGE_EXE_PATH, args, {
    windowsHide: true,
    timeout: 90000,
    maxBuffer: 32 * 1024 * 1024,
  });

  return JSON.parse(stdout);
}

/**
 * Ensures the physical Z900 terminal exists in BiometricDevice without manual UI registration.
 */
async function ensureZ900Device({
  targetDevice = null,
  serialNumber,
  productCode,
  ipAddress,
  port,
}) {
  let device = targetDevice;
  if (device && typeof device.save !== 'function' && device._id) {
    device = await BiometricDevice.findById(device._id);
  }
  if (!device && serialNumber) {
    device = await BiometricDevice.findOne({ serialNumber });
  }
  if (!device) {
    device = await BiometricDevice.findOne({ deviceId: env.Z900_DEVICE_ID });
  }

  const now = new Date();
  if (!device) {
    device = await BiometricDevice.create({
      deviceId: env.Z900_DEVICE_ID,
      deviceName: `TeamOffice ${productCode || 'Z900'} (${ipAddress})`,
      model: productCode || 'Z900',
      manufacturer: 'TeamOffice',
      serialNumber: serialNumber || undefined,
      ipAddress,
      connectionType: 'wifi',
      protocol: 'lan_sync_agent',
      branchId: env.Z900_BRANCH_ID,
      status: 'online',
      lastConnectedAt: now,
      lastSyncAt: now,
      configuration: {
        timezone: env.TIMEZONE,
        pushPath: env.DEVICE_PUSH_PATH,
        heartbeatIntervalSec: env.Z900_POLL_INTERVAL_SEC,
        protocolVerified: true,
        tcpPort: port,
        notes: 'Auto-registered via SBXPCDLL64 Wi-Fi LAN sync bridge',
      },
      deviceAuthTokenHash: hashToken(generateSecureToken(24)),
    });

    await DeviceLog.create({
      deviceId: device.deviceId,
      branchId: device.branchId,
      eventType: 'registration',
      level: 'info',
      protocol: device.protocol,
      message: `Auto-registered TeamOffice ${device.model} (SN=${serialNumber || 'N/A'}) at ${ipAddress}:${port}`,
      ipAddress,
    });

    emitBranchEvent(device.branchId, 'device:status', {
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      branchId: device.branchId,
      status: 'online',
      lastConnectedAt: now,
    });

    return device;
  }

  if (device.ipAddress !== ipAddress && (!device.deviceName || device.deviceName.includes(device.ipAddress))) {
    device.deviceName = `TeamOffice ${productCode || 'Z900'} (${ipAddress})`;
  }
  device.ipAddress = ipAddress;
  if (serialNumber && !device.serialNumber) {
    device.serialNumber = serialNumber;
  }
  if (productCode && !device.model) {
    device.model = productCode;
  }
  device.connectionType = 'wifi';
  device.protocol = 'lan_sync_agent';
  device.status = 'online';
  device.lastConnectedAt = now;
  device.configuration = {
    ...(device.configuration || {}),
    protocolVerified: true,
    tcpPort: port,
  };
  await device.save();

  return device;
}

/**
 * Auto-creates Employee and EmployeeDeviceMapping entries for device users not yet mapped,
 * and keeps existing mapped employee names synced with updates made directly on the Z900 terminal.
 */
async function syncDeviceUsers(device, users = []) {
  if (!users.length) return { createdEmployees: 0, createdMappings: 0, updatedNames: 0 };

  const existingMappings = await EmployeeDeviceMapping.find({
    deviceId: device.deviceId,
    isActive: true,
  }).lean();
  const mappingByPin = new Map(existingMappings.map((m) => [String(m.deviceUserId), m]));
  const mappedEmpIds = [...new Set(existingMappings.map((m) => m.employeeId).filter(Boolean))];
  const existingMappedEmployees = mappedEmpIds.length
    ? await Employee.find({ employeeId: { $in: mappedEmpIds } })
        .select('employeeId employeeName status')
        .lean()
    : [];
  const employeeById = new Map(existingMappedEmployees.map((e) => [e.employeeId, e]));

  let createdEmployees = 0;
  let createdMappings = 0;
  let updatedNames = 0;

  for (const user of users) {
    const deviceUserId = String(user.deviceUserId || '').trim();
    if (!deviceUserId) continue;

    const cleanName = String(user.name || '').replace(/\s+/g, ' ').trim();
    const hasRealDeviceName = Boolean(cleanName && !/^Device User \d+$/i.test(cleanName));
    const existingMapping = mappingByPin.get(deviceUserId);

    if (existingMapping) {
      const mappedEmp = employeeById.get(existingMapping.employeeId);
      if (mappedEmp && hasRealDeviceName && cleanName !== mappedEmp.employeeName) {
        await syncEmployeeDisplayName(mappedEmp.employeeId, cleanName);
        mappedEmp.employeeName = cleanName;
        updatedNames++;
      } else if (mappedEmp && existingMapping.employeeName !== mappedEmp.employeeName) {
        await EmployeeDeviceMapping.updateOne(
          { _id: existingMapping._id },
          { $set: { employeeName: mappedEmp.employeeName } }
        );
      }
      continue;
    }

    let employee = await Employee.findOne({ deviceUserId, status: 'active' });

    if (!employee) {
      const padded = deviceUserId.padStart(3, '0');
      let candidateEmpId = `EMP-${padded}`;
      const conflict = await Employee.exists({ employeeId: candidateEmpId });
      if (conflict) {
        candidateEmpId = `Z900-${deviceUserId}`;
      }

      employee = await Employee.create({
        employeeId: candidateEmpId,
        employeeName: cleanName || `Device User ${deviceUserId}`,
        department: 'General',
        designation: 'Staff',
        branch: device.branchId,
        deviceUserId,
        status: 'active',
      });
      createdEmployees++;
    } else if (hasRealDeviceName && cleanName !== employee.employeeName) {
      await syncEmployeeDisplayName(employee.employeeId, cleanName);
      employee.employeeName = cleanName;
      updatedNames++;
    }

    const newMapping = await EmployeeDeviceMapping.create({
      employeeId: employee.employeeId,
      deviceUserId,
      deviceId: device.deviceId,
      employeeName: employee.employeeName,
      branchId: device.branchId,
      isActive: true,
    });
    mappingByPin.set(deviceUserId, newMapping);
    employeeById.set(employee.employeeId, employee);
    createdMappings++;
  }

  if (updatedNames > 0) {
    emitBranchEvent(device.branchId, 'attendance:sync', {
      deviceId: device.deviceId,
      branchId: device.branchId,
      syncedAt: new Date(),
      updatedNames,
      isTestData: false,
    });
  }

  return { createdEmployees, createdMappings, updatedNames };
}

/**
 * Deduplicates and ingests raw Z900 log records into AttendanceTransaction.
 */
async function ingestDeviceLogs(device, logs = []) {
  if (!logs.length) {
    await BiometricDevice.updateOne(
      { _id: device._id },
      { $set: { lastConnectedAt: new Date(), lastSyncAt: new Date(), status: 'online' } }
    );
    return { totalOnDevice: 0, inserted: 0, duplicatesSkipped: 0 };
  }

  const seenHashes = new Set();
  const candidateByKey = new Map();
  const maxFutureMs = Date.now() + 24 * 60 * 60 * 1000;
  let corruptSkipped = 0;

  for (const raw of logs) {
    const deviceUserId = String(raw.deviceUserId || '').trim();
    const parsedTime = parseDeviceTimestamp(raw.timestamp);
    if (!deviceUserId || !parsedTime) continue;

    // Reject corrupted Z900 flash/RTC slots (e.g. year 2136-02-05 garbage records)
    const txMs = parsedTime.punchTimestamp.getTime();
    if (txMs > maxFutureMs || parsedTime.punchDate < '2020-01-01') {
      corruptSkipped++;
      continue;
    }

    const verificationMethod = normalizeVerificationMethod(raw.verificationMethod);
    const explicitType = normalizePunchType(raw.punchType);
    const transactionHash = computeTransactionHash({
      deviceId: device.deviceId,
      deviceUserId,
      punchTimestampISO: parsedTime.punchTimestampISO,
      punchType: explicitType || 'UNKNOWN',
      verificationMethod,
      eventSequenceId: null,
    });

    if (seenHashes.has(transactionHash)) continue;
    seenHashes.add(transactionHash);

    const punchKey = `${deviceUserId}|${parsedTime.punchTimestampISO}`;
    const existingCand = candidateByKey.get(punchKey);
    // Z900 ReadGLogWithPos can emit a paired photo/status event (e.g. vmode=23/Unknown)
    // at the exact same second as the real biometric event (vmode=1/Fingerprint); keep the richer one.
    if (existingCand) {
      if (existingCand.verificationMethod === 'Unknown' && verificationMethod !== 'Unknown') {
        candidateByKey.set(punchKey, {
          raw,
          deviceUserId,
          parsedTime,
          verificationMethod,
          explicitType,
          transactionHash,
        });
      }
      continue;
    }

    candidateByKey.set(punchKey, {
      raw,
      deviceUserId,
      parsedTime,
      verificationMethod,
      explicitType,
      transactionHash,
    });
  }

  const candidates = Array.from(candidateByKey.values());

  if (corruptSkipped > 0) {
    logger.warn('Skipped corrupted or future-dated Z900 log records', {
      deviceId: device.deviceId,
      corruptSkipped,
    });
  }

  // Filter out punches already stored in MongoDB (by transactionHash OR same deviceUserId+timestamp)
  const existingHashes = new Set();
  const existingPunchKeys = new Set();
  const HASH_QUERY_CHUNK = 1000;
  for (let i = 0; i < candidates.length; i += HASH_QUERY_CHUNK) {
    const chunk = candidates.slice(i, i + HASH_QUERY_CHUNK);
    const chunkHashes = chunk.map((c) => c.transactionHash);
    const chunkTimestamps = chunk.map((c) => c.parsedTime.punchTimestamp);
    const [foundByHash, foundByTs] = await Promise.all([
      AttendanceTransaction.find({ transactionHash: { $in: chunkHashes } })
        .select('transactionHash')
        .lean(),
      AttendanceTransaction.find({
        deviceId: device.deviceId,
        isTestData: false,
        punchTimestamp: { $in: chunkTimestamps },
      })
        .select('_id deviceUserId punchTimestamp verificationMethod')
        .lean(),
    ]);
    for (const row of foundByHash) {
      existingHashes.add(row.transactionHash);
    }
    for (const row of foundByTs) {
      const key = `${row.deviceUserId}|${new Date(row.punchTimestamp).toISOString()}`;
      existingPunchKeys.add(key);
      // Upgrade 'Unknown' verificationMethod in place if the new read provides a known method
      if (row.verificationMethod === 'Unknown') {
        const better = candidateByKey.get(key);
        if (better && better.verificationMethod !== 'Unknown') {
          await AttendanceTransaction.updateOne(
            { _id: row._id },
            { $set: { verificationMethod: better.verificationMethod } }
          );
        }
      }
    }
  }

  const newCandidates = candidates.filter(
    (c) =>
      !existingHashes.has(c.transactionHash) &&
      !existingPunchKeys.has(`${c.deviceUserId}|${c.parsedTime.punchTimestampISO}`)
  );
  const duplicatesSkipped = candidates.length - newCandidates.length;

  if (newCandidates.length === 0) {
    await BiometricDevice.updateOne(
      { _id: device._id },
      { $set: { lastConnectedAt: new Date(), lastSyncAt: new Date(), status: 'online' } }
    );
    return { totalOnDevice: logs.length, inserted: 0, duplicatesSkipped };
  }

  // Small live delta: route through processAttendanceTransaction for full live Socket.IO toasts & DeviceLog entries
  if (newCandidates.length <= 25) {
    let inserted = 0;
    for (const item of newCandidates) {
      const outcome = await processAttendanceTransaction({
        device,
        deviceUserId: item.deviceUserId,
        timestamp: item.raw.timestamp,
        punchType: item.explicitType,
        verificationMethod: item.verificationMethod,
        authStatus: 'success',
        deviceSerialNumber: device.serialNumber,
        rawTransaction: item.raw,
        source: 'biometric_device',
        isTestData: false,
        ipAddress: device.ipAddress,
      });
      if (!outcome.duplicate) inserted++;
    }
    return { totalOnDevice: logs.length, inserted, duplicatesSkipped };
  }

  // Initial / bulk historical import: resolve mappings once and batch insert cleanly
  const mappings = await EmployeeDeviceMapping.find({ deviceId: device.deviceId, isActive: true }).lean();
  const mappingByPin = new Map(mappings.map((m) => [String(m.deviceUserId), m]));
  const empIds = [...new Set(mappings.map((m) => m.employeeId))];
  const employees = await Employee.find({ employeeId: { $in: empIds } }).lean();
  const employeeById = new Map(employees.map((e) => [e.employeeId, e]));

  const now = new Date();
  const docsToInsert = [];

  for (const item of newCandidates) {
    const mapping = mappingByPin.get(item.deviceUserId);
    const employee = mapping ? employeeById.get(mapping.employeeId) || null : null;
    const isMapped = Boolean(mapping);
    const employeeName = employee?.employeeName || mapping?.employeeName || 'Unmapped Device User ID';
    const employeeId = employee?.employeeId || mapping?.employeeId || null;

    let punchType = item.explicitType || 'UNKNOWN';
    let punchTypeSource = item.explicitType ? 'device_reported' : 'unclassified';

    if (!item.explicitType && employee?.shiftConfig?.autoClassifyPunch === true) {
      const classified = await classifyPunch({
        explicitPunchType: null,
        employee,
        punchDate: item.parsedTime.punchDate,
        punchTimestamp: item.parsedTime.punchTimestamp,
        isTestData: false,
      });
      punchType = classified.punchType;
      punchTypeSource = classified.punchTypeSource;
    }

    docsToInsert.push({
      employeeId,
      deviceUserId: item.deviceUserId,
      employeeName,
      isMapped,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      deviceSerialNumber: device.serialNumber || null,
      branchId: device.branchId,
      punchTimestamp: item.parsedTime.punchTimestamp,
      punchDate: item.parsedTime.punchDate,
      punchTime: item.parsedTime.punchTime,
      punchType,
      punchTypeSource,
      verificationMethod: item.verificationMethod,
      authStatus: 'success',
      rawTransaction: item.raw,
      receivedAt: now,
      transactionHash: item.transactionHash,
      syncStatus: isMapped ? 'synced' : 'unmapped',
      source: 'biometric_device',
      isTestData: false,
    });
  }

  let inserted = 0;
  const INSERT_CHUNK = 500;
  for (let i = 0; i < docsToInsert.length; i += INSERT_CHUNK) {
    const chunk = docsToInsert.slice(i, i + INSERT_CHUNK);
    try {
      const res = await AttendanceTransaction.insertMany(chunk, { ordered: false });
      for (const insertedDoc of res) markLocallyEmittedTx(insertedDoc._id);
      inserted += res.length;
    } catch (err) {
      if (err.insertedDocs) {
        for (const insertedDoc of err.insertedDocs) markLocallyEmittedTx(insertedDoc._id);
        inserted += err.insertedDocs.length;
      } else {
        throw err;
      }
    }
  }

  await BiometricDevice.updateOne(
    { _id: device._id },
    { $set: { lastConnectedAt: now, lastSyncAt: now, status: 'online' } }
  );

  await DeviceLog.create({
    deviceId: device.deviceId,
    branchId: device.branchId,
    eventType: 'sync_attempt',
    level: 'info',
    protocol: device.protocol,
    message: `LAN sync completed: ${inserted} new punches imported (${duplicatesSkipped} duplicates skipped)`,
    ipAddress: device.ipAddress,
    metadata: { totalOnDevice: logs.length, inserted, duplicatesSkipped },
  });

  emitBranchEvent(device.branchId, 'device:status', {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    branchId: device.branchId,
    status: 'online',
    lastConnectedAt: now,
  });

  emitBranchEvent(device.branchId, 'attendance:sync', {
    deviceId: device.deviceId,
    branchId: device.branchId,
    syncedAt: now,
    count: inserted,
    isTestData: false,
  });

  return { totalOnDevice: logs.length, inserted, duplicatesSkipped };
}

/**
 * Connects directly to the Z900 over LAN/Wi-Fi, auto-provisions device/users if missing,
 * and syncs all new attendance transactions into MongoDB.
 */
export async function syncZ900Attendance({
  targetDevice = null,
  skipUsers = false,
  allowLanDiscovery = true,
} = {}) {
  if (syncInFlight) {
    return syncInFlight;
  }

  const resumeWatcherAfter = Boolean(watchProcess);
  if (resumeWatcherAfter) {
    watcherStopping = true;
    watchProcess.kill();
    watchProcess = null;
    watcherConnected = false;
    await new Promise((r) => setTimeout(r, 300));
  }

  syncInFlight = (async () => {
    let ip = activeZ900Host || env.Z900_HOST || targetDevice?.ipAddress;
    const port = targetDevice?.configuration?.tcpPort || env.Z900_PORT;
    const machineNo = targetDevice?.configuration?.machineNumber || env.Z900_MACHINE_NO;
    const password = targetDevice?.configuration?.commPassword ?? env.Z900_PASSWORD;

    let snapshot;
    try {
      snapshot = await runZ900Bridge({ ip, port, machineNo, password, skipUsers });
    } catch (firstErr) {
      const storedDevice =
        targetDevice || (await BiometricDevice.findOne({ deviceId: env.Z900_DEVICE_ID }).lean());
      const fallbackIps = [storedDevice?.ipAddress, env.Z900_HOST].filter(
        (cand) => cand && cand !== ip
      );
      let connected = false;
      for (const altIp of fallbackIps) {
        try {
          snapshot = await runZ900Bridge({ ip: altIp, port, machineNo, password, skipUsers });
          ip = altIp;
          connected = true;
          break;
        } catch {
          // Try next known IP or full LAN scan
        }
      }

      if (!connected) {
        if (!allowLanDiscovery) throw firstErr;
        logger.warn('Z900 unreachable at configured IP; scanning LAN for DHCP change...', {
          failedIp: ip,
          port,
        });
        const discovered = await discoverZ900LanHost({
          port,
          machineNo,
          password,
          excludeIp: ip,
          expectedSerial: storedDevice?.serialNumber || null,
        });
        if (!discovered) throw firstErr;
        ip = discovered.ip;
        logger.info('Auto-discovered TeamOffice Z900 at new LAN IP', {
          ipAddress: ip,
          serialNumber: discovered.snapshot?.serialNumber,
        });
        snapshot = await runZ900Bridge({ ip, port, machineNo, password, skipUsers });
      }
    }

    activeZ900Host = ip;
    const device = await ensureZ900Device({
      targetDevice,
      serialNumber: snapshot.serialNumber,
      productCode: snapshot.productCode,
      ipAddress: ip,
      port,
    });

    const userSync = skipUsers
      ? { createdEmployees: 0, createdMappings: 0, updatedNames: 0, usersSkipped: true }
      : await syncDeviceUsers(device, snapshot.users);
    const logSync = await ingestDeviceLogs(device, snapshot.logs);

    logger.info('TeamOffice Z900 LAN sync completed', {
      deviceId: device.deviceId,
      serialNumber: device.serialNumber,
      ipAddress: ip,
      skipUsers,
      ...userSync,
      ...logSync,
    });

    return {
      deviceId: device.deviceId,
      serialNumber: device.serialNumber,
      ipAddress: ip,
      port,
      usersOnDevice: snapshot.users?.length || 0,
      ...userSync,
      ...logSync,
    };
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
    if (resumeWatcherAfter) {
      watcherStopping = false;
      const intervalMs = Math.max(500, Math.min(env.Z900_POLL_INTERVAL_SEC * 1000, 10000));
      spawnWatcher(intervalMs);
    }
  }
}

export async function probeZ900Connection(device = null) {
  let ip = activeZ900Host || env.Z900_HOST || device?.ipAddress;
  const port = device?.configuration?.tcpPort || env.Z900_PORT;
  const machineNo = device?.configuration?.machineNumber || env.Z900_MACHINE_NO;
  const password = device?.configuration?.commPassword ?? env.Z900_PASSWORD;

  let snapshot;
  try {
    snapshot = await runZ900Bridge({
      ip,
      port,
      machineNo,
      password,
      skipUsers: true,
      skipLogs: true,
    });
  } catch (err) {
    const discovered = await discoverZ900LanHost({
      port,
      machineNo,
      password,
      excludeIp: ip,
      expectedSerial: device?.serialNumber || null,
    });
    if (!discovered) {
      if (isCloudRelayActive(device)) {
        const agoSec = Math.max(
          1,
          Math.round((Date.now() - new Date(device.lastConnectedAt).getTime()) / 1000)
        );
        return {
          reachable: true,
          verified: true,
          protocol: 'lan_sync_agent',
          deviceId: device?.deviceId || env.Z900_DEVICE_ID,
          serialNumber: device?.serialNumber || null,
          productCode: device?.model || 'Z900',
          ipAddress: device?.ipAddress || ip,
          port,
          mode: 'cloud_atlas_relay',
          message: `Remote Cloud Atlas Relay Active — Z900 is syncing from the Office Agent (last heartbeat ${agoSec}s ago).`,
        };
      }
      throw err;
    }
    ip = discovered.ip;
    snapshot = discovered.snapshot;
    activeZ900Host = ip;
    await ensureZ900Device({
      targetDevice: device,
      serialNumber: snapshot.serialNumber,
      productCode: snapshot.productCode,
      ipAddress: ip,
      port,
    });
  }

  return {
    reachable: true,
    verified: true,
    protocol: 'lan_sync_agent',
    deviceId: device?.deviceId || env.Z900_DEVICE_ID,
    serialNumber: snapshot.serialNumber,
    productCode: snapshot.productCode,
    ipAddress: ip,
    port,
    mode: 'spxpcdll64_lan_tcp',
    message: `Connected to TeamOffice ${snapshot.productCode || 'Z900'} (SN ${snapshot.serialNumber}) at ${ip}:${port}.`,
  };
}

async function handleWatchedPunches(event) {
  const device =
    (event.serialNumber ? await BiometricDevice.findOne({ serialNumber: event.serialNumber }) : null) ||
    (await BiometricDevice.findOne({ deviceId: env.Z900_DEVICE_ID }));

  if (!device) {
    await syncZ900Attendance();
    return;
  }

  // If a newly enrolled user punches before user list was synced, refresh users from Z900 once
  const incomingPins = [...new Set((event.logs || []).map((l) => String(l.deviceUserId || '').trim()).filter(Boolean))];
  if (incomingPins.length > 0) {
    const existingCount = await EmployeeDeviceMapping.countDocuments({
      deviceId: device.deviceId,
      deviceUserId: { $in: incomingPins },
      isActive: true,
    });
    if (existingCount < incomingPins.length) {
      try {
        const userSnap = await runZ900Bridge({
          ip: device.ipAddress || env.Z900_HOST,
          port: device.configuration?.tcpPort || env.Z900_PORT,
          machineNo: device.configuration?.machineNumber || env.Z900_MACHINE_NO,
          password: device.configuration?.commPassword ?? env.Z900_PASSWORD,
          skipLogs: true,
        });
        await syncDeviceUsers(device, userSnap.users);
      } catch (err) {
        logger.warn('Failed to refresh users on live punch', { message: err.message });
      }
    }
  }

  const result = await ingestDeviceLogs(device, event.logs || []);
  if (result.inserted > 0) {
    logger.info('Live Z900 punch synced in real time', {
      deviceId: device.deviceId,
      inserted: result.inserted,
    });
  }
}

async function spawnWatcher(intervalMs) {
  if (watcherStopping || watchProcess) return;
  if (!fs.existsSync(BRIDGE_EXE_PATH)) {
    logger.error('Z900 bridge executable missing for live watcher', { path: BRIDGE_EXE_PATH });
    return;
  }

  const resolvedWatchIp = await resolveTargetHost(activeZ900Host || env.Z900_HOST);
  if (watcherStopping || watchProcess) return;

  const args = [
    '--watch',
    '--ip',
    String(resolvedWatchIp),
    '--port',
    String(env.Z900_PORT),
    '--machine',
    String(env.Z900_MACHINE_NO),
    '--password',
    String(env.Z900_PASSWORD),
    '--interval-ms',
    String(intervalMs),
  ];

  const child = spawn(BRIDGE_EXE_PATH, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  watchProcess = child;

  const rl = readline.createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }

    if (event.type === 'ready') {
      watcherConnected = true;
      consecutiveWatchFailures = 0;
      BiometricDevice.updateOne(
        {
          $or: [
            ...(event.serialNumber ? [{ serialNumber: event.serialNumber }] : []),
            { deviceId: env.Z900_DEVICE_ID },
          ],
        },
        { $set: { status: 'online', ipAddress: activeZ900Host, lastConnectedAt: new Date() } }
      ).catch(() => {});
    } else if (event.type === 'status') {
      watcherConnected = Boolean(event.connected);
      if (event.connected) {
        consecutiveWatchFailures = 0;
      } else {
        consecutiveWatchFailures += 1;
        if (consecutiveWatchFailures === 3 && !syncInFlight && !discoveryInFlight) {
          syncZ900Attendance().catch((err) => {
            logger.debug('Z900 unreachable on current network; relying on Cloud Atlas relay until back on office LAN or DDNS', {
              message: err.message,
            });
          });
        } else if (consecutiveWatchFailures > 20) {
          consecutiveWatchFailures = 4;
        }
      }
    } else if (event.type === 'punches' && Array.isArray(event.logs)) {
      watcherConnected = true;
      consecutiveWatchFailures = 0;
      watchQueue = watchQueue
        .then(() => handleWatchedPunches(event))
        .catch((err) => {
          logger.error('Failed to process live Z900 punch', { message: err.message });
        });
    }
  });

  child.stderr.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) logger.warn('Z900 live watcher stderr', { message: msg });
  });

  child.on('exit', (code) => {
    rl.close();
    watchProcess = null;
    watcherConnected = false;
    if (!watcherStopping) {
      logger.warn('Z900 live watcher exited; restarting in 3s', { code });
      watchRestartTimer = setTimeout(() => {
        watchRestartTimer = null;
        spawnWatcher(intervalMs);
      }, 3000);
      watchRestartTimer.unref?.();
    }
  });
}

export function startZ900Poller(intervalSec = env.Z900_POLL_INTERVAL_SEC) {
  if (watchProcess || heartbeatTimer) return;
  watcherStopping = false;
  const intervalMs = Math.max(500, Math.min(intervalSec * 1000, 10000));

  // Run initial catch-up sync first, then start the persistent live --watch stream
  syncZ900Attendance()
    .catch((err) => {
      logger.warn('Initial Z900 catch-up sync failed', { message: err.message });
    })
    .finally(() => {
      if (!watcherStopping) {
        spawnWatcher(intervalMs);
      }
    });

  heartbeatTimer = setInterval(() => {
    if (!watcherConnected) return;
    BiometricDevice.updateOne(
      { deviceId: env.Z900_DEVICE_ID },
      { $set: { lastConnectedAt: new Date(), status: 'online' } }
    ).catch(() => {});
  }, 60000);
  heartbeatTimer.unref?.();

  // Fast periodic log-only catch-up every 45s so any delayed or missed --watch punches sync promptly
  periodicLogSyncTimer = setInterval(() => {
    if (syncInFlight || discoveryInFlight || watcherStopping) return;
    syncZ900Attendance({ skipUsers: true, allowLanDiscovery: false }).catch((err) => {
      logger.warn('Periodic Z900 log catch-up failed', { message: err.message });
    });
  }, 45000);
  periodicLogSyncTimer.unref?.();

  // Periodically refresh Z900 machine users & logs so name edits on the machine auto-sync
  periodicUserSyncTimer = setInterval(() => {
    if (syncInFlight || discoveryInFlight || watcherStopping) return;
    if (!watcherConnected && consecutiveWatchFailures >= 3) {
      // Laptop is likely on another Wi-Fi/hotspot; avoid aggressive full-subnet scans while remote
      return;
    }
    syncZ900Attendance().catch((err) => {
      logger.warn('Periodic Z900 user/attendance sync failed', { message: err.message });
    });
  }, 120000);
  periodicUserSyncTimer.unref?.();
}

export function stopZ900Poller() {
  watcherStopping = true;
  watcherConnected = false;
  if (watchRestartTimer) {
    clearTimeout(watchRestartTimer);
    watchRestartTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (periodicLogSyncTimer) {
    clearInterval(periodicLogSyncTimer);
    periodicLogSyncTimer = null;
  }
  if (periodicUserSyncTimer) {
    clearInterval(periodicUserSyncTimer);
    periodicUserSyncTimer = null;
  }
  if (watchProcess) {
    watchProcess.kill();
    watchProcess = null;
  }
}
