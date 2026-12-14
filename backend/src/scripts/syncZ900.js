import env from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { syncZ900Attendance } from '../services/z900LanSyncService.js';
import logger from '../utils/logger.js';

async function main() {
  await connectDatabase(env.MONGODB_URI);
  try {
    const summary = await syncZ900Attendance();
    console.log(JSON.stringify({ success: true, data: summary }, null, 2));
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  logger.error('Z900 LAN sync failed', { message: err.message });
  console.error(err.message);
  process.exit(1);
});
