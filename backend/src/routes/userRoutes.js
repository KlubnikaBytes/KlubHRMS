import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requirePermission, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { ALL_ROLE_VALUES, PERMISSIONS } from '../config/permissions.js';
import {
  createUserAccount,
  getAuditLogs,
  getCompanySettings,
  getEmailLogs,
  listUsers,
  updateCompanySettings,
  updateUserAccount,
} from '../controllers/userController.js';

const router = Router();

const createUserSchema = z.object({
  email: z.string().email().optional().or(z.literal('')),
  username: z.string().max(60).optional().or(z.literal('')),
  password: z.string().min(8).optional().or(z.literal('')),
  name: z.string().min(2).max(120),
  role: z.enum(ALL_ROLE_VALUES).default('employee'),
  designation: z.string().max(80).optional(),
  department: z.string().max(80).optional(),
  employeeId: z.string().max(64).optional().nullable(),
  branchIds: z.array(z.string().min(1)).optional(),
  sendActivationEmail: z.boolean().optional(),
});

const updateUserSchema = z.object({
  email: z.string().email().optional(),
  username: z.string().max(60).optional(),
  name: z.string().min(2).max(120).optional(),
  role: z.enum(ALL_ROLE_VALUES).optional(),
  branchIds: z.array(z.string().min(1)).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).optional(),
});

router.use(authenticateJWT);

router.get('/audit-logs', requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS), asyncHandler(getAuditLogs));
router.get('/email-logs', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(getEmailLogs));
router.get('/company-settings', requireRole('super_admin', 'ceo', 'manager'), asyncHandler(getCompanySettings));
router.put('/company-settings', requireRole('super_admin'), asyncHandler(updateCompanySettings));

router.get('/', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(listUsers));
router.post(
  '/',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(createUserSchema),
  asyncHandler(createUserAccount)
);
router.put(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updateUserSchema),
  asyncHandler(updateUserAccount)
);

export default router;
