import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { computeHmacSignature } from '../src/utils/hash.js';
import mongoose from 'mongoose';
import { cleanupIsolatedTestDatabase, startIsolatedTestDatabase } from './testDbHelper.js';

let mongod;
let app;
let connectDatabase;
let disconnectDatabase;
let adminToken;
let deviceToken;

describe('Verified HTTP Push Protocol & Shift Classification Engine', () => {
  beforeAll(async () => {
    const dbInfo = await startIsolatedTestDatabase('verified_push');
    mongod = dbInfo.mongod;
    process.env.MONGODB_URI = dbInfo.uri;
    process.env.JWT_SECRET = 'test_jwt_secret_key_for_verified_push_suite_12345';
    process.env.DEVICE_API_SECRET = 'test_device_secret_key_for_verified_push_suite_12345';
    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.DEVICE_PROTOCOL = 'http_push';
    process.env.DEVICE_PROTOCOL_VERIFIED = 'true';
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'error';

    const dbMod = await import('../src/config/db.js');
    connectDatabase = dbMod.connectDatabase;
    disconnectDatabase = dbMod.disconnectDatabase;

    const appMod = await import('../src/app.js');
    await connectDatabase(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();
    app = appMod.createApp();

    const reg = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'admin@verified.test',
        password: 'StrongPassword@123',
        name: 'Verified Admin',
      })
      .expect(201);
    adminToken = reg.body.data.token;

    const dev = await request(app)
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'Z900-LIVE-01',
        deviceName: 'Verified Z900 Terminal',
        branchId: 'HQ-MUM',
        protocol: 'http_push',
      })
      .expect(201);
    deviceToken = dev.body.data.deviceAuthToken;

    await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: 'EMP-2001',
        employeeName: 'Priya Nair',
        department: 'Operations',
        designation: 'Manager',
        branch: 'HQ-MUM',
        deviceUserId: '201',
        deviceId: 'Z900-LIVE-01',
        shiftConfig: {
          shiftStart: '09:00',
          shiftEnd: '18:00',
          graceMinutes: 15,
          autoClassifyPunch: true,
        },
      })
      .expect(201);
  });

  afterAll(async () => {
    await cleanupIsolatedTestDatabase({
      mongooseConn: mongoose.connection,
      mongod,
      disconnectDatabase,
    });
  });

  it('Accepts authenticated live punch, classifies IN/OUT via shift engine, and rejects replay/duplicates', async () => {
    const firstPayload = {
      deviceId: 'Z900-LIVE-01',
      deviceUserId: '201',
      timestamp: '2026-12-03T09:10:00+05:30',
      verificationMethod: 'Face',
    };

    // First punch with device token -> classified as IN
    const res1 = await request(app)
      .post('/api/attendance/device-push')
      .set('x-device-token', deviceToken)
      .send(firstPayload)
      .expect(200);

    expect(res1.body.data.inserted).toBe(1);

    // Second punch using HMAC signature -> classified as OUT
    const secondPayload = {
      deviceId: 'Z900-LIVE-01',
      deviceUserId: '201',
      timestamp: '2026-12-03T18:05:00+05:30',
      verificationMethod: 'Fingerprint',
    };
    const ts = String(Date.now());
    const sig = computeHmacSignature(secondPayload, process.env.DEVICE_API_SECRET, ts);

    const res2 = await request(app)
      .post('/api/attendance/device-push')
      .set('x-device-timestamp', ts)
      .set('x-device-signature', sig)
      .send(secondPayload)
      .expect(200);

    expect(res2.body.data.inserted).toBe(1);

    // Replaying first payload -> suppressed as duplicate
    const dupRes = await request(app)
      .post('/api/attendance/device-push')
      .set('x-device-token', deviceToken)
      .send(firstPayload)
      .expect(200);

    expect(dupRes.body.data.duplicatesIgnored).toBe(1);

    // Verify attendance records & dashboard stats
    const history = await request(app)
      .get('/api/attendance/employee/EMP-2001')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(history.body.data).toHaveLength(2);
    const types = history.body.data.map((r) => r.punchType).sort();
    expect(types).toEqual(['IN', 'OUT']);
    expect(history.body.data.every((r) => r.isTestData === false)).toBe(true);
  });
});
