import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  acknowledgePolicy,
  addPolicySubsection,
  createPolicySection,
  deletePolicy,
  deletePolicySection,
  deletePolicySubsection,
  downloadPolicyFile,
  listPolicies,
  listPolicySections,
  updatePolicy,
  updatePolicySection,
  updatePolicySubsection,
  uploadPolicy,
} from '../controllers/policyController.js';

const router = Router();
const uploadPolicyDoc = createPrivateUpload('policies', { maxFileSizeMB: 20 });

router.use(authenticateJWT);

// Sections & Subsections hierarchy
router.get('/sections', asyncHandler(listPolicySections));
router.post(
  '/sections',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(createPolicySection)
);
router.patch(
  '/sections/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(updatePolicySection)
);
router.delete(
  '/sections/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deletePolicySection)
);

router.post(
  '/sections/:sectionId/subsections',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(addPolicySubsection)
);
router.patch(
  '/sections/:sectionId/subsections/:subId',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(updatePolicySubsection)
);
router.delete(
  '/sections/:sectionId/subsections/:subId',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deletePolicySubsection)
);

// Policies
router.get('/', asyncHandler(listPolicies));
router.post(
  '/',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  uploadPolicyDoc.single('file'),
  asyncHandler(uploadPolicy)
);
router.patch(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  uploadPolicyDoc.single('file'),
  asyncHandler(updatePolicy)
);
router.delete(
  '/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deletePolicy)
);
router.get('/:id/download', asyncHandler(downloadPolicyFile));
router.post('/:id/acknowledge', asyncHandler(acknowledgePolicy));

export default router;
