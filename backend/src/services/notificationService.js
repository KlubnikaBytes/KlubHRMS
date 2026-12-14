import crypto from 'crypto';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emitUserEvent } from '../sockets/index.js';
import logger from '../utils/logger.js';

export async function createNotification({
  recipientUserId,
  recipientEmployeeId = null,
  title,
  message,
  type = 'ANNOUNCEMENT',
  relatedRecordId = null,
  relatedRoute = null,
}) {
  if (!recipientUserId) return null;

  const notification = await Notification.create({
    notificationId: `NTF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    recipientUserId,
    recipientEmployeeId,
    title,
    message,
    type,
    relatedRecordId,
    relatedRoute,
  });

  emitUserEvent(String(recipientUserId), 'notification:new', notification.toJSON());
  return notification;
}

export async function notifyUserByEmployeeId(employeeId, payload) {
  if (!employeeId) return null;
  const user = await User.findOne({ employeeId, isActive: true }).select('_id employeeId').lean();
  if (!user) return null;
  return createNotification({
    recipientUserId: user._id,
    recipientEmployeeId: user.employeeId,
    ...payload,
  });
}

export async function notifyRoles(roles = [], payload = {}, excludeUserId = null) {
  try {
    const query = { isActive: true, role: { $in: roles } };
    if (excludeUserId) {
      query._id = { $ne: excludeUserId };
    }
    const users = await User.find(query).select('_id employeeId').lean();
    await Promise.all(
      users.map((u) =>
        createNotification({
          recipientUserId: u._id,
          recipientEmployeeId: u.employeeId || null,
          ...payload,
        })
      )
    );
  } catch (err) {
    logger.warn('Failed to broadcast role notifications', { message: err.message });
  }
}
