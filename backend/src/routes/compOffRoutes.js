import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  adjustCompOffClaim,
  cancelCompOffClaim,
  checkEligibleWorkedDate,
  decideCompOffClaim,
  downloadCompOffAttachment,
  getCompOffClaimDetail,
  listCompOffClaims,
  runCompOffExpiryAndReminderTrigger,
  submitCompOffClaim,
} from '../controllers/compOffController.js';

const router = Router();
const uploadCompOffDoc = createPrivateUpload('comp-off', { maxFileSizeMB: 10 });

router.use(authenticateJWT);

router.get('/', asyncHandler(listCompOffClaims));
router.get('/check-date', asyncHandler(checkEligibleWorkedDate));
router.post('/', uploadCompOffDoc.single('attachment'), asyncHandler(submitCompOffClaim));
router.post(
  '/maintenance/run',
  requireRole('manager', 'ceo'),
  asyncHandler(runCompOffExpiryAndReminderTrigger)
);

router.get('/:id', asyncHandler(getCompOffClaimDetail));
router.post('/:id/cancel', asyncHandler(cancelCompOffClaim));
router.patch('/:id/decision', asyncHandler(decideCompOffClaim));
router.post('/:id/adjust', asyncHandler(adjustCompOffClaim));
router.get('/:id/attachment', asyncHandler(downloadCompOffAttachment));

export default router;
