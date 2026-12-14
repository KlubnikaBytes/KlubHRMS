import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  getDevice,
  getDeviceLogs,
  getDeviceStatus,
  listDevices,
  registerDevice,
  rotateDeviceToken,
  syncDeviceAttendance,
  testDeviceConnection,
  updateDevice,
} from '../controllers/deviceController.js';

const router = Router();

const registerDeviceSchema = z.object({
  deviceId: z.string().min(2).max(64),
  deviceName: z.string().min(2).max(100),
  model: z.string().min(1).max(64).optional(),
  manufacturer: z.string().min(1).max(64).optional(),
  serialNumber: z.string().min(2).max(100).optional(),
  ipAddress: z.string().max(64).optional().nullable(),
  connectionType: z.enum(['wifi', 'tcp_ip', 'cloud_push', 'sync_agent', 'unknown']).optional(),
  protocol: z
    .enum(['unconfigured', 'http_push', 'adms_push', 'etimeoffice_cloud', 'lan_sync_agent'])
    .optional(),
  branchId: z.string().min(1).max(64),
  configuration: z.record(z.unknown()).optional(),
});

const updateDeviceSchema = registerDeviceSchema.partial().extend({
  status: z.enum(['online', 'offline', 'unconfigured', 'error', 'syncing']).optional(),
});

router.use(authenticateJWT);

router.post(
  '/register',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(registerDeviceSchema),
  asyncHandler(registerDevice)
);
router.get('/', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(listDevices));
router.get('/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(getDevice));
router.put(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updateDeviceSchema),
  asyncHandler(updateDevice)
);
router.get('/:id/status', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(getDeviceStatus));
router.get('/:id/logs', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(getDeviceLogs));
router.post(
  '/:id/test-connection',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(testDeviceConnection)
);
router.post(
  '/:id/sync',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(syncDeviceAttendance)
);
router.post(
  '/:id/rotate-token',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(rotateDeviceToken)
);

export default router;
