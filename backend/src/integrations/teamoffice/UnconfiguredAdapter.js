import { BaseTeamOfficeAdapter } from './BaseAdapter.js';
import { Z900_PROTOCOL_INFO } from './protocolRegistry.js';

export class UnconfiguredTeamOfficeAdapter extends BaseTeamOfficeAdapter {
  constructor(envConfig) {
    super('unconfigured', envConfig);
  }

  getCapabilities() {
    return {
      protocol: 'unconfigured',
      verified: false,
      supportsDirectPush: false,
      supportsRemoteSyncPull: false,
      supportsConnectionProbe: false,
      missingRequirements: Z900_PROTOCOL_INFO.missingHardwareRequirements,
    };
  }

  isReady() {
    return false;
  }
}
