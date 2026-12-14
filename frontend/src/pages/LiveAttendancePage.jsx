import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, FlaskConical, Radio, Search } from 'lucide-react';
import { api } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useToast } from '../context/ToastContext';
import { DataSourceBadge, PunchTypeBadge } from '../components/StatusBadge';

export default function LiveAttendancePage({
  includeTestData,
  setIncludeTestData,
  systemHealth,
}) {
  const { connectionState, subscribe } = useSocket();
  const { addToast } = useToast();

  const [records, setRecords] = useState([]);
  const [devices, setDevices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newIds, setNewIds] = useState(new Set());

  const [filters, setFilters] = useState({
    search: '',
    date: '',
    deviceId: '',
    punchType: '',
    verificationMethod: '',
    page: 1,
  });

  // Development simulator state
  const [simForm, setSimForm] = useState({
    deviceId: '',
    deviceUserId: '101',
    punchType: '',
    verificationMethod: 'Face',
  });
  const [simulating, setSimulating] = useState(false);

  const loadDevices = useCallback(async () => {
    try {
      const res = await api.listDevices();
      const list = res.data || [];
      setDevices(list);
      if (list.length > 0) {
        setSimForm((prev) => (prev.deviceId ? prev : { ...prev, deviceId: list[0].deviceId }));
      }
    } catch {
      // handled in main feed
    }
  }, []);

  const loadAttendance = useCallback(async () => {
    try {
      setError('');
      const res = await api.listAttendance({
        ...filters,
        limit: 20,
        includeTestData: includeTestData ? 'true' : 'false',
      });
      setRecords(res.data || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Failed to load live attendance feed');
    } finally {
      setLoading(false);
    }
  }, [filters, includeTestData]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    setLoading(true);
    loadAttendance();
  }, [loadAttendance]);

  // Prepend real-time Socket.IO punches onto page 1 immediately without refresh
  useEffect(() => {
    return subscribe((event, payload) => {
      if (event !== 'attendance:new-punch') return;
      if (payload.isTestData && !includeTestData) return;
      if (filters.page !== 1) return;
      if (filters.deviceId && payload.deviceId !== filters.deviceId) return;
      if (filters.punchType && payload.punchType !== filters.punchType) return;
      if (filters.verificationMethod && payload.verificationMethod !== filters.verificationMethod) return;
      if (filters.date && payload.punchDate !== filters.date) return;

      setRecords((prev) => {
        if (prev.some((item) => item._id === payload._id)) return prev;
        return [payload, ...prev].slice(0, 20);
      });
      setPagination((prev) => ({ ...prev, total: (prev.total || 0) + 1 }));
      setNewIds((prev) => new Set(prev).add(payload._id));
      setTimeout(() => {
        setNewIds((prev) => {
          const next = new Set(prev);
          next.delete(payload._id);
          return next;
        });
      }, 3000);
    });
  }, [subscribe, includeTestData, filters]);

  const handleSimulatePunch = async (e) => {
    e.preventDefault();
    if (!simForm.deviceId) {
      addToast({
        variant: 'error',
        title: 'No Device Selected',
        message: 'Register a Z900 device first before simulating a punch.',
      });
      return;
    }

    setSimulating(true);
    try {
      if (!includeTestData) {
        setIncludeTestData(true);
      }
      await api.simulatePunch({
        deviceId: simForm.deviceId,
        deviceUserId: simForm.deviceUserId,
        punchType: simForm.punchType || null,
        verificationMethod: simForm.verificationMethod,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Simulation Failed',
        message: err.message,
      });
    } finally {
      setSimulating(false);
    }
  };

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value, page: 1 }));
  };

  return (
    <div>
      {systemHealth?.simulatorAvailable && (
        <div className="card" style={{ marginBottom: 18, borderColor: 'var(--kb-sand)' }}>
          <div className="card-header" style={{ background: 'var(--kb-umber-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FlaskConical size={16} color="var(--kb-umber-deep)" />
              <h3 className="card-title" style={{ color: 'var(--kb-umber-deep)' }}>
                Development Punch Simulator (Generates TEST DATA Only)
              </h3>
            </div>
            <span className="pill pill-purple">Non-Production Testing Tool</span>
          </div>
          <div className="card-body">
            <form onSubmit={handleSimulatePunch} className="filters-bar" style={{ marginBottom: 0 }}>
              <select
                className="select"
                value={simForm.deviceId}
                onChange={(e) => setSimForm((p) => ({ ...p, deviceId: e.target.value }))}
                required
              >
                <option value="">Select Registered Device...</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.deviceName} ({d.deviceId})
                  </option>
                ))}
              </select>

              <input
                className="input"
                type="text"
                value={simForm.deviceUserId}
                onChange={(e) => setSimForm((p) => ({ ...p, deviceUserId: e.target.value }))}
                placeholder="Device User ID (e.g. 101 or 999)"
                required
              />

              <select
                className="select"
                value={simForm.verificationMethod}
                onChange={(e) =>
                  setSimForm((p) => ({ ...p, verificationMethod: e.target.value }))
                }
              >
                <option value="Face">Face</option>
                <option value="Fingerprint">Fingerprint</option>
                <option value="RFID">RFID</option>
                <option value="Password">Password</option>
              </select>

              <select
                className="select"
                value={simForm.punchType}
                onChange={(e) => setSimForm((p) => ({ ...p, punchType: e.target.value }))}
              >
                <option value="">Device Unspecified (Classifier/UNKNOWN)</option>
                <option value="IN">IN</option>
                <option value="OUT">OUT</option>
              </select>

              <button type="submit" className="btn btn-primary" disabled={simulating}>
                <Radio size={15} />
                {simulating ? 'Sending...' : 'Simulate Biometric Punch'}
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h3 className="card-title">Live Biometric Transactions</h3>
            <span className={`pill ${connectionState === 'connected' ? 'pill-success' : 'pill-danger'}`}>
              <span className="pulse-dot" />
              {connectionState === 'connected' ? 'Real-Time Stream Active' : 'Stream Disconnected'}
            </span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadAttendance}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div className="card-body" style={{ paddingBottom: 0 }}>
          <div className="filters-bar">
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{ position: 'absolute', left: 10, top: 11, color: 'var(--kb-taupe)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 30, minWidth: 220 }}
                type="text"
                placeholder="Search employee name or ID..."
                value={filters.search}
                onChange={(e) => updateFilter('search', e.target.value)}
              />
            </div>

            <input
              className="input"
              type="date"
              value={filters.date}
              onChange={(e) => updateFilter('date', e.target.value)}
            />

            <select
              className="select"
              value={filters.deviceId}
              onChange={(e) => updateFilter('deviceId', e.target.value)}
            >
              <option value="">All Devices</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.deviceName}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filters.punchType}
              onChange={(e) => updateFilter('punchType', e.target.value)}
            >
              <option value="">All Punch Types</option>
              <option value="IN">IN</option>
              <option value="OUT">OUT</option>
              <option value="UNKNOWN">UNKNOWN</option>
            </select>

            <select
              className="select"
              value={filters.verificationMethod}
              onChange={(e) => updateFilter('verificationMethod', e.target.value)}
            >
              <option value="">All Verification Modes</option>
              <option value="Face">Face</option>
              <option value="Fingerprint">Fingerprint</option>
              <option value="RFID">RFID</option>
              <option value="Password">Password</option>
              <option value="Manual">Manual</option>
            </select>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setFilters({
                  search: '',
                  date: '',
                  deviceId: '',
                  punchType: '',
                  verificationMethod: '',
                  page: 1,
                })
              }
            >
              Clear Filters
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: '0 20px' }}>
            <div className="banner banner-danger">{error}</div>
          </div>
        )}

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading attendance stream...</div>
          ) : records.length === 0 ? (
            <div className="empty-state">
              No attendance transactions match your current filters.
              {!includeTestData && ' Toggle "Showing TEST DATA" in the top bar if testing with simulated punches.'}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Employee ID</th>
                  <th>Device</th>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Punch Type</th>
                  <th>Verification</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {records.map((tx) => (
                  <tr key={tx._id} className={newIds.has(tx._id) ? 'row-new' : ''}>
                    <td>
                      {tx.isMapped ? (
                        <strong>{tx.employeeName}</strong>
                      ) : (
                        <div>
                          <span className="pill pill-danger">Unmapped Device User ID</span>
                          <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', marginTop: 3 }}>
                            Device PIN: {tx.deviceUserId}
                          </div>
                        </div>
                      )}
                    </td>
                    <td>{tx.employeeId || `PIN:${tx.deviceUserId}`}</td>
                    <td>
                      <div>{tx.deviceName || tx.deviceId}</div>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{tx.branchId}</div>
                    </td>
                    <td>{tx.punchDate}</td>
                    <td>
                      <strong>{tx.punchTime}</strong>
                    </td>
                    <td>
                      <PunchTypeBadge punchType={tx.punchType} />
                    </td>
                    <td>{tx.verificationMethod}</td>
                    <td>
                      <DataSourceBadge isTestData={tx.isTestData} source={tx.source} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="pagination-bar">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page <= 1}
              onClick={() => setFilters((p) => ({ ...p, page: p.page - 1 }))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setFilters((p) => ({ ...p, page: p.page + 1 }))}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
