import http from 'http';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as SocketClient } from 'socket.io-client';
import mongoose from 'mongoose';
import { cleanupIsolatedTestDatabase, startIsolatedTestDatabase } from './testDbHelper.js';

let mongod;
let app;
let httpServer;
let baseUrl;
let connectDatabase;
let disconnectDatabase;
let initSocketServer;
let checkStaleDevices;
let BiometricDevice;

let adminToken;
let registeredDeviceToken;

describe('TeamOffice Z900 Attendance Backend Integration (Default Unconfigured Mode)', () => {
  beforeAll(async () => {
    const dbInfo = await startIsolatedTestDatabase('attendance_int');
    mongod = dbInfo.mongod;
    process.env.MONGODB_URI = dbInfo.uri;
    process.env.JWT_SECRET = 'test_jwt_secret_key_for_vitest_suite_12345';
    process.env.DEVICE_API_SECRET = 'test_device_secret_key_for_vitest_suite_12345';
    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.DEVICE_PROTOCOL = 'unconfigured';
    process.env.DEVICE_PROTOCOL_VERIFIED = 'false';
    process.env.SIMULATOR_ENABLED = 'true';
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'error';

    const dbMod = await import('../src/config/db.js');
    connectDatabase = dbMod.connectDatabase;
    disconnectDatabase = dbMod.disconnectDatabase;

    const appMod = await import('../src/app.js');
    const socketMod = await import('../src/sockets/index.js');
    const monitorMod = await import('../src/services/deviceMonitorService.js');
    BiometricDevice = (await import('../src/models/BiometricDevice.js')).default;

    initSocketServer = socketMod.initSocketServer;
    checkStaleDevices = monitorMod.checkStaleDevices;

    await connectDatabase(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();
    app = appMod.createApp();
    httpServer = http.createServer(app);
    initSocketServer(httpServer);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await cleanupIsolatedTestDatabase({
      mongooseConn: mongoose.connection,
      mongod,
      disconnectDatabase,
    });
  });

  it('1 & 2. Reports healthy server and connected MongoDB via /api/health', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database.connected).toBe(true);
    expect(res.body.data.deviceIntegration.protocol).toBe('unconfigured');
    expect(res.body.data.deviceIntegration.ready).toBe(false);
  });

  it('Bootstraps initial admin user and issues JWT', async () => {
    const statusBefore = await request(app).get('/api/auth/bootstrap-status').expect(200);
    expect(statusBefore.body.data.hasAdminUser).toBe(false);

    const reg = await request(app)
      .post('/api/auth/register')
      .send({
        email: 'admin@hrtech.test',
        password: 'StrongPassword@123',
        name: 'Test HR Admin',
      })
      .expect(201);

    expect(reg.body.data.token).toBeTruthy();
    expect(reg.body.data.user.role).toBe('super_admin');
    adminToken = reg.body.data.token;

    // Subsequent unauthenticated registration must fail
    await request(app)
      .post('/api/auth/register')
      .send({
        email: 'attacker@hrtech.test',
        password: 'StrongPassword@123',
        name: 'Attacker',
      })
      .expect(403);
  });

  it('3. Creates, lists, and updates an employee', async () => {
    const createRes = await request(app)
      .post('/api/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: 'EMP-1001',
        employeeName: 'Aarav Sharma',
        department: 'Engineering',
        designation: 'Senior Developer',
        branch: 'HQ-BLR',
        deviceUserId: '101',
      })
      .expect(201);

    expect(createRes.body.data.employee.employeeId).toBe('EMP-1001');

    const listRes = await request(app)
      .get('/api/employees?search=Aarav')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].employeeName).toBe('Aarav Sharma');
  });

  it('4 & 5. Registers a TeamOffice Z900 device and maps employee-device ID', async () => {
    const regDevice = await request(app)
      .post('/api/devices/register')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'Z900-BLR-01',
        deviceName: 'Main Lobby Z900',
        model: 'Z900',
        manufacturer: 'TeamOffice',
        serialNumber: 'TOZ900-SN-99881',
        ipAddress: '192.168.1.150',
        connectionType: 'wifi',
        branchId: 'HQ-BLR',
      })
      .expect(201);

    expect(regDevice.body.data.device.deviceId).toBe('Z900-BLR-01');
    expect(regDevice.body.data.deviceAuthToken).toBeTruthy();
    registeredDeviceToken = regDevice.body.data.deviceAuthToken;

    const mapRes = await request(app)
      .post('/api/mappings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: 'EMP-1001',
        deviceId: 'Z900-BLR-01',
        deviceUserId: '101',
      })
      .expect(201);

    expect(mapRes.body.data.employeeName).toBe('Aarav Sharma');
    expect(mapRes.body.data.deviceUserId).toBe('101');
  });

  it('6. Rejects unauthenticated device push and returns 501 when protocol is unconfigured', async () => {
    // Missing auth
    await request(app)
      .post('/api/attendance/device-push')
      .send({ deviceId: 'Z900-BLR-01', deviceUserId: '101', timestamp: new Date().toISOString() })
      .expect(401);

    // Valid device auth, but DEVICE_PROTOCOL=unconfigured -> honest 501
    const res = await request(app)
      .post('/api/attendance/device-push')
      .set('x-device-token', registeredDeviceToken)
      .send({
        deviceId: 'Z900-BLR-01',
        deviceUserId: '101',
        timestamp: new Date().toISOString(),
      })
      .expect(501);

    expect(res.body.error.code).toBe('PROTOCOL_UNCONFIGURED');
  });

  it('7, 8, 9 & 10. Simulates punch with TEST DATA label, prevents duplicates, preserves unmapped users, and emits Socket.IO event', async () => {
    // Connect authenticated Socket.IO client
    const socket = SocketClient(baseUrl, {
      auth: { token: adminToken },
      transports: ['websocket'],
    });

    await new Promise((resolve, reject) => {
      socket.on('connect', resolve);
      socket.on('connect_error', reject);
    });

    const receivedEvents = [];
    socket.on('attendance:new-punch', (payload) => {
      receivedEvents.push(payload);
    });

    const fixedTimestamp = '2026-12-03T09:32:00+05:30';

    // Mapped employee simulated punch
    const sim1 = await request(app)
      .post('/api/attendance/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'Z900-BLR-01',
        deviceUserId: '101',
        timestamp: fixedTimestamp,
        punchType: 'IN',
        verificationMethod: 'Face',
      })
      .expect(201);

    expect(sim1.body.data.isTestData).toBe(true);
    expect(sim1.body.data.source).toBe('test_simulator');
    expect(sim1.body.data.employeeName).toBe('Aarav Sharma');
    expect(sim1.body.data.isMapped).toBe(true);

    // Duplicate punch at exact same timestamp/method/type should be suppressed
    const dup = await request(app)
      .post('/api/attendance/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'Z900-BLR-01',
        deviceUserId: '101',
        timestamp: fixedTimestamp,
        punchType: 'IN',
        verificationMethod: 'Face',
      })
      .expect(200);

    expect(dup.body.duplicate).toBe(true);

    // Unmapped deviceUserId must NOT be discarded
    const unmapped = await request(app)
      .post('/api/attendance/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deviceId: 'Z900-BLR-01',
        deviceUserId: '999',
        timestamp: '2026-12-03T09:35:00+05:30',
        verificationMethod: 'Fingerprint',
      })
      .expect(201);

    expect(unmapped.body.data.isMapped).toBe(false);
    expect(unmapped.body.data.employeeName).toBe('Unmapped Device User ID');
    expect(unmapped.body.data.syncStatus).toBe('unmapped');
    // Never silently convert unknown punch type into IN/OUT
    expect(unmapped.body.data.punchType).toBe('UNKNOWN');

    await new Promise((r) => setTimeout(r, 200));
    socket.disconnect();

    expect(receivedEvents).toHaveLength(2);
    expect(receivedEvents[0].employeeName).toBe('Aarav Sharma');
    expect(receivedEvents[1].employeeName).toBe('Unmapped Device User ID');
  });

  it('11 & 12. Queries attendance history (separating live vs test data) and exports CSV safely', async () => {
    // Live only should be empty
    const liveOnly = await request(app)
      .get('/api/attendance?includeTestData=false')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(liveOnly.body.data).toHaveLength(0);

    // Including test data shows the 2 simulated records
    const withTest = await request(app)
      .get('/api/attendance?includeTestData=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(withTest.body.data).toHaveLength(2);

    const csvRes = await request(app)
      .get('/api/attendance/export/csv?includeTestData=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('TEST DATA');
    expect(csvRes.text).toContain('Aarav Sharma');
    expect(csvRes.text).toContain('Unmapped Device User ID');
  });

  it('13. Device connection monitoring marks stale online devices offline and logs event', async () => {
    await BiometricDevice.updateOne(
      { deviceId: 'Z900-BLR-01' },
      { $set: { status: 'online', lastConnectedAt: new Date(Date.now() - 600 * 1000) } }
    );

    const markedOffline = await checkStaleDevices(300);
    expect(markedOffline).toBe(1);

    const statusRes = await request(app)
      .get('/api/devices/Z900-BLR-01/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(statusRes.body.data.status).toBe('offline');

    const logsRes = await request(app)
      .get('/api/devices/Z900-BLR-01/logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(logsRes.body.data.some((l) => l.eventType === 'status_changed')).toBe(true);
  });
});
