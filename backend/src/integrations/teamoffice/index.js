import env from '../../config/env.js';
import { UnconfiguredTeamOfficeAdapter } from './UnconfiguredAdapter.js';
import { HttpPushTeamOfficeAdapter } from './HttpPushAdapter.js';
import { EtimeOfficeCloudAdapter } from './EtimeOfficeCloudAdapter.js';
import { LanSyncAgentAdapter } from './LanSyncAgentAdapter.js';
import { Z900_PROTOCOL_INFO } from './protocolRegistry.js';

export function createTeamOfficeAdapter(envConfig = env) {
  switch (envConfig.DEVICE_PROTOCOL) {
    case 'http_push':
    case 'adms_push':
      return new HttpPushTeamOfficeAdapter(envConfig.DEVICE_PROTOCOL, envConfig);
    case 'etimeoffice_cloud':
      return new EtimeOfficeCloudAdapter(envConfig);
    case 'lan_sync_agent':
      return new LanSyncAgentAdapter(envConfig);
    case 'unconfigured':
    default:
      return new UnconfiguredTeamOfficeAdapter(envConfig);
  }
}

export { Z900_PROTOCOL_INFO };
