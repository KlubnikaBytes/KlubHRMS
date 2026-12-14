import { BaseTeamOfficeAdapter } from './BaseAdapter.js';
import { ProtocolUnconfiguredError } from '../../utils/errors.js';

/**
 * Optional eTimeOffice Cloud API Polling Adapter.
 * Used only when the Z900 is firmware-locked to eTimeOffice Cloud and
 * official corporate API credentials are configured in backend .env.
 */
export class EtimeOfficeCloudAdapter extends BaseTeamOfficeAdapter {
  constructor(envConfig) {
    super('etimeoffice_cloud', envConfig);
  }

  hasCredentials() {
    return Boolean(
      this.envConfig.ETIMEOFFICE_API_BASE_URL &&
        this.envConfig.ETIMEOFFICE_CORP_ID &&
        this.envConfig.ETIMEOFFICE_USERNAME &&
        this.envConfig.ETIMEOFFICE_PASSWORD
    );
  }

  getCapabilities() {
    return {
      protocol: 'etimeoffice_cloud',
      verified: Boolean(this.envConfig.DEVICE_PROTOCOL_VERIFIED),
      credentialsConfigured: this.hasCredentials(),
      supportsDirectPush: false,
      supportsRemoteSyncPull: this.isReady() && this.hasCredentials(),
      supportsConnectionProbe: this.isReady() && this.hasCredentials(),
    };
  }

  async syncTransactions(device) {
    if (!this.isReady() || !this.hasCredentials()) {
      throw new ProtocolUnconfiguredError(
        'eTimeOffice Cloud sync requires DEVICE_PROTOCOL_VERIFIED=true and ETIMEOFFICE_* credentials in backend .env.',
        {
          deviceId: device.deviceId,
          requiredEnvVars: [
            'ETIMEOFFICE_API_BASE_URL',
            'ETIMEOFFICE_CORP_ID',
            'ETIMEOFFICE_USERNAME',
            'ETIMEOFFICE_PASSWORD',
          ],
        }
      );
    }

    throw new ProtocolUnconfiguredError(
      'eTimeOffice API schema mapping must be verified against your tenant API response format before automated sync.'
    );
  }
}
