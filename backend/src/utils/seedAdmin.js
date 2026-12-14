import env from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import User from '../models/User.js';
import logger from './logger.js';

async function seedAdmin() {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in backend .env to run seed');
  }

  await connectDatabase(env.MONGODB_URI);

  const email = env.ADMIN_EMAIL.toLowerCase().trim();
  const existing = await User.findOne({ email });
  if (existing) {
    logger.info('Admin user already exists', { email });
  } else {
    const passwordHash = await User.hashPassword(env.ADMIN_PASSWORD);
    await User.create({
      email,
      passwordHash,
      name: env.ADMIN_NAME || 'HR Administrator',
      role: 'super_admin',
      branchIds: ['ALL'],
    });
    logger.info('Seeded initial super_admin user', { email });
  }

  await disconnectDatabase();
}

seedAdmin().catch((err) => {
  logger.error('Seed failed', { message: err.message });
  process.exit(1);
});
