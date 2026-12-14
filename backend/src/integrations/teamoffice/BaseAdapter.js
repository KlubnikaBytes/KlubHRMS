import { ProtocolUnconfiguredError } from '../../utils/errors.js';

export class BaseTeamOfficeAdapter {
  constructor(protocolName, envConfig) {
    this.protocolName = protocolName;
    this.envConfig = envConfig;
  }

  getCapabilities() {
    return {
      protocol: this.protocolName,
      verified: Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED),
      supportsDirectPush: false,
      supportsRemoteSyncPull: false,
      supportsConnectionProbe: false,
    };
  }

  isReady() {
    return Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED);
  }

  /**
   * Parses an incoming device push payload into normalized transaction candidate(s).
   * Must preserve rawTransaction verbatim and never fabricate missing fields.
   */
  parseDevicePayload(_payload, _device) {
    throw new ProtocolUnconfiguredError(
      `Protocol '${this.protocolName}' cannot parse raw hardware payloads until verified.`
    );
  }

  async testConnection(device) {
    return {
      reachable: false,
      verified: false,
      protocol: this.protocolName,
      deviceId: device.deviceId,
      message:
        'Hardware connection test is not enabled until the Z900 communication protocol is verified and configured.',
    };
  }

  async syncTransactions(device) {
    throw new ProtocolUnconfiguredError(
      `Manual/scheduled sync is unavailable for device '${device.deviceId}' while protocol '${this.protocolName}' is unverified.`
    );
  }
}
