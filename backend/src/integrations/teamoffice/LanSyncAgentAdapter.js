import { HttpPushTeamOfficeAdapter } from './HttpPushAdapter.js';
import { ProtocolUnconfiguredError } from '../../utils/errors.js';
import { probeZ900Connection, syncZ900Attendance } from '../../services/z900LanSyncService.js';

/**
 * Wireless LAN Sync Agent Adapter.
 * Connects directly to the physical TeamOffice Z900 over office Wi-Fi/LAN
 * (TCP port 5005 via SBXPCDLL64 bridge) and also supports authenticated batch pushes
 * to POST /api/attendance/device-push.
 */
export class LanSyncAgentAdapter extends HttpPushTeamOfficeAdapter {
  constructor(envConfig) {
    super('lan_sync_agent', envConfig);
  }

  getCapabilities() {
    const ready = Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED);
    return {
      protocol: 'lan_sync_agent',
      verified: ready,
      supportsDirectPush: ready,
      supportsRemoteSyncPull: ready,
      supportsConnectionProbe: true,
      architecture: 'office_wifi_device (TCP 5005) <-> local_sbxpc_bridge -> mongodb_backend',
    };
  }

  async testConnection(device) {
    if (!this.isReady()) {
      return super.testConnection(device);
    }

    try {
      return await probeZ900Connection(device);
    } catch (err) {
      return {
        reachable: false,
        verified: true,
        protocol: 'lan_sync_agent',
        deviceId: device.deviceId,
        message: `Unable to reach Z900 at ${device.ipAddress || this.envConfig.Z900_HOST}:${
          device.configuration?.tcpPort || this.envConfig.Z900_PORT
        }: ${err.message}`,
      };
    }
  }

  async syncTransactions(device) {
    if (!this.isReady()) {
      throw new ProtocolUnconfiguredError(
        `Manual/scheduled sync is unavailable for device '${device.deviceId}' while DEVICE_PROTOCOL_VERIFIED is false.`
      );
    }

    return syncZ900Attendance({ targetDevice: device });
  }
}
