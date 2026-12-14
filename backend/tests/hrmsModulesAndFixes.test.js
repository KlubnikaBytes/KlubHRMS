import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { io as SocketClient } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedTestDatabase, startIsolatedTestDatabase } from './testDbHelper.js';

let mongod;
let app;
let httpServer;
let baseUrl;
let connectDatabase;
let disconnectDatabase;

let User;
let Employee;
let CalendarEvent;
let AttendanceTransaction;
let LeaveType;
let LeaveBalance;
let LeaveApplication;
let Payroll;
let CompOffClaim;
let ReimbursementClaim;
let BiometricDevice;
let AttendanceAlertLog;

let env;
let summarizeDayTransactions;
let runAttendanceAlertSweep;
let emitBranchEvent;
let emitEmployeeEvent;
let computeWorkingDates;
let isWeeklyPipReminderDue;

let ceoToken;
let mgrToken;
let hrToken;
let aliceToken;
let bobToken;

let aliceUserId;
let hrEmpId = 'KB-HR-01';
let mgrEmpId = 'KB-MGR-01';
let ceoEmpId = 'KB-CEO-01';
let aliceEmpId = 'KB-EMP-01';
let bobEmpId = 'KB-EMP-02';

function signTestToken(userDoc) {
  return jwt.sign(
    {
      sub: userDoc._id.toString(),
      email: userDoc.email,
      employeeId: userDoc.employeeId || null,
      role: userDoc.role,
      branchIds: userDoc.branchIds || ['ALL'],
      tv: userDoc.tokenVersion || 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: '2h' }
  );
}

