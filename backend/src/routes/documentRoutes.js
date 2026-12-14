import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  downloadDocument,
  getDocumentVersions,
  listDocuments,
  replaceDocumentVersion,
  uploadDocument,
  verifyDocument,
} from '../controllers/documentController.js';

const router = Router();
const uploadDoc = createPrivateUpload('documents', { maxFileSizeMB: 15 });

router.use(authenticateJWT);

router.get('/', asyncHandler(listDocuments));
router.post('/', uploadDoc.single('file'), asyncHandler(uploadDocument));
router.post(
  '/:id/replace',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  uploadDoc.single('file'),
  asyncHandler(replaceDocumentVersion)
);
router.patch(
  '/:id/verify',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(verifyDocument)
);
router.get('/:id/versions', asyncHandler(getDocumentVersions));
router.get('/:id/download', asyncHandler(downloadDocument));

export default router;
