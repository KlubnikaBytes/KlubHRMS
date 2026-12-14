import BiometricDevice from '../models/BiometricDevice.js';
import DeviceLog from '../models/DeviceLog.js';
import { emitBranchEvent } from '../sockets/index.js';
import logger from '../utils/logger.js';

let monitorTimer = null;

export async function checkStaleDevices(thresholdSec = 300) {
  const cutoff = new Date(Date.now() - thresholdSec * 1000);
  const staleDevices = await BiometricDevice.find({
    status: 'online',
    lastConnectedAt: { $lt: cutoff },
  });

  for (const device of staleDevices) {
    device.status = 'offline';
    await device.save();

    await DeviceLog.create({
      deviceId: device.deviceId,
      branchId: device.branchId,
      eventType: 'status_changed',
      level: 'warn',
      protocol: device.protocol,
      message: `Device marked offline after exceeding ${thresholdSec}s heartbeat threshold`,
    });

    emitBranchEvent(device.branchId, 'device:status', {
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      branchId: device.branchId,
      status: 'offline',
      lastConnectedAt: device.lastConnectedAt,
    });
  }

  return staleDevices.length;
}

export function startDeviceMonitor(thresholdSec = 300) {
  if (monitorTimer) return;
  const intervalMs = Math.max(30000, Math.min(thresholdSec * 500, 60000));
  monitorTimer = setInterval(() => {
    checkStaleDevices(thresholdSec).catch((err) => {
      logger.error('Device monitor sweep failed', { message: err.message });
    });
  }, intervalMs);
  monitorTimer.unref?.();
}

export function stopDeviceMonitor() {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}
