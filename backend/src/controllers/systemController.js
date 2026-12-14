import { getDatabaseHealth } from '../config/db.js';
import env from '../config/env.js';
import { createTeamOfficeAdapter, Z900_PROTOCOL_INFO } from '../integrations/teamoffice/index.js';
import { resolveBranchScope } from '../middleware/auth.js';
import { getDashboardStats } from '../services/dashboardService.js';

export async function healthCheck(_req, res) {
  const db = getDatabaseHealth();
  const adapter = createTeamOfficeAdapter();

  res.status(db.connected ? 200 : 503).json({
    success: db.connected,
    data: {
      status: db.connected ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      timezone: env.TIMEZONE,
      database: db,
      deviceIntegration: {
        protocol: env.DEVICE_PROTOCOL,
        verified: env.DEVICE_PROTOCOL_VERIFIED,
        ready: adapter.isReady(),
      },
      simulatorAvailable: env.NODE_ENV !== 'production' && env.SIMULATOR_ENABLED,
    },
  });
}

export async function dashboardStats(req, res) {
  const branchScope = resolveBranchScope(req, req.query.branchId || null);
  const includeTestData = req.query.includeTestData === 'true';

  const stats = await getDashboardStats({
    branchFilter: branchScope,
    includeTestData,
  });

  res.json({
    success: true,
    data: stats,
  });
}

export async function getProtocolStatus(_req, res) {
  const adapter = createTeamOfficeAdapter();
  res.json({
    success: true,
    data: {
      activeProtocol: env.DEVICE_PROTOCOL,
      protocolVerified: env.DEVICE_PROTOCOL_VERIFIED,
      pushPath: env.DEVICE_PUSH_PATH,
      simulatorEnabled: env.NODE_ENV !== 'production' && env.SIMULATOR_ENABLED,
      capabilities: adapter.getCapabilities(),
      hardwareInfo: Z900_PROTOCOL_INFO,
    },
  });
}
