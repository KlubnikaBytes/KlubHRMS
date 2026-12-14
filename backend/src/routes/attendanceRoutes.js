import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { authenticateDevice } from '../middleware/deviceAuth.js';
import { devicePushLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import {
  createAttendanceRegularization,
  createManualAttendance,
  decideAttendanceRegularization,
  devicePush,
  exportAttendanceCsv,
  getAttendanceByDateRange,
  getAttendanceById,
  getDailyAttendanceSummary,
  getEmployeeAttendance,
  getMyAttendanceSummary,
  getTodayAttendance,
  listAttendance,
  listAttendanceRegularizations,
  simulatePunch,
} from '../controllers/attendanceController.js';

const router = Router();

const manualAttendanceSchema = z.object({
  deviceId: z.string().min(1).max(64),
  deviceUserId: z.string().min(1).max(64),
  timestamp: z.string().min(1),
  punchType: z.enum(['IN', 'OUT', 'BREAK_IN', 'BREAK_OUT']),
  verificationMethod: z.enum(['Fingerprint', 'Face', 'RFID', 'Password', 'Manual']).optional(),
  notes: z.string().max(300).optional(),
});

const simulatePunchSchema = z.object({
  deviceId: z.string().min(1).max(64),
  deviceUserId: z.string().min(1).max(64),
  timestamp: z.string().optional(),
  punchType: z.enum(['IN', 'OUT', 'UNKNOWN', 'BREAK_IN', 'BREAK_OUT']).optional().nullable(),
  verificationMethod: z.enum(['Fingerprint', 'Face', 'RFID', 'Password', 'Unknown']).optional(),
});

// Authenticated biometric device push endpoint (enforces protocol verification)
router.post('/device-push', devicePushLimiter, authenticateDevice, asyncHandler(devicePush));

// Protected HRTech administrative endpoints
router.use(authenticateJWT);

router.get('/', asyncHandler(listAttendance));
router.get('/today', asyncHandler(getTodayAttendance));
router.get('/my-summary', asyncHandler(getMyAttendanceSummary));
router.get(
  '/daily-summary',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(getDailyAttendanceSummary)
);
router.get('/regularizations', asyncHandler(listAttendanceRegularizations));
router.post('/regularizations', asyncHandler(createAttendanceRegularization));
router.patch(
  '/regularizations/:id/decision',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(decideAttendanceRegularization)
);
router.get('/date-range', asyncHandler(getAttendanceByDateRange));
router.get('/export/csv', asyncHandler(exportAttendanceCsv));
router.get('/employee/:employeeId', asyncHandler(getEmployeeAttendance));
router.post(
  '/manual',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(manualAttendanceSchema),
  asyncHandler(createManualAttendance)
);
router.post(
  '/simulate',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(simulatePunchSchema),
  asyncHandler(simulatePunch)
);
router.get('/:id', asyncHandler(getAttendanceById));

export default router;