describe('KlubHRMS Comprehensive Fixes & End-to-End DB Flows', () => {
  beforeAll(async () => {
    const dbInfo = await startIsolatedTestDatabase('hrms_fixes');
    mongod = dbInfo.mongod;
    process.env.MONGODB_URI = dbInfo.uri;
    process.env.JWT_SECRET = 'test_jwt_secret_key_for_hrms_fixes_suite_12345';
    process.env.DEVICE_API_SECRET = 'test_device_secret_key_for_hrms_fixes_suite_12345';
    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'error';
    process.env.PRIVATE_STORAGE_DIR = path.resolve(import.meta.dirname, '.tmp_private_storage');

    const dbMod = await import('../src/config/db.js');
    connectDatabase = dbMod.connectDatabase;
    disconnectDatabase = dbMod.disconnectDatabase;

    env = (await import('../src/config/env.js')).default;
    User = (await import('../src/models/User.js')).default;
    Employee = (await import('../src/models/Employee.js')).default;
    CalendarEvent = (await import('../src/models/CalendarEvent.js')).default;
    AttendanceTransaction = (await import('../src/models/AttendanceTransaction.js')).default;
    LeaveType = (await import('../src/models/LeaveType.js')).default;
    LeaveBalance = (await import('../src/models/LeaveBalance.js')).default;
    LeaveApplication = (await import('../src/models/LeaveApplication.js')).default;
    Payroll = (await import('../src/models/Payroll.js')).default;
    CompOffClaim = (await import('../src/models/CompOffClaim.js')).default;
    ReimbursementClaim = (await import('../src/models/ReimbursementClaim.js')).default;
    BiometricDevice = (await import('../src/models/BiometricDevice.js')).default;
    AttendanceAlertLog = (await import('../src/models/AttendanceAlertLog.js')).default;

    summarizeDayTransactions = (await import('../src/services/attendanceAnalyticsService.js')).summarizeDayTransactions;
    runAttendanceAlertSweep = (await import('../src/services/attendanceAlertService.js')).runAttendanceAlertSweep;
    const socketMod = await import('../src/sockets/index.js');
    emitBranchEvent = socketMod.emitBranchEvent;
    emitEmployeeEvent = socketMod.emitEmployeeEvent;
    const pipHelper = await import('../src/utils/pipHelper.js');
    computeWorkingDates = pipHelper.computeWorkingDates;
    isWeeklyPipReminderDue = pipHelper.isWeeklyPipReminderDue;

    const appMod = await import('../src/app.js');
    await connectDatabase(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();

    app = appMod.createApp();
    httpServer = http.createServer(app);
    socketMod.initSocketServer(httpServer, env);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
        resolve();
      });
    });

    await Employee.insertMany([
      {
        employeeId: ceoEmpId,
        employeeName: 'Debarun CEO',
        department: 'Executive & Management',
        designation: 'CEO',
        branch: 'HQ-MAIN',
        assignedRole: 'ceo',
        status: 'active',
        officialEmail: 'ceo@klubnikabytes.test',
        weeklyOffs: [0, 6],
      },
      {
        employeeId: mgrEmpId,
        employeeName: 'Asif Manager',
        department: 'Executive & Management',
        designation: 'Manager',
        branch: 'HQ-MAIN',
        assignedRole: 'manager',
        status: 'active',
        officialEmail: 'mgr@klubnikabytes.test',
        weeklyOffs: [0, 6],
      },
      {
        employeeId: hrEmpId,
        employeeName: 'Prachi HR',
        department: 'Human Resources',
        designation: 'HR Manager',
        branch: 'HQ-MAIN',
        assignedRole: 'hr',
        status: 'active',
        officialEmail: 'hr@klubnikabytes.test',
        weeklyOffs: [0, 6],
      },
      {
        employeeId: aliceEmpId,
        employeeName: 'Alice Engineer',
        department: 'Engineering',
        designation: 'Software Engineer',
        branch: 'HQ-MAIN',
        assignedRole: 'employee',
        status: 'active',
        officialEmail: 'alice@klubnikabytes.test',
        weeklyOffs: [0, 6],
        joiningDate: new Date('2025-01-01T00:00:00Z'),
        salaryProfile: { basicSalary: 22000, hra: 0, professionalTax: 0, providentFund: 0, tds: 0 },
      },
      {
        employeeId: bobEmpId,
        employeeName: 'Bob Ops',
        department: 'Operations',
        designation: 'Analyst',
        branch: 'HQ-MAIN',
        assignedRole: 'employee',
        status: 'active',
        officialEmail: 'bob@klubnikabytes.test',
        weeklyOffs: [0, 6],
        joiningDate: new Date('2025-01-01T00:00:00Z'),
        salaryProfile: { basicSalary: 22000 },
      },
    ]);

    const users = await User.insertMany([
      {
        email: 'ceo@klubnikabytes.test',
        username: 'ceo',
        passwordHash: 'hash',
        employeeId: ceoEmpId,
        name: 'Debarun CEO',
        role: 'ceo',
        isActive: true,
      },
      {
        email: 'mgr@klubnikabytes.test',
        username: 'mgr',
        passwordHash: 'hash',
        employeeId: mgrEmpId,
        name: 'Asif Manager',
        role: 'manager',
        isActive: true,
      },
      {
        email: 'hr@klubnikabytes.test',
        username: 'hr',
        passwordHash: 'hash',
        employeeId: hrEmpId,
        name: 'Prachi HR',
        role: 'hr',
        isActive: true,
      },
      {
        email: 'alice@klubnikabytes.test',
        username: 'alice',
        passwordHash: 'hash',
        employeeId: aliceEmpId,
        name: 'Alice Engineer',
        role: 'employee',
        isActive: true,
      },
      {
        email: 'bob@klubnikabytes.test',
        username: 'bob',
        passwordHash: 'hash',
        employeeId: bobEmpId,
        name: 'Bob Ops',
        role: 'employee',
        isActive: true,
      },
    ]);

    ceoToken = signTestToken(users[0]);
    mgrToken = signTestToken(users[1]);
    hrToken = signTestToken(users[2]);
    aliceToken = signTestToken(users[3]);
    aliceUserId = users[3]._id.toString();
    bobToken = signTestToken(users[4]);
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    const tmpStorage = path.resolve(import.meta.dirname, '.tmp_private_storage');
    if (fs.existsSync(tmpStorage)) {
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
    await cleanupIsolatedTestDatabase({
      mongooseConn: mongoose.connection,
      mongod,
      disconnectDatabase,
    });
  });

  it('HRM-13: Collapses rapid double-punch bounces (<= 10s) without dropping real step-out/re-entry punches', () => {
    const bounceTxs = [
      {
        punchTimestamp: new Date('2026-10-14T04:30:00Z'), // 10:00 AM IST
        punchDate: '2026-10-14',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
      {
        punchTimestamp: new Date('2026-10-14T04:30:05Z'), // 5s double scan bounce
        punchDate: '2026-10-14',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
      {
        punchTimestamp: new Date('2026-10-14T12:30:00Z'), // 06:00 PM IST
        punchDate: '2026-10-14',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
    ];

    const summary = summarizeDayTransactions(bounceTxs, { shiftStart: '10:00', shiftEnd: '18:00' }, {
      date: '2026-10-14',
      isToday: false,
    });

    expect(summary.floorMinutes).toBe(480);
    expect(summary.workingHoursFormatted).toBe('8h 0m');
    expect(summary.missingPunch).toBe(false);
    expect(summary.status).toBe('PRESENT');

    // Quick step-out (10:16:06) & re-entry 29s later (10:16:35) MUST both be preserved
    const stepOutTxs = [
      {
        punchTimestamp: new Date('2026-12-11T03:42:24Z'), // 09:12:24 IST
        punchDate: '2026-12-11',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
      {
        punchTimestamp: new Date('2026-12-11T04:46:06Z'), // 10:16:06 IST (OUT)
        punchDate: '2026-12-11',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
      {
        punchTimestamp: new Date('2026-12-11T04:46:35Z'), // 10:16:35 IST (IN, 29s later)
        punchDate: '2026-12-11',
        punchType: 'UNKNOWN',
        source: 'biometric_device',
      },
    ];
    const liveSummary = summarizeDayTransactions(
      stepOutTxs,
      { shiftStart: '10:00', shiftEnd: '18:00' },
      {
        date: '2026-12-11',
        isToday: true,
        nowMs: new Date('2026-12-11T05:11:00Z').getTime(), // 10:41 AM IST
      }
    );
    expect(liveSummary.totalPunches).toBe(3);
    expect(liveSummary.currentlyOnFloor).toBe(true);
    expect(liveSummary.lastOutDisplay).toBe('On Floor');
    expect(liveSummary.sessions).toHaveLength(2);

    // Even-count day with a 5s mid-day door open/close must NOT drop a punch into MISSING_PUNCH
    const evenClosePairTxs = [
      { punchTimestamp: new Date('2026-12-09T04:14:38Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T06:10:59Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T06:17:06Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T07:31:10Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T07:59:56Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T11:38:52Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T11:41:49Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T11:41:54Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T13:04:27Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
      { punchTimestamp: new Date('2026-12-09T13:20:34Z'), punchDate: '2026-12-09', punchType: 'UNKNOWN', source: 'biometric_device' },
    ];
    const evenSummary = summarizeDayTransactions(
      evenClosePairTxs,
      { shiftStart: '10:00', shiftEnd: '18:00' },
      { date: '2026-12-09', isToday: false }
    );
    expect(evenSummary.totalPunches).toBe(10);
    expect(evenSummary.missingPunch).toBe(false);
    expect(evenSummary.status).toBe('PRESENT');
  });

  it('HRM-09: Scopes live attendance feed & Socket.IO punches privately per role/employee', async () => {
    const aliceClient = SocketClient(baseUrl, { auth: { token: aliceToken }, transports: ['websocket'] });
    const mgrClient = SocketClient(baseUrl, { auth: { token: mgrToken }, transports: ['websocket'] });

    await Promise.all([
      new Promise((res) => aliceClient.on('connect', res)),
      new Promise((res) => mgrClient.on('connect', res)),
    ]);

    const aliceEvents = [];
    const mgrEvents = [];
    aliceClient.on('attendance:new-punch', (p) => aliceEvents.push(p));
    mgrClient.on('attendance:new-punch', (p) => mgrEvents.push(p));

    // Broadcast Bob's punch (to branch + Bob privately) and Alice's punch
    emitBranchEvent('HQ-MAIN', 'attendance:new-punch', { employeeId: bobEmpId, marker: 'bob' });
    emitEmployeeEvent(bobEmpId, 'attendance:new-punch', { employeeId: bobEmpId, marker: 'bob' });
    emitBranchEvent('HQ-MAIN', 'attendance:new-punch', { employeeId: aliceEmpId, marker: 'alice' });
    emitEmployeeEvent(aliceEmpId, 'attendance:new-punch', { employeeId: aliceEmpId, marker: 'alice' });

    await new Promise((r) => setTimeout(r, 250));
    aliceClient.disconnect();
    mgrClient.disconnect();

    expect(aliceEvents.some((e) => e.employeeId === bobEmpId)).toBe(false);
    expect(aliceEvents.some((e) => e.employeeId === aliceEmpId)).toBe(true);
    expect(mgrEvents.some((e) => e.employeeId === bobEmpId)).toBe(true);
    expect(mgrEvents.some((e) => e.employeeId === aliceEmpId)).toBe(true);

    // REST guard against cross-employee query
    await request(app)
      .get(`/api/attendance/employee/${bobEmpId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);
    await request(app)
      .get(`/api/attendance/my-summary?employeeId=${bobEmpId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);
  });

  it('HRM-05 & HRM-14: Calculates working-day leave counts, blocks overlaps, and supports withdraw', async () => {
    await LeaveType.create({
      code: 'ANNUAL',
      name: 'Annual Leave',
      defaultAnnualQuota: 14,
      isPaid: true,
      allowHalfDay: true,
      isActive: true,
    });
    await LeaveBalance.create({
      employeeId: aliceEmpId,
      leaveTypeCode: 'ANNUAL',
      leaveTypeName: 'Annual Leave',
      year: 2027,
      allocated: 10,
      carriedForward: 0,
      used: 0,
      pending: 0,
      manualOverride: true,
    });
    // Mon 2027-02-01 is a company holiday; apply Fri 2027-01-29 -> Tue 2027-02-02 (5 cal days: Fri, Sat, Sun, Hol Mon, Tue = 2 working days)
    await CalendarEvent.create({
      title: 'Foundation Holiday',
      eventType: 'HOLIDAY',
      startDate: '2027-02-01',
      endDate: '2027-02-01',
      createdById: 'SYSTEM',
    });

    const applyRes = await request(app)
      .post('/api/leave/applications')
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('leaveTypeCode', 'ANNUAL')
      .field('startDate', '2027-01-29')
      .field('endDate', '2027-02-02')
      .field('dayMode', 'FULL_DAY')
      .field('reason', 'Family trip')
      .expect(201);

    expect(applyRes.body.data.totalDays).toBe(2);
    const appId = applyRes.body.data.applicationId;

    // Overlap blocked with 409 Conflict
    await request(app)
      .post('/api/leave/applications')
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('leaveTypeCode', 'ANNUAL')
      .field('startDate', '2027-02-02')
      .field('endDate', '2027-02-03')
      .field('dayMode', 'FULL_DAY')
      .field('reason', 'Overlapping leave')
      .expect(409);

    // Withdraw restores pending balance cleanly
    const withdrawRes = await request(app)
      .post(`/api/leave/applications/${appId}/withdraw`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ reason: 'Plans changed' })
      .expect(200);
    expect(withdrawRes.body.data.status).toBe('CANCELLED');

    const bal = await LeaveBalance.findOne({ employeeId: aliceEmpId, leaveTypeCode: 'ANNUAL', year: 2027 }).lean();
    expect(bal.pending).toBe(0);
  });

  it('HRM-04, HRM-06 & HRM-21: Applies LOP deduction, blocks HR self-service/exposure, and validates payroll inputs', async () => {
    // 1. HRM-21: Reject invalid/negative payroll inputs with 400
    await request(app)
      .put(`/api/payroll/salary-profiles/${aliceEmpId}`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ basicSalary: -5000 })
      .expect(400);

    await request(app)
      .post('/api/payroll/payslips')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ employeeId: aliceEmpId, month: 13, year: 2026 })
      .expect(400);

    // 2. HRM-06: HR cannot edit own salary profile or generate/modify own payslip (403)
    await request(app)
      .put(`/api/payroll/salary-profiles/${hrEmpId}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ basicSalary: 99999 })
      .expect(403);

    await request(app)
      .post('/api/payroll/payslips')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ employeeId: hrEmpId, month: 10, year: 2026 })
      .expect(403);

    // Manager generates CEO & Alice payslips; verify Alice LOP deducts salary (HRM-04)
    await request(app)
      .post('/api/payroll/payslips')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        employeeId: ceoEmpId,
        month: 10,
        year: 2026,
        earnings: { basicSalary: 100000 },
        payableDays: 22,
        lopDays: 0,
      })
      .expect(201);

    const aliceSlipRes = await request(app)
      .post('/api/payroll/payslips')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        employeeId: aliceEmpId,
        month: 10,
        year: 2026,
        earnings: { basicSalary: 22000 },
        payableDays: 22,
        lopDays: 2,
      })
      .expect(201);

    expect(aliceSlipRes.body.data.grossSalary).toBe(22000);
    expect(aliceSlipRes.body.data.lopDays).toBe(2);
    expect(aliceSlipRes.body.data.lopDeduction).toBe(2000);
    expect(aliceSlipRes.body.data.totalDeductions).toBe(2000);
    expect(aliceSlipRes.body.data.netSalary).toBe(20000);

    // HRM-06: Reports payroll-summary & payslip-history for HR must NOT expose CEO salary
    const hrReport = await request(app)
      .get('/api/reports/payroll-summary?month=10&year=2026')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(hrReport.body.data.some((r) => r.employeeId === ceoEmpId)).toBe(false);
    expect(hrReport.body.data.some((r) => r.employeeId === aliceEmpId)).toBe(true);
  });

  it('HRM-26 & HRM-07: Skips company holidays in PIP 5-day schedule and raises rate limit to >= 2000', async () => {
    await CalendarEvent.create({
      title: 'Midweek PIP Holiday',
      eventType: 'HOLIDAY',
      startDate: '2027-03-10', // Wednesday
      endDate: '2027-03-10',
      createdById: 'SYSTEM',
    });

    const res = await request(app)
      .post('/api/pip')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        employeeId: bobEmpId,
        reasonSummary: 'Missed deliverables',
        recoveryPlan: 'Daily standup check-ins',
        startDate: '2027-03-08', // Monday
        workingDaysDuration: 5,
        sendEmailNotification: false,
      })
      .expect(201);

    // Mon Mar 8, Tue Mar 9, (skip Wed Mar 10 holiday), Thu Mar 11, Fri Mar 12, (skip weekend), Mon Mar 15
    expect(res.body.data.workingDates).toEqual([
      '2027-03-08',
      '2027-03-09',
      '2027-03-11',
      '2027-03-12',
      '2027-03-15',
    ]);
    expect(res.body.data.endDate).toBe('2027-03-15');
    expect(isWeeklyPipReminderDue(res.body.data, '2027-03-10', false, new Set(['2027-03-10']))).toBe(false);

    // HRM-07: default RATE_LIMIT_MAX >= 2000
    expect(env.RATE_LIMIT_MAX).toBeGreaterThanOrEqual(2000);
  });

  it('Comp-Off DB Flow: Submit on weekly off, block HR/self approval, approve with adjustment, expire stale', async () => {
    // 2026-11-14 is Saturday (weekly off)
    const submitRes = await request(app)
      .post('/api/comp-off')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        workedDate: '2026-11-14',
        claimDuration: 'FULL',
        hoursWorked: 9,
        reason: 'Production release support on Saturday',
      })
      .expect(201);

    const claimId = submitRes.body.data.claimCode;

    // Self-approval blocked (403) & HR approval blocked (403)
    await request(app)
      .patch(`/api/comp-off/${claimId}/decision`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ decision: 'Approved', approvedDays: 1 })
      .expect(403);

    await request(app)
      .patch(`/api/comp-off/${claimId}/decision`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ decision: 'Approved', approvedDays: 1 })
      .expect(403);

    // Manager approves with reduced days + remarks required
    const approveRes = await request(app)
      .patch(`/api/comp-off/${claimId}/decision`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ decision: 'Approved', approvedDays: 0.5, remarks: 'Half day worked on logs' })
      .expect(200);

    expect(approveRes.body.data.status).toBe('Approved');
    expect(approveRes.body.data.approvedDays).toBe(0.5);
    expect(approveRes.body.data.remainingDays).toBe(0.5);

    // Force expiry past month end and verify read auto-transitions to Expired
    await CompOffClaim.updateOne(
      { claimCode: claimId },
      { $set: { expiresAt: new Date('2025-01-31T18:29:59Z') } }
    );
    const listAfter = await request(app)
      .get('/api/comp-off')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    const expiredClaim = listAfter.body.data.claims.find((c) => c.claimCode === claimId);
    expect(expiredClaim.status).toBe('Expired');
    expect(listAfter.body.data.summary.remainingDays).toBe(0);
  });

  it('Reimbursement DB Flow: Submit with receipt, block HR/self approval, include in payroll, mark paid', async () => {
    // 1x1 PNG test receipt buffer
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );

    const subRes = await request(app)
      .post('/api/reimbursement')
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('category', 'Travel')
      .field('expenseDate', '2026-11-10')
      .field('claimedAmount', '1500')
      .field('vendor', 'Uber India')
      .field('description', 'Client visit cab fare')
      .attach('receipt', pngBytes, { filename: 'receipt.png', contentType: 'image/png' })
      .expect(201);

    const claimCode = subRes.body.data.claimCode;

    // Self-approval & HR approval blocked (403); Coworker receipt download blocked (403)
    await request(app)
      .patch(`/api/reimbursement/${claimCode}/decision`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ decision: 'Approved', approvedAmount: 1500 })
      .expect(403);

    await request(app)
      .patch(`/api/reimbursement/${claimCode}/decision`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ decision: 'Approved', approvedAmount: 1500 })
      .expect(403);

    await request(app)
      .get(`/api/reimbursement/${claimCode}/receipt`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(403);

    // HR CAN view receipts (read-only)
    await request(app)
      .get(`/api/reimbursement/${claimCode}/receipt`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);

    // Manager approves reduced amount with remarks
    const decRes = await request(app)
      .patch(`/api/reimbursement/${claimCode}/decision`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ decision: 'Approved', approvedAmount: 1200, remarks: 'Capped per travel policy' })
      .expect(200);
    expect(decRes.body.data.status).toBe('Approved');
    expect(decRes.body.data.approvedAmount).toBe(1200);

    // Check Payslip line in same approval month
    const nowIst = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const [curY, curM] = nowIst.split('-').map(Number);

    const slipRes = await request(app)
      .post('/api/payroll/payslips')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        employeeId: aliceEmpId,
        month: curM,
        year: curY,
        earnings: { basicSalary: 22000 },
        payableDays: 22,
        lopDays: 0,
      })
      .expect(201);

    expect(slipRes.body.data.reimbursementTotal).toBe(1200);
    expect(slipRes.body.data.netSalary).toBe(23200);

    // Mark Paid (HR blocked, Manager succeeds)
    await request(app)
      .post(`/api/reimbursement/${claimCode}/pay`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ paymentDate: '2026-12-10', paymentMode: 'NEFT', referenceNumber: 'UTR123' })
      .expect(403);

    const payRes = await request(app)
      .post(`/api/reimbursement/${claimCode}/pay`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ paymentDate: '2026-12-10', paymentMode: 'NEFT', referenceNumber: 'UTR123' })
      .expect(200);
    expect(payRes.body.data.status).toBe('Paid');
  });

  it('11. Attendance Alert Sweep prevents false OUTSIDE_15M alerts when biometric device is stale/offline or return punch exists', async () => {
    const checkInstant = new Date('2026-12-11T09:43:57.000Z'); // 15:13:57 IST (Friday)
    await AttendanceTransaction.deleteMany({ punchDate: '2026-12-11' });
    await AttendanceAlertLog.deleteMany({ alertDate: '2026-12-11' });
    await BiometricDevice.deleteMany({ deviceId: 'Z900-ALERT-TEST' });

    await AttendanceTransaction.insertMany([
      {
        employeeId: aliceEmpId,
        deviceUserId: '101',
        employeeName: 'Alice Employee',
        isMapped: true,
        deviceId: 'Z900-ALERT-TEST',
        branchId: 'HQ-MAIN',
        punchTimestamp: new Date('2026-12-11T04:15:00.000Z'), // 09:45:00 IST
        punchDate: '2026-12-11',
        punchTime: '09:45:00',
        rawTransaction: { test: true },
        transactionHash: `alert-alice-in-${Date.now()}`,
      },
      {
        employeeId: aliceEmpId,
        deviceUserId: '101',
        employeeName: 'Alice Employee',
        isMapped: true,
        deviceId: 'Z900-ALERT-TEST',
        branchId: 'HQ-MAIN',
        punchTimestamp: new Date('2026-12-11T09:25:31.000Z'), // 14:55:31 IST
        punchDate: '2026-12-11',
        punchTime: '14:55:31',
        rawTransaction: { test: true },
        transactionHash: `alert-alice-out-${Date.now()}`,
      },
      {
        employeeId: bobEmpId,
        deviceUserId: '102',
        employeeName: 'Bob Employee',
        isMapped: true,
        deviceId: 'Z900-ALERT-TEST',
        branchId: 'HQ-MAIN',
        punchTimestamp: new Date('2026-12-11T04:15:00.000Z'), // 09:45:00 IST
        punchDate: '2026-12-11',
        punchTime: '09:45:00',
        rawTransaction: { test: true },
        transactionHash: `alert-bob-in-${Date.now()}`,
      },
      {
        employeeId: bobEmpId,
        deviceUserId: '102',
        employeeName: 'Bob Employee',
        isMapped: true,
        deviceId: 'Z900-ALERT-TEST',
        branchId: 'HQ-MAIN',
        punchTimestamp: new Date('2026-12-11T09:25:31.000Z'), // 14:55:31 IST
        punchDate: '2026-12-11',
        punchTime: '14:55:31',
        rawTransaction: { test: true },
        transactionHash: `alert-bob-out-${Date.now()}`,
      },
    ]);

    // 1. Stale/offline device must block false outside alerts cleanly
    await BiometricDevice.create({
      deviceId: 'Z900-ALERT-TEST',
      deviceName: 'Test Z900',
      branchId: 'HQ-MAIN',
      protocol: 'lan_sync_agent',
      status: 'offline',
      isActive: true,
      lastConnectedAt: new Date(checkInstant.getTime() - 10 * 60 * 1000),
      lastSyncAt: new Date(checkInstant.getTime() - 10 * 60 * 1000),
    });

    const staleRes = await runAttendanceAlertSweep({
      nowDate: checkInstant,
      skipLiveSync: true,
      skipEmail: true,
    });
    expect(staleRes.skipped).toBe(true);
    expect(staleRes.reason).toBe('biometric_device_stale_or_offline');
    expect(staleRes.alertsCreated).toBe(0);

    // 2. Bring device online & fresh, add Alice's 15:03:58 IST return punch -> Alice has NO outside alert, Bob gets OUTSIDE_15M
    await BiometricDevice.updateOne(
      { deviceId: 'Z900-ALERT-TEST' },
      {
        $set: {
          status: 'online',
          lastConnectedAt: new Date(checkInstant.getTime() - 5000),
          lastSyncAt: new Date(checkInstant.getTime() - 5000),
        },
      }
    );
    await AttendanceTransaction.create({
      employeeId: aliceEmpId,
      deviceUserId: '101',
      employeeName: 'Alice Employee',
      isMapped: true,
      deviceId: 'Z900-ALERT-TEST',
      branchId: 'HQ-MAIN',
      punchTimestamp: new Date('2026-12-11T09:33:58.000Z'), // 15:03:58 IST
      punchDate: '2026-12-11',
      punchTime: '15:03:58',
      rawTransaction: { test: true },
      transactionHash: `alert-alice-back-${Date.now()}`,
    });

    await runAttendanceAlertSweep({ nowDate: checkInstant, skipLiveSync: true, skipEmail: true });
    const aliceAlerts = await AttendanceAlertLog.countDocuments({
      employeeId: aliceEmpId,
      alertDate: '2026-12-11',
      alertType: 'OUTSIDE_15M',
    });
    const bobAlerts = await AttendanceAlertLog.countDocuments({
      employeeId: bobEmpId,
      alertDate: '2026-12-11',
      alertType: 'OUTSIDE_15M',
    });
    expect(aliceAlerts).toBe(0);
    expect(bobAlerts).toBe(1);

    await AttendanceTransaction.deleteMany({ punchDate: '2026-12-11' });
    await AttendanceAlertLog.deleteMany({ alertDate: '2026-12-11' });
    await BiometricDevice.deleteMany({ deviceId: 'Z900-ALERT-TEST' });
  });
});
