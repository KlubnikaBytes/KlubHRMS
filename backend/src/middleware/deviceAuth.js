import BiometricDevice from '../models/BiometricDevice.js';
import DeviceLog from '../models/DeviceLog.js';
import env from '../config/env.js';
import { AuthenticationError, NotFoundError } from '../utils/errors.js';
import { computeHmacSignature, hashToken, safeCompare } from '../utils/hash.js';
import { emitBranchEvent } from '../sockets/index.js';

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

/**
 * Authenticates incoming biometric device / sync-agent requests.
 * Supports:
 *  1. Per-device bearer/header token (`x-device-token` or `Authorization: Device <token>`)
 *     verified against hashed `BiometricDevice.deviceAuthTokenHash`, OR
 *  2. Shared `DEVICE_API_SECRET` (`x-device-secret`) OR HMAC signature (`x-device-signature` + `x-device-timestamp`)
 *     with replay protection.
 * Requires the target device to be registered in MongoDB (`deviceId` or `serialNumber`).
 */
export async function authenticateDevice(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const deviceToken =
      req.headers['x-device-token'] ||
      (authHeader.startsWith('Device ') ? authHeader.slice(7).trim() : null);
    const deviceSecret = req.headers['x-device-secret'];
    const signature = req.headers['x-device-signature'];
    const signatureTs = req.headers['x-device-timestamp'];

    const deviceId = req.body?.deviceId || req.headers['x-device-id'] || req.query?.deviceId;
    const serialNumber =
      req.body?.serialNumber || req.body?.deviceSerialNumber || req.query?.SN;

    if (!deviceId && !serialNumber) {
      throw new AuthenticationError('Device identification (deviceId or serialNumber) is required');
    }

    const query = deviceId ? { deviceId: String(deviceId).trim() } : { serialNumber: String(serialNumber).trim() };
    const device = await BiometricDevice.findOne(query).select('+deviceAuthTokenHash');

    if (!device) {
      throw new NotFoundError('Biometric device is not registered');
    }

    let authenticated = false;

    if (deviceToken && device.deviceAuthTokenHash) {
      const candidateHash = hashToken(String(deviceToken));
      authenticated = safeCompare(candidateHash, device.deviceAuthTokenHash);
    } else if (signature && signatureTs) {
      const tsMs = Number(signatureTs);
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > REPLAY_WINDOW_MS) {
        throw new AuthenticationError('Device request timestamp outside replay protection window');
      }
      const expectedSig = computeHmacSignature(req.body, env.DEVICE_API_SECRET, String(signatureTs));
      authenticated = safeCompare(String(signature), expectedSig);
    } else if (deviceSecret) {
      authenticated = safeCompare(String(deviceSecret), env.DEVICE_API_SECRET);
    }

    if (!authenticated) {
      await DeviceLog.create({
        deviceId: device.deviceId,
        branchId: device.branchId,
        eventType: 'auth_failed',
        level: 'error',
        protocol: device.protocol,
        message: 'Rejected unauthenticated or invalid device push attempt',
        ipAddress: req.ip,
      });

      emitBranchEvent(device.branchId, 'attendance:error', {
        deviceId: device.deviceId,
        branchId: device.branchId,
        type: 'auth_failed',
        message: `Authentication failed for device ${device.deviceId}`,
        timestamp: new Date().toISOString(),
      });

      throw new AuthenticationError('Invalid device credentials');
    }

    req.device = device;
    return next();
  } catch (err) {
    return next(err);
  }
}
