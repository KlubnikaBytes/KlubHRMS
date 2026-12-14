import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import {
  acknowledgePip,
  addPipCheckIn,
  createPip,
  getPipDashboard,
  getPipDetail,
  sendWeeklyUpdateReminder,
  triggerDuePipReminders,
  updatePip,
} from '../controllers/pipController.js';

const router = Router();
router.use(authenticateJWT);

router.get('/dashboard', asyncHandler(getPipDashboard));
router.post('/', asyncHandler(createPip));
router.post('/reminders/run', requireRole('super_admin', 'ceo', 'manager'), asyncHandler(triggerDuePipReminders));
router.get('/:id', asyncHandler(getPipDetail));
router.post('/:id/acknowledge', asyncHandler(acknowledgePip));
router.post('/:id/check-ins', asyncHandler(addPipCheckIn));
router.post('/:id/remind', asyncHandler(sendWeeklyUpdateReminder));
router.patch('/:id', asyncHandler(updatePip));

export default router;
