import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT } from '../middleware/auth.js';
import {
  dashboardStats,
  getProtocolStatus,
  healthCheck,
} from '../controllers/systemController.js';

const router = Router();

router.get('/health', asyncHandler(healthCheck));
router.get('/dashboard/stats', authenticateJWT, asyncHandler(dashboardStats));
router.get('/integration/protocol-status', authenticateJWT, asyncHandler(getProtocolStatus));

export default router;
