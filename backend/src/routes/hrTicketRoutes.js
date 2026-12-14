import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  addHrTicketComment,
  createHrTicket,
  downloadHrTicketAttachment,
  getHrHelpdeskDashboard,
  getHrTicketDetail,
  listHrTickets,
  updateHrTicket,
} from '../controllers/hrTicketController.js';

const router = Router();
const uploadAttachments = createPrivateUpload('hr-tickets', { maxFileSizeMB: 10 });

router.use(authenticateJWT);

router.get('/dashboard', asyncHandler(getHrHelpdeskDashboard));
router.get('/', asyncHandler(listHrTickets));
router.post('/', uploadAttachments.array('attachments', 5), asyncHandler(createHrTicket));
router.get('/:id', asyncHandler(getHrTicketDetail));
router.patch('/:id', asyncHandler(updateHrTicket));
router.post('/:id/comments', uploadAttachments.array('attachments', 3), asyncHandler(addHrTicketComment));
router.get('/:id/attachments/:attachmentId', asyncHandler(downloadHrTicketAttachment));

export default router;
