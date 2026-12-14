import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { isHrOrManagement, isManagementRole, normalizeRole } from '../config/permissions.js';
import logger from '../utils/logger.js';

let ioInstance = null;

export function initSocketServer(httpServer, envConfig = env) {
  const rawOrigins = envConfig.FRONTEND_URL.split(',').map((o) => o.trim()).filter(Boolean);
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

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Authenticate every Socket.IO connection via JWT
  io.use((socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const token = socket.handshake.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('Authentication error: Missing JWT token'));
      }

      const decoded = jwt.verify(token, envConfig.JWT_SECRET);
      const normalizedRole = normalizeRole(decoded.role);
      socket.user = {
        id: decoded.sub,
        email: decoded.email,
        employeeId: decoded.employeeId || null,
        role: normalizedRole,
        branchIds: Array.isArray(decoded.branchIds) ? decoded.branchIds : ['ALL'],
      };
      return next();
    } catch (err) {
      logger.warn('Socket.IO authentication rejected', { reason: err.message });
      return next(new Error('Authentication error: Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const { id, employeeId, role, branchIds } = socket.user;
    const isPrivileged = isHrOrManagement(role);

    // Join user & role rooms for targeted HRMS notifications
    socket.join(`user:${id}`);
    socket.join(`role:${role}`);
    if (employeeId) {
      socket.join(`employee:${employeeId}`);
    }
    if (isManagementRole(role)) {
      socket.join('role:management');
    }
    if (isPrivileged) {
      socket.join('role:hr_management');
      // Only HR & Management may receive organization-wide / branch-wide live biometric feeds
      if (branchIds.includes('ALL')) {
        socket.join('branch:all');
      }
      for (const branchId of branchIds) {
        if (branchId && branchId !== 'ALL') {
          socket.join(`branch:${branchId}`);
        }
      }
    }

    logger.debug('Socket.IO client connected', {
      socketId: socket.id,
      userId: id,
      role,
      branchIds,
    });

    socket.on('disconnect', (reason) => {
      logger.debug('Socket.IO client disconnected', { socketId: socket.id, reason });
    });
  });

  ioInstance = io;
  return io;
}

export function getSocketServer() {
  return ioInstance;
}

export function emitBranchEvent(branchId, eventName, payload) {
  if (!ioInstance) return;
  if (branchId) {
    ioInstance.to('branch:all').to(`branch:${branchId}`).emit(eventName, payload);
  } else {
    ioInstance.to('branch:all').emit(eventName, payload);
  }
}

export function emitEmployeeEvent(employeeId, eventName, payload) {
  if (!ioInstance || !employeeId) return;
  ioInstance.to(`employee:${employeeId}`).emit(eventName, payload);
}

export function emitUserEvent(userId, eventName, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(eventName, payload);
}
