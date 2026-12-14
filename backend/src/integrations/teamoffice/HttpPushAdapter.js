import { BaseTeamOfficeAdapter } from './BaseAdapter.js';
import { ProtocolUnconfiguredError, ValidationError } from '../../utils/errors.js';

const VERIFICATION_METHOD_ALIASES = {
  fingerprint: 'Fingerprint',
  fp: 'Fingerprint',
  finger: 'Fingerprint',
  '1': 'Fingerprint',
  face: 'Face',
  facial: 'Face',
  '15': 'Face',
  rfid: 'RFID',
  card: 'RFID',
  '2': 'RFID',
  password: 'Password',
  pin: 'Password',
  '3': 'Password',
  manual: 'Manual',
};

const PUNCH_TYPE_ALIASES = {
  in: 'IN',
  checkin: 'IN',
  'check-in': 'IN',
  '0': 'IN',
  out: 'OUT',
  checkout: 'OUT',
  'check-out': 'OUT',
  '1': 'OUT',
  break_in: 'BREAK_IN',
  break_out: 'BREAK_OUT',
};

export function normalizeVerificationMethod(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return 'Unknown';
  const key = String(rawValue).trim().toLowerCase();
  return VERIFICATION_METHOD_ALIASES[key] || 'Unknown';
}

export function normalizePunchType(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null;
  const key = String(rawValue).trim().toLowerCase();
  return PUNCH_TYPE_ALIASES[key] || null;
}

/**
 * Configurable HTTP Push Adapter for TeamOffice Z900.
 * Activated only when DEVICE_PROTOCOL is 'http_push' or 'adms_push' AND
 * DEVICE_PROTOCOL_VERIFIED=true.
 */
export class HttpPushTeamOfficeAdapter extends BaseTeamOfficeAdapter {
  constructor(protocolName, envConfig) {
    super(protocolName, envConfig);
  }

  getCapabilities() {
    return {
      protocol: this.protocolName,
      verified: Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED),
      supportsDirectPush: Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED),
      supportsRemoteSyncPull: false,
      supportsConnectionProbe: true,
    };
  }

  parseDevicePayload(payload, device) {
    if (!this.isReady()) {
      throw new ProtocolUnconfiguredError(
        `DEVICE_PROTOCOL=${this.protocolName} requires DEVICE_PROTOCOL_VERIFIED=true after verifying Z900 firmware output.`
      );
    }

    if (!payload || typeof payload !== 'object') {
      throw new ValidationError('Invalid device transaction payload');
    }

    const records = Array.isArray(payload.transactions) ? payload.transactions : [payload];
    return records.map((item) => {
      const deviceUserId = item.deviceUserId ?? item.userId ?? item.user_id ?? item.pin;
      const timestamp =
        item.punchTimestamp ??
        item.timestamp ??
        (item.punchDate && item.punchTime ? `${item.punchDate} ${item.punchTime}` : null);

      if (!deviceUserId || !timestamp) {
        throw new ValidationError('Device payload must include deviceUserId and timestamp');
      }

      return {
        deviceId: item.deviceId || device?.deviceId,
        deviceSerialNumber: item.deviceSerialNumber || item.serialNumber || device?.serialNumber || null,
        deviceUserId: String(deviceUserId).trim(),
        timestamp,
        punchType: normalizePunchType(item.punchType ?? item.status),
        verificationMethod: normalizeVerificationMethod(item.verificationMethod ?? item.verifyMode),
        authStatus: item.authStatus || 'unknown',
        eventSequenceId: item.eventId ?? item.logId ?? null,
        rawTransaction: item,
      };
    });
  }

  async testConnection(device) {
    if (!this.isReady()) {
      return super.testConnection(device);
    }

    const thresholdMs = (this.envConfig.DEVICE_OFFLINE_THRESHOLD_SEC || 300) * 1000;
    const lastSeen = device.lastConnectedAt ? new Date(device.lastConnectedAt).getTime() : 0;
    const recentPush = lastSeen > 0 && Date.now() - lastSeen <= thresholdMs;

    return {
      reachable: recentPush,
      verified: true,
      protocol: this.protocolName,
      deviceId: device.deviceId,
      mode: 'outbound_push_listener',
      message: recentPush
        ? 'Device has actively communicated within the heartbeat window.'
        : 'Device uses outbound Wi-Fi HTTP push; no recent heartbeat received within the configured threshold.',
    };
  }
}
