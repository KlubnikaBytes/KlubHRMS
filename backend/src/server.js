import http from 'http';
import env from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { initSocketServer } from './sockets/index.js';
import { startDeviceMonitor, stopDeviceMonitor } from './services/deviceMonitorService.js';
import { startZ900Poller, stopZ900Poller } from './services/z900LanSyncService.js';
import { startCloudAttendanceWatcher, stopCloudAttendanceWatcher } from './services/cloudAttendanceWatcher.js';
import { startPipReminderScheduler, stopPipReminderScheduler } from './services/pipReminderService.js';
import { startCompOffScheduler, stopCompOffScheduler } from './services/compOffReminderService.js';
import { startReimbursementScheduler, stopReimbursementScheduler } from './services/reimbursementReminderService.js';
import { startAttendanceAlertScheduler, stopAttendanceAlertScheduler } from './services/attendanceAlertService.js';
import { runHrmsBootstrap } from './services/bootstrapService.js';
import logger from './utils/logger.js';

async function bootstrap() {
  try {
    await connectDatabase(env.MONGODB_URI);
    await runHrmsBootstrap();

    const app = createApp();
    const httpServer = http.createServer(app);

    initSocketServer(httpServer, env);
    startDeviceMonitor(env.DEVICE_OFFLINE_THRESHOLD_SEC);
    if (env.NODE_ENV !== 'test') {
      startCloudAttendanceWatcher(3000);
      startPipReminderScheduler();
      startCompOffScheduler();
      startReimbursementScheduler();
      startAttendanceAlertScheduler();
    }

    if (
      env.NODE_ENV !== 'test' &&
      env.DEVICE_PROTOCOL === 'lan_sync_agent' &&
      env.DEVICE_PROTOCOL_VERIFIED &&
      env.Z900_AUTO_SYNC
    ) {
      if (process.platform === 'win32') {
        startZ900Poller(env.Z900_POLL_INTERVAL_SEC);
        logger.info('Started Z900 Wi-Fi LAN auto-sync poller', {
          host: env.Z900_HOST,
          port: env.Z900_PORT,
          intervalSec: env.Z900_POLL_INTERVAL_SEC,
        });
      } else {
        logger.warn(
          'Z900_AUTO_SYNC is enabled but host OS is not Windows; skipping local Z900Bridge.exe poller on cloud server'
        );
      }
    }

    httpServer.listen(env.PORT, () => {
      logger.info('TeamOffice Z900 Attendance Backend started', {
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        timezone: env.TIMEZONE,
        deviceProtocol: env.DEVICE_PROTOCOL,
        protocolVerified: env.DEVICE_PROTOCOL_VERIFIED,
      });
    });

    const shutdown = async (signal) => {
      logger.info(`Received ${signal}, shutting down gracefully`);
      stopCloudAttendanceWatcher();
      stopPipReminderScheduler();
      stopCompOffScheduler();
      stopReimbursementScheduler();
      stopAttendanceAlertScheduler();
      stopZ900Poller();
      stopDeviceMonitor();
      httpServer.close(async () => {
        await disconnectDatabase();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    logger.error('Fatal startup error', { message: err.message });
    process.exit(1);
  }
}

bootstrap();
