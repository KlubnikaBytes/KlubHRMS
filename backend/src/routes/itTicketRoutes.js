import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT } from '../middleware/auth.js';
import { createPrivateUpload } from '../middleware/upload.js';
import {
  addTicketComment,
  createTicket,
  downloadTicketAttachment,
  getItHelpdeskDashboard,
  getTicketDetail,
  listTickets,
  updateTicket,
} from '../controllers/itTicketController.js';

const router = Router();
const uploadAttachments = createPrivateUpload('tickets', { maxFileSizeMB: 10 });

router.use(authenticateJWT);

router.get('/dashboard', asyncHandler(getItHelpdeskDashboard));
router.get('/', asyncHandler(listTickets));
router.post('/', uploadAttachments.array('attachments', 5), asyncHandler(createTicket));
router.get('/:id', asyncHandler(getTicketDetail));
router.patch('/:id', asyncHandler(updateTicket));
router.post('/:id/comments', uploadAttachments.array('attachments', 3), asyncHandler(addTicketComment));
router.get('/:id/attachments/:attachmentId', asyncHandler(downloadTicketAttachment));

export default router;
