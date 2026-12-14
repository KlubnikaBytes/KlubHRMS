import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import {
  createLeaveType,
  decideLeaveApplication,
  deleteLeaveType,
  downloadLeaveDocument,
  listLeaveApplications,
  listLeaveBalances,
  listLeaveTypes,
  submitLeaveApplication,
  updateLeaveType,
  upsertLeaveBalance,
  withdrawLeaveApplication,
} from '../controllers/leaveController.js';

const router = Router();
const uploadLeaveDoc = createPrivateUpload('leaves', { maxFileSizeMB: 10 });

const createLeaveTypeSchema = z.object({
  code: z.string().trim().min(1, 'Leave code is required').max(20),
  name: z.string().trim().min(1, 'Leave name is required').max(80),
  description: z.string().max(300).optional(),
  defaultAnnualQuota: z.coerce.number().min(0).optional(),
  isPaid: z.boolean().optional(),
  allowHalfDay: z.boolean().optional(),
});

const updateLeaveTypeSchema = z.object({
  code: z.string().trim().min(1).max(20).optional(),
  name: z.string().trim().min(1, 'Leave name cannot be empty').max(80).optional(),
  description: z.string().max(300).optional(),
  defaultAnnualQuota: z.coerce.number().min(0).optional(),
  isPaid: z.boolean().optional(),
  allowHalfDay: z.boolean().optional(),
});

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  remarks: z.string().max(500).optional(),
});

router.use(authenticateJWT);

router.get('/types', asyncHandler(listLeaveTypes));
router.post(
  '/types',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(createLeaveTypeSchema),
  asyncHandler(createLeaveType)
);
router.patch(
  '/types/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updateLeaveTypeSchema),
  asyncHandler(updateLeaveType)
);
router.delete(
  '/types/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deleteLeaveType)
);

router.get('/balances', asyncHandler(listLeaveBalances));
router.put(
  '/balances',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(upsertLeaveBalance)
);

router.get('/applications', asyncHandler(listLeaveApplications));
router.post(
  '/applications',
  uploadLeaveDoc.single('supportingDocument'),
  asyncHandler(submitLeaveApplication)
);
router.patch(
  '/applications/:id/decision',
  validateBody(decisionSchema),
  asyncHandler(decideLeaveApplication)
);
router.post('/applications/:id/withdraw', asyncHandler(withdrawLeaveApplication));
router.get('/applications/:id/document', asyncHandler(downloadLeaveDocument));

export default router;
