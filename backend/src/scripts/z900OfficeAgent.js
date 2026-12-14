import env from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { startDeviceMonitor, stopDeviceMonitor } from '../services/deviceMonitorService.js';
import { startZ900Poller, stopZ900Poller } from '../services/z900LanSyncService.js';
import logger from '../utils/logger.js';

/**
 * Persistent Office Z900 Relay Agent.
 * Run this on ANY always-on computer connected to the same office Wi-Fi/LAN as the Z900 machine.
 * It keeps a live --watch connection to Z900 (192.168.1.4:5005) and syncs every punch & employee update
 * directly into MongoDB Atlas so remote laptops/admins anywhere on any network see live updates.
 */
async function startOfficeAgent() {
  await connectDatabase(env.MONGODB_URI);

  logger.info('KlubHRMS Office Z900 Cloud-Sync Agent started', {
    z900Host: env.Z900_HOST,
    z900Port: env.Z900_PORT,
    deviceId: env.Z900_DEVICE_ID,
    branchId: env.Z900_BRANCH_ID,
    timezone: env.TIMEZONE,
  });

  startDeviceMonitor(env.DEVICE_OFFLINE_THRESHOLD_SEC);
  startZ900Poller(env.Z900_POLL_INTERVAL_SEC);

  const shutdown = async (signal) => {
    logger.info(`Office Z900 Agent received ${signal}, shutting down`);
    stopZ900Poller();
    stopDeviceMonitor();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startOfficeAgent().catch((err) => {
  logger.error('Fatal error in Office Z900 Agent', { message: err?.message });
  process.exit(1);
});
