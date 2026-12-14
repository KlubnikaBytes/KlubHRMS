import Notification from '../models/Notification.js';
import { NotFoundError } from '../utils/errors.js';

export async function listMyNotifications(req, res) {
  const limit = Math.min(Number(req.query.limit) || 40, 100);
  const [items, unreadCount] = await Promise.all([
    Notification.find({ recipientUserId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean(),
    Notification.countDocuments({ recipientUserId: req.user.id, isRead: false }),
  ]);

  res.json({
    success: true,
    data: items,
    unreadCount,
  });
}

export async function markNotificationRead(req, res) {
  const updated = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientUserId: req.user.id },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  if (!updated) throw new NotFoundError('Notification not found');
  res.json({ success: true, data: updated });
}

export async function markAllNotificationsRead(req, res) {
  await Notification.updateMany(
    { recipientUserId: req.user.id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  res.json({ success: true, message: 'All notifications marked as read' });
}
