import React from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../services/api';
import { useSocket } from '../context/SocketContext';

export default function NotificationsPage() {
  const { notifications, refreshNotifications } = useSocket();

  const handleMarkAll = async () => {
    await api.markAllNotificationsRead();
    refreshNotifications();
  };

  return (
    <div className="card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Bell size={17} />
          <h3 className="card-title">Notification Center</h3>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleMarkAll}>
          <CheckCheck size={14} /> Mark All Read
        </button>
      </div>
      <div className="card-body">
        {notifications.length === 0 ? (
          <div className="empty-state">You have no notifications.</div>
        ) : (
          notifications.map((n) => (
            <div
              key={n._id}
              style={{
                padding: '12px 14px',
                borderBottom: '1px solid var(--kb-cream-deep)',
                background: n.isRead ? 'var(--kb-white)' : 'var(--kb-cream-deep)',
                borderRadius: 8,
                marginBottom: 6,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong>{n.title}</strong>
                <div style={{ fontSize: 13, color: 'var(--kb-text-muted)', marginTop: 2 }}>{n.message}</div>
                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', marginTop: 4 }}>
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    await api.markNotificationRead(n._id);
                    refreshNotifications();
                  }}
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
