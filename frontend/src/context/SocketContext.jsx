import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getAuthToken } from '../services/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const defaultSocketUrl =
  typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : '/';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || defaultSocketUrl;
const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [connectionState, setConnectionState] = useState('disconnected');
  const [lastPunch, setLastPunch] = useState(null);
  const [lastDeviceStatus, setLastDeviceStatus] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const socketRef = useRef(null);
  const listenersRef = useRef(new Set());

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.listNotifications({ limit: 30 });
      setNotifications(res.data || []);
      setUnreadCount(res.unreadCount || 0);
    } catch {
      // ignore initial fetch errors
    }
  }, [user]);

  useEffect(() => {
    refreshNotifications();
  }, [refreshNotifications]);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setConnectionState('disconnected');
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    const token = getAuthToken();
    setConnectionState('connecting');

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 15,
      reconnectionDelay: 1500,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnectionState('connected');
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.on('connect_error', () => {
      setConnectionState('error');
    });

    socket.on('attendance:new-punch', (punch) => {
      setLastPunch(punch);
      const displayName = punch.isMapped
        ? punch.employeeName
        : 'Unmapped Device User ID';
      const timeLabel = punch.displayTime || punch.punchTime || '';
      const testSuffix = punch.isTestData ? ' [TEST DATA]' : '';

      addToast({
        variant: punch.isMapped ? 'live' : 'error',
        title: punch.isMapped ? 'Biometric Punch Received' : 'Unmapped Biometric Punch',
        message: `New attendance punch received – ${displayName} – ${timeLabel}${testSuffix}`,
      });

      listenersRef.current.forEach((cb) => cb('attendance:new-punch', punch));
    });

    socket.on('device:status', (statusPayload) => {
      setLastDeviceStatus(statusPayload);
      listenersRef.current.forEach((cb) => cb('device:status', statusPayload));
    });

    socket.on('attendance:sync', (syncPayload) => {
      listenersRef.current.forEach((cb) => cb('attendance:sync', syncPayload));
    });

    socket.on('attendance:error', (errPayload) => {
      addToast({
        variant: 'error',
        title: 'Device Communication Alert',
        message: errPayload.message || 'Biometric device communication error',
      });
      listenersRef.current.forEach((cb) => cb('attendance:error', errPayload));
    });

    socket.on('notification:new', (notif) => {
      setNotifications((prev) => [notif, ...prev].slice(0, 40));
      setUnreadCount((c) => c + 1);
      addToast({
        variant: 'info',
        title: notif.title || 'HRMS Notification',
        message: notif.message || '',
      });
      listenersRef.current.forEach((cb) => cb('notification:new', notif));
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, addToast]);

  const subscribe = (callback) => {
    listenersRef.current.add(callback);
    return () => {
      listenersRef.current.delete(callback);
    };
  };

  return (
    <SocketContext.Provider
      value={{
        connectionState,
        lastPunch,
        lastDeviceStatus,
        notifications,
        unreadCount,
        refreshNotifications,
        subscribe,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used inside SocketProvider');
  return ctx;
}
