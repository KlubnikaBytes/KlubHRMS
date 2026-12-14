import AttendanceTransaction from '../models/AttendanceTransaction.js';
import BiometricDevice from '../models/BiometricDevice.js';
import { emitBranchEvent, emitEmployeeEvent } from '../sockets/index.js';
import logger from '../utils/logger.js';

let watcherTimer = null;
let lastSeenTxTime = null;
let lastSeenDeviceUpdate = null;
const recentlyBroadcastedTxIds = new Set();

export function markLocallyEmittedTx(txId) {
  if (!txId) return;
  const key = String(txId);
  recentlyBroadcastedTxIds.add(key);
  if (recentlyBroadcastedTxIds.size > 500) {
    const first = recentlyBroadcastedTxIds.values().next().value;
    recentlyBroadcastedTxIds.delete(first);
  }
}

async function pollCloudAtlasUpdates() {
  if (!lastSeenTxTime) {
    lastSeenTxTime = new Date(Date.now() - 5000);
  }
  if (!lastSeenDeviceUpdate) {
    lastSeenDeviceUpdate = new Date(Date.now() - 5000);
  }

  // Detect any punches written into MongoDB Atlas by an external Office Z900 Agent or remote webhook
  const newTxs = await AttendanceTransaction.find({
    createdAt: { $gt: lastSeenTxTime },
    isTestData: false,
  })
    .sort({ createdAt: 1 })
    .limit(50)
    .lean();

  if (newTxs.length > 0) {
    lastSeenTxTime = new Date(newTxs[newTxs.length - 1].createdAt);
    const branches = new Set();

    for (const tx of newTxs) {
      const idKey = String(tx._id);
      if (recentlyBroadcastedTxIds.has(idKey)) continue;
      markLocallyEmittedTx(idKey);

      branches.add(tx.branchId);
      emitBranchEvent(tx.branchId, 'attendance:new-punch', tx);
      if (tx.employeeId) {
        emitEmployeeEvent(tx.employeeId, 'attendance:new-punch', tx);
      }
    }

    for (const branchId of branches) {
      emitBranchEvent(branchId, 'attendance:sync', {
        branchId,
        syncedAt: new Date(),
        count: newTxs.length,
        source: 'cloud_atlas_relay',
        isTestData: false,
      });
    }
  }

  const updatedDevices = await BiometricDevice.find({
    updatedAt: { $gt: lastSeenDeviceUpdate },
  })
    .sort({ updatedAt: 1 })
    .limit(20)
    .lean();

  if (updatedDevices.length > 0) {
    lastSeenDeviceUpdate = new Date(updatedDevices[updatedDevices.length - 1].updatedAt);
    for (const dev of updatedDevices) {
      emitBranchEvent(dev.branchId, 'device:status', {
        deviceId: dev.deviceId,
        deviceName: dev.deviceName,
        branchId: dev.branchId,
        status: dev.status,
        lastConnectedAt: dev.lastConnectedAt,
      });
    }
  }
}

export function startCloudAttendanceWatcher(intervalMs = 3000) {
  if (watcherTimer) return;
  lastSeenTxTime = new Date();
  lastSeenDeviceUpdate = new Date();

  watcherTimer = setInterval(() => {
    pollCloudAtlasUpdates().catch((err) => {
      logger.debug('Cloud Atlas relay poll tick error', { message: err?.message });
    });
  }, Math.max(1500, intervalMs));
  watcherTimer.unref?.();
}

export function stopCloudAttendanceWatcher() {
  if (watcherTimer) {
    clearInterval(watcherTimer);
    watcherTimer = null;
  }
}
