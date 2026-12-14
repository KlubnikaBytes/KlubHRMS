import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  cancelReimbursementClaim,
  decideReimbursementClaim,
  downloadReimbursementReceipt,
  exportReimbursementsCsv,
  getReimbursementDetail,
  listReimbursementClaims,
  markReimbursementPaid,
  submitReimbursementClaim,
  triggerReimbursementOverdueCheck,
  updateReimbursementClaim,
} from '../controllers/reimbursementController.js';

const router = Router();
const uploadReceipt = createPrivateUpload('reimbursements', { maxFileSizeMB: 5 });

router.use(authenticateJWT);

router.get('/', asyncHandler(listReimbursementClaims));
router.get('/export', asyncHandler(exportReimbursementsCsv));
router.post('/', uploadReceipt.single('receipt'), asyncHandler(submitReimbursementClaim));
router.post(
  '/maintenance/overdue',
  requireRole('manager', 'ceo'),
  asyncHandler(triggerReimbursementOverdueCheck)
);

router.get('/:id', asyncHandler(getReimbursementDetail));
router.patch('/:id', uploadReceipt.single('receipt'), asyncHandler(updateReimbursementClaim));
router.post('/:id/cancel', asyncHandler(cancelReimbursementClaim));
router.patch('/:id/decision', asyncHandler(decideReimbursementClaim));
router.post('/:id/pay', asyncHandler(markReimbursementPaid));
router.get('/:id/receipt', asyncHandler(downloadReimbursementReceipt));

export default router;
