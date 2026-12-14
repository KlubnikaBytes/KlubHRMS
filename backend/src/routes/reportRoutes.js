import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import {
  exportReportCsv,
  getHoursAnalytics,
  getReportData,
  getRoleDashboard,
} from '../controllers/reportController.js';

const router = Router();

router.use(authenticateJWT);

router.get('/dashboard', asyncHandler(getRoleDashboard));
router.get(
  '/hours-analytics',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(getHoursAnalytics)
);
router.get(
  '/:type',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(getReportData)
);
router.get(
  '/:type/csv',
  requireRole('super_admin', 'ceo', 'manager', 'hr'),
  asyncHandler(exportReportCsv)
);

export default router;
