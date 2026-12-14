import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import env from './config/env.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { sanitizeRequest } from './middleware/validate.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import deviceRoutes from './routes/deviceRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import mappingRoutes from './routes/mappingRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import leaveRoutes from './routes/leaveRoutes.js';
import compOffRoutes from './routes/compOffRoutes.js';
import reimbursementRoutes from './routes/reimbursementRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';
import itTicketRoutes from './routes/itTicketRoutes.js';
import hrTicketRoutes from './routes/hrTicketRoutes.js';
import pipRoutes from './routes/pipRoutes.js';
import resignationRoutes from './routes/resignationRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import policyRoutes from './routes/policyRoutes.js';
import calendarRoutes from './routes/calendarRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import systemRoutes from './routes/systemRoutes.js';
import { authenticateDevice } from './middleware/deviceAuth.js';
import { devicePush } from './controllers/attendanceController.js';
import { asyncHandler } from './utils/errors.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const rawOrigins = env.FRONTEND_URL.split(',').map((o) => o.trim()).filter(Boolean);
  const allowedOrigins = Array.from(
    new Set([
      ...rawOrigins,
      ...rawOrigins.flatMap((o) => {
        if (o.includes('localhost')) return [o.replace('localhost', '127.0.0.1')];
        if (o.includes('127.0.0.1')) return [o.replace('127.0.0.1', 'localhost')];
        return [];
      }),
    ])
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser / device requests (no Origin header) or configured frontend origins
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(sanitizeRequest);
  app.use(requestLogger);

  app.use('/api', apiLimiter);

  // Mount REST routes
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/devices', deviceRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/mappings', mappingRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/leave', leaveRoutes);
  app.use('/api/comp-off', compOffRoutes);
  app.use('/api/reimbursement', reimbursementRoutes);
  app.use('/api/payroll', payrollRoutes);
  app.use('/api/it-tickets', itTicketRoutes);
  app.use('/api/hr-tickets', hrTicketRoutes);
  app.use('/api/pip', pipRoutes);
  app.use('/api/resignations', resignationRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/policies', policyRoutes);
  app.use('/api/calendar', calendarRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api', systemRoutes);

  // If operator configured a custom DEVICE_PUSH_PATH (e.g., after verifying Z900 firmware),
  // bind it through the same authenticated devicePush handler (which rejects with 501 if unverified).
  if (env.DEVICE_PUSH_PATH && env.DEVICE_PUSH_PATH !== '/api/attendance/device-push') {
    app.post(env.DEVICE_PUSH_PATH, authenticateDevice, asyncHandler(devicePush));
  }

  // Optionally serve the built Vite frontend for single-origin production deployments (Render/Railway/Docker/VPS)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const frontendDistDir = path.resolve(__dirname, '../../..', 'frontend', 'dist');
  const frontendIndexHtml = path.join(frontendDistDir, 'index.html');
  const shouldServeFrontend =
    (env.SERVE_FRONTEND || env.NODE_ENV === 'production') && fs.existsSync(frontendIndexHtml);

  if (shouldServeFrontend) {
    app.use(express.static(frontendDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        return next();
      }
      return res.sendFile(frontendIndexHtml);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
