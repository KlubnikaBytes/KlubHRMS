import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/errors.js';
import { authenticateJWT } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import { ALL_ROLE_VALUES } from '../config/permissions.js';
import {
  activateAccount,
  changePassword,
  forgotPassword,
  getBootstrapStatus,
  getCurrentUser,
  getMySessionsAndHistory,
  login,
  logout,
  refreshSession,
  registerUser,
  resetPassword,
} from '../controllers/authController.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(2).max(100),
  username: z.string().min(2).max(60).optional(),
  employeeId: z.string().max(64).optional(),
  role: z.enum(ALL_ROLE_VALUES).optional(),
  branchIds: z.array(z.string().min(1)).optional(),
});

const loginSchema = z
  .object({
    email: z.string().min(1).optional(),
    identifier: z.string().min(1).optional(),
    password: z.string().min(1),
    rememberMe: z.boolean().optional(),
  })
  .refine((d) => Boolean(d.email || d.identifier), {
    message: 'Email, Employee ID, or Username is required',
  });

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

const tokenPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

router.get('/bootstrap-status', asyncHandler(getBootstrapStatus));
router.post('/login', authLimiter, validateBody(loginSchema), asyncHandler(login));
router.post('/refresh', asyncHandler(refreshSession));
router.post('/forgot-password', authLimiter, asyncHandler(forgotPassword));
router.post('/reset-password', authLimiter, validateBody(tokenPasswordSchema), asyncHandler(resetPassword));
router.post('/activate-account', authLimiter, validateBody(tokenPasswordSchema), asyncHandler(activateAccount));

// Optional JWT middleware for initial setup when 0 users exist; enforced inside controller when >0 users
router.post(
  '/register',
  authLimiter,
  (req, res, next) => {
    if (req.headers.authorization || req.cookies?.kb_access_token) {
      return authenticateJWT(req, res, next);
    }
    return next();
  },
  validateBody(registerSchema),
  asyncHandler(registerUser)
);

router.post('/logout', (req, res, next) => {
  if (req.headers.authorization || req.cookies?.kb_access_token) {
    return authenticateJWT(req, res, () => logout(req, res).catch(next));
  }
  return logout(req, res).catch(next);
});

router.get('/me', authenticateJWT, asyncHandler(getCurrentUser));
router.post('/change-password', authenticateJWT, validateBody(changePasswordSchema), asyncHandler(changePassword));
router.get('/sessions', authenticateJWT, asyncHandler(getMySessionsAndHistory));

export default router;
