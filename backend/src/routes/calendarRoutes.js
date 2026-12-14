import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  createCalendarEvent,
  deleteCalendarDocument,
  deleteCalendarEvent,
  downloadCalendarDocument,
  listCalendarDocuments,
  listCalendarEvents,
  updateCalendarEvent,
  uploadCalendarDocument,
} from '../controllers/calendarController.js';

const router = Router();
const uploadCalendarDoc = createPrivateUpload('calendar', { maxFileSizeMB: 20 });

router.use(authenticateJWT);

// Calendar Documents (must come before /:id routes)
router.get('/documents', asyncHandler(listCalendarDocuments));
router.post(
  '/documents',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  uploadCalendarDoc.single('file'),
  asyncHandler(uploadCalendarDocument)
);
router.get('/documents/:id/download', asyncHandler(downloadCalendarDocument));
router.delete(
  '/documents/:id',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(deleteCalendarDocument)
);

// Calendar Events
router.get('/', asyncHandler(listCalendarEvents));
router.post('/', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(createCalendarEvent));
router.put('/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(updateCalendarEvent));
router.delete('/:id', requireRole('super_admin', 'ceo', 'manager', 'hr'), asyncHandler(deleteCalendarEvent));

export default router;
