import React, { useCallback, useEffect, useState } from 'react';
import { Download, PlusCircle, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';
import { DataSourceBadge, PunchTypeBadge } from '../components/StatusBadge';

export default function HistoryPage({ includeTestData }) {
  const { addToast } = useToast();
  const [records, setRecords] = useState([]);
  const [devices, setDevices] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    employeeId: '',
    fromDate: '',
    toDate: '',
    deviceId: '',
    punchType: '',
    verificationMethod: '',
    isMapped: '',
    page: 1,
  });

  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    deviceId: '',
    deviceUserId: '',
    timestamp: '',
    punchType: 'IN',
    verificationMethod: 'Manual',
    notes: '',
  });
  const [savingManual, setSavingManual] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [devRes, empRes] = await Promise.all([
        api.listDevices(),
        api.listEmployees({ limit: 100 }),
      ]);
      setDevices(devRes.data || []);
      setEmployees(empRes.data || []);
    } catch {
      // handled below
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listAttendance({
        ...filters,
        limit: 25,
        includeTestData: includeTestData ? 'true' : 'false',
      });
      setRecords(res.data || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      addToast({ variant: 'error', title: 'History Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [filters, includeTestData, addToast]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleExportCsv = async () => {
    try {
      const blob = await api.exportAttendanceCsv({
        ...filters,
        includeTestData: includeTestData ? 'true' : 'false',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance-history-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      addToast({ variant: 'success', title: 'CSV Exported', message: 'Attendance report downloaded' });
    } catch (err) {
      addToast({ variant: 'error', title: 'Export Failed', message: err.message });
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setSavingManual(true);
    try {
      await api.createManualAttendance({
        ...manualForm,
        timestamp: new Date(manualForm.timestamp).toISOString(),
      });
      addToast({ variant: 'success', title: 'Manual Entry Saved', message: 'Attendance recorded' });
      setManualOpen(false);
      loadHistory();
    } catch (err) {
      addToast({ variant: 'error', title: 'Manual Entry Failed', message: err.message });
    } finally {
      setSavingManual(false);
    }
  };

  const updateFilter = (key, value) => {
    setFilters((p) => ({ ...p, [key]: value, page: 1 }));
  };

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Complete Attendance History</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadHistory}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setManualForm({
                  deviceId: devices[0]?.deviceId || '',
                  deviceUserId: employees[0]?.deviceUserId || '',
                  timestamp: new Date().toISOString().slice(0, 16),
                  punchType: 'IN',
                  verificationMethod: 'Manual',
                  notes: '',
                });
                setManualOpen(true);
              }}
            >
              <PlusCircle size={14} /> Manual Entry
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExportCsv}>
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        <div className="card-body" style={{ paddingBottom: 0 }}>
          <div className="filters-bar">
            <select
              className="select"
              value={filters.employeeId}
              onChange={(e) => updateFilter('employeeId', e.target.value)}
            >
              <option value="">All Employees</option>
              {employees.map((emp) => (
                <option key={emp.employeeId} value={emp.employeeId}>
                  {emp.employeeName} ({emp.employeeId})
                </option>
              ))}
            </select>

            <input
              className="input"
              type="date"
              value={filters.fromDate}
              onChange={(e) => updateFilter('fromDate', e.target.value)}
              title="From Date"
            />
            <input
              className="input"
              type="date"
              value={filters.toDate}
              onChange={(e) => updateFilter('toDate', e.target.value)}
              title="To Date"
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
              value={filters.isMapped}
              onChange={(e) => updateFilter('isMapped', e.target.value)}
            >
              <option value="">Mapped & Unmapped</option>
              <option value="true">Mapped Only</option>
              <option value="false">Unmapped Only</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading attendance history...</div>
          ) : records.length === 0 ? (
            <div className="empty-state">No attendance history records found for the selected criteria.</div>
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
                  <th>Classification</th>
                  <th>Verification</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {records.map((tx) => (
                  <tr key={tx._id}>
                    <td>
                      {tx.isMapped ? (
                        <strong>{tx.employeeName}</strong>
                      ) : (
                        <span className="pill pill-danger">
                          Unmapped Device User ID ({tx.deviceUserId})
                        </span>
                      )}
                    </td>
                    <td>{tx.employeeId || `PIN:${tx.deviceUserId}`}</td>
                    <td>
                      <div>{tx.deviceName || tx.deviceId}</div>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                        SN: {tx.deviceSerialNumber || '—'}
                      </div>
                    </td>
                    <td>{tx.punchDate}</td>
                    <td>{tx.punchTime}</td>
                    <td>
                      <PunchTypeBadge punchType={tx.punchType} />
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>{tx.punchTypeSource}</td>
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
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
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

      <Modal
        open={manualOpen}
        title="Record Manual Attendance Override"
        onClose={() => setManualOpen(false)}
      >
        <form onSubmit={handleManualSubmit} className="form-grid">
          <div className="form-field">
            <label>Device</label>
            <select
              className="select"
              required
              value={manualForm.deviceId}
              onChange={(e) => setManualForm((p) => ({ ...p, deviceId: e.target.value }))}
            >
              <option value="">Select Device...</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.deviceName} ({d.deviceId})
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>Device User ID (PIN)</label>
            <input
              className="input"
              required
              value={manualForm.deviceUserId}
              onChange={(e) => setManualForm((p) => ({ ...p, deviceUserId: e.target.value }))}
              placeholder="e.g. 101"
            />
          </div>
          <div className="form-field">
            <label>Date & Time</label>
            <input
              className="input"
              type="datetime-local"
              required
              value={manualForm.timestamp}
              onChange={(e) => setManualForm((p) => ({ ...p, timestamp: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label>Punch Type</label>
            <select
              className="select"
              value={manualForm.punchType}
              onChange={(e) => setManualForm((p) => ({ ...p, punchType: e.target.value }))}
            >
              <option value="IN">IN</option>
              <option value="OUT">OUT</option>
              <option value="BREAK_IN">BREAK_IN</option>
              <option value="BREAK_OUT">BREAK_OUT</option>
            </select>
          </div>
          <div className="form-field" style={{ gridColumn: '1 / -1' }}>
            <label>Audit Reason / Notes</label>
            <input
              className="input"
              value={manualForm.notes}
              onChange={(e) => setManualForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="e.g. Missed punch approved by HR"
            />
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setManualOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingManual}>
              {savingManual ? 'Saving...' : 'Save Manual Entry'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
