import React from 'react';

export function PunchTypeBadge({ punchType }) {
  if (punchType === 'IN' || punchType === 'BREAK_IN') {
    return <span className="pill pill-success">{punchType}</span>;
  }
  if (punchType === 'OUT' || punchType === 'BREAK_OUT') {
    return <span className="pill pill-info">{punchType}</span>;
  }
  return <span className="pill pill-neutral">{punchType || 'UNKNOWN'}</span>;
}

export function DeviceStatusBadge({ status }) {
  if (status === 'online') return <span className="pill pill-success">Online</span>;
  if (status === 'offline') return <span className="pill pill-danger">Offline</span>;
  if (status === 'unconfigured') return <span className="pill pill-warning">Unconfigured</span>;
  if (status === 'error') return <span className="pill pill-danger">Error</span>;
  return <span className="pill pill-neutral">{status}</span>;
}

export function DataSourceBadge({ isTestData, source }) {
  if (isTestData) {
    return <span className="pill pill-purple">TEST DATA</span>;
  }
  if (source === 'manual_admin') {
    return <span className="pill pill-neutral">Manual</span>;
  }
  return <span className="pill pill-success">Biometric</span>;
}
