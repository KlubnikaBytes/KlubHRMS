import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { ALL_ROLE_VALUES } from '../config/permissions.js';
import {
  createDepartment,
  createDesignation,
  createEmployee,
  createShift,
  deleteDepartment,
  deleteDesignation,
  deleteEmployee,
  getEmployee,
  getEmployeeFullProfile,
  getEmployeeLoginCredentials,
  getProfilePhoto,
  listEmployees,
  listOrgMetadata,
  setupEmployeeLogin,
  updateDepartment,
  updateDesignation,
  updateEmployee,
  uploadProfilePhoto,
} from '../controllers/employeeController.js';

const router = Router();
const uploadPhoto = createPrivateUpload('photos', { maxFileSizeMB: 5 });

const orgDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().max(20).optional(),
  description: z.string().trim().max(240).optional(),
});

const orgDesignationSchema = z.object({
  title: z.string().trim().min(1).max(80),
  department: z.string().trim().max(80).optional(),
  level: z.coerce.number().int().min(1).max(50).optional(),
  description: z.string().trim().max(240).optional(),
});

const shiftConfigSchema = z
  .object({
    shiftName: z.string().max(64).optional(),
    shiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    shiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    graceMinutes: z.coerce.number().int().min(0).max(180).optional(),
    autoClassifyPunch: z.boolean().optional(),
  })
  .optional();

const createEmployeeSchema = z.object({
  employeeId: z.string().max(64).optional(),
  employeeName: z.string().min(2).max(120),
  personalEmail: z.string().email().optional().or(z.literal('')),
  officialEmail: z.string().email().optional().or(z.literal('')),
  mobileNumber: z.string().max(30).optional(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.enum(['', 'Male', 'Female', 'Non-Binary', 'Prefer not to say']).optional(),
  presentAddress: z.string().max(500).optional(),
  permanentAddress: z.string().max(500).optional(),
  emergencyContact: z
    .object({
      name: z.string().max(120).optional(),
      relationship: z.string().max(60).optional(),
      phone: z.string().max(30).optional(),
    })
    .optional(),
  department: z.string().min(1).max(80).optional(),
  departments: z.array(z.string().trim().min(1).max(80)).optional(),
  designation: z.string().min(1).max(80).optional(),
  designations: z.array(z.string().trim().min(1).max(80)).optional(),
  isItHelpdeskAgent: z.boolean().optional(),
  isHrHelpdeskAgent: z.boolean().optional(),
  branch: z.string().min(1).max(64).default('HQ-MAIN'),
  employmentType: z.enum(['Full-Time', 'Part-Time', 'Contract', 'Intern', 'Consultant']).optional(),
  joiningDate: z.string().optional().nullable(),
  reportingManagerId: z.string().max(64).optional().nullable(),
  reportingManagerName: z.string().max(120).optional(),
  workLocation: z.string().max(100).optional(),
  probationPeriodDays: z.coerce.number().int().min(0).optional(),
  workSchedule: z.string().max(120).optional(),
  weeklyOffs: z.array(z.number().int().min(0).max(6)).optional(),
  deviceUserId: z.string().max(64).optional().nullable(),
  deviceId: z.string().max(64).optional().nullable(),
  status: z.enum(['active', 'inactive', 'terminated', 'notice_period', 'separated']).optional(),
  shiftConfig: shiftConfigSchema,
  assignedRole: z.enum(ALL_ROLE_VALUES).optional(),
  loginEmail: z.string().email().optional().or(z.literal('')),
  username: z.string().max(60).optional(),
  initialPassword: z.string().min(8).optional().or(z.literal('')),
  createLoginAccount: z.boolean().optional(),
  sendActivationEmail: z.boolean().optional(),
});

const updateEmployeeSchema = createEmployeeSchema.partial().extend({
  salaryProfile: z.record(z.any()).optional(),
});

router.use(authenticateJWT);

// Organization Metadata
router.get('/org/metadata', asyncHandler(listOrgMetadata));
router.post('/org/departments', requireRole('super_admin', 'ceo', 'manager', 'hr'), validateBody(orgDepartmentSchema), asyncHandler(createDepartment));
router.patch('/org/departments/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), validateBody(orgDepartmentSchema.partial()), asyncHandler(updateDepartment));
router.delete('/org/departments/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(deleteDepartment));
router.post('/org/designations', requireRole('super_admin', 'ceo', 'manager', 'hr'), validateBody(orgDesignationSchema), asyncHandler(createDesignation));
router.patch('/org/designations/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), validateBody(orgDesignationSchema.partial()), asyncHandler(updateDesignation));
router.delete('/org/designations/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(deleteDesignation));
router.post('/org/shifts', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(createShift));

router.post(
  '/',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(createEmployeeSchema),
  asyncHandler(createEmployee)
);
router.get('/', asyncHandler(listEmployees));
router.get('/:id/profile', asyncHandler(getEmployeeFullProfile));
router.put('/:id/profile', validateBody(updateEmployeeSchema), asyncHandler(updateEmployee));
router.get(
  '/:id/credentials',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(getEmployeeLoginCredentials)
);
router.post(
  '/:id/setup-login',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(setupEmployeeLogin)
);
router.post('/:id/photo', uploadPhoto.single('photo'), asyncHandler(uploadProfilePhoto));
router.get('/:id/photo', asyncHandler(getProfilePhoto));
router.get('/:id', asyncHandler(getEmployee));
router.put(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updateEmployeeSchema),
  asyncHandler(updateEmployee)
);
router.delete(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deleteEmployee)
);

export default router;
