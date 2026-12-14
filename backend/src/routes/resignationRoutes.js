import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  downloadResignationDocument,
  finalizeSeparation,
  getResignationDetail,
  listResignations,
  managementDecisionOnResignation,
  submitResignation,
  updateResignationStageAndChecklist,
  withdrawResignation,
} from '../controllers/resignationController.js';

const router = Router();
const uploadResigDoc = createPrivateUpload('resignations', { maxFileSizeMB: 10 });

router.use(authenticateJWT);

router.get('/', asyncHandler(listResignations));
router.post('/', uploadResigDoc.single('supportingDocument'), asyncHandler(submitResignation));
router.get('/:id', asyncHandler(getResignationDetail));
router.get('/:id/document', asyncHandler(downloadResignationDocument));
router.patch('/:id/decision', asyncHandler(managementDecisionOnResignation));
router.patch('/:id/workflow', asyncHandler(updateResignationStageAndChecklist));
router.post('/:id/finalize', asyncHandler(finalizeSeparation));
router.post('/:id/withdraw', asyncHandler(withdrawResignation));

export default router;
