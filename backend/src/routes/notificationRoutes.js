import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT } from '../middleware/auth.js';
import {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notificationController.js';

const router = Router();

router.use(authenticateJWT);

router.get('/', asyncHandler(listMyNotifications));
router.patch('/:id/read', asyncHandler(markNotificationRead));
router.post('/mark-all-read', asyncHandler(markAllNotificationsRead));

export default router;
