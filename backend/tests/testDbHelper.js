import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { MongoMemoryServer } from 'mongodb-memory-server';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const BACKEND_ROOT = path.resolve(import.meta.dirname, '..');

function readConfiguredUri() {
  const envPath = path.join(BACKEND_ROOT, '.env');
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    if (parsed.MONGODB_URI) return parsed.MONGODB_URI;
  }
  return process.env.TEST_MONGODB_URI || '';
}

export async function startIsolatedTestDatabase(suiteSlug = 'suite') {
  const safeSlug = String(suiteSlug || 'suite').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  const baseUri = readConfiguredUri();

  if (baseUri) {
    const urlObj = new URL(baseUri);
    const dbName = `teamoffice_hrtech_test_${safeSlug}`;
    urlObj.pathname = `/${dbName}`;
    return {
      uri: urlObj.toString(),
      dbName,
      mongod: null,
    };
  }

  const mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
  });
  return {
    uri: mongod.getUri(),
    dbName: 'test_memory',
    mongod,
  };
}

export async function cleanupIsolatedTestDatabase({ mongooseConn, mongod, disconnectDatabase, expectedDbPrefix = 'teamoffice_hrtech_test_' }) {
  try {
    if (mongooseConn?.readyState === 1) {
      const name = mongooseConn.name || '';
      if (!expectedDbPrefix || name.startsWith(expectedDbPrefix) || mongod) {
        await mongooseConn.dropDatabase();
      }
    }
  } finally {
    if (typeof disconnectDatabase === 'function') {
      await disconnectDatabase();
    }
    if (mongod) {
      await mongod.stop();
    }
  }
}
