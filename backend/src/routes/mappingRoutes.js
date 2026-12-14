import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  createMapping,
  deleteMapping,
  listMappings,
  updateMapping,
} from '../controllers/mappingController.js';

const router = Router();

const createMappingSchema = z.object({
  employeeId: z.string().min(1).max(64),
  deviceId: z.string().min(1).max(64),
  deviceUserId: z.string().min(1).max(64),
  isActive: z.boolean().optional(),
});

const updateMappingSchema = z.object({
  deviceUserId: z.string().min(1).max(64).optional(),
  isActive: z.boolean().optional(),
});

router.use(authenticateJWT);

router.post(
  '/',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(createMappingSchema),
  asyncHandler(createMapping)
);
router.get('/', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(listMappings));
router.put(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  validateBody(updateMappingSchema),
  asyncHandler(updateMapping)
);
router.delete(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deleteMapping)
);

export default router;
