import React, { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  Plus,
  RefreshCw,
  Activity,
  FileText,
  Settings,
  KeyRound,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useSocket } from '../context/SocketContext';
import Modal from '../components/Modal';
import { DeviceStatusBadge } from '../components/StatusBadge';

const EMPTY_DEVICE = {
  deviceId: '',
  deviceName: '',
  model: 'Z900',
  manufacturer: 'TeamOffice',
  serialNumber: '',
  ipAddress: '',
  connectionType: 'wifi',
  protocol: 'unconfigured',
  branchId: 'HQ-BLR',
};

export default function DevicesPage() {
  const { addToast } = useToast();
  const { subscribe } = useSocket();

  const [devices, setDevices] = useState([]);
  const [protocolInfo, setProtocolInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState(null);
  const [form, setForm] = useState(EMPTY_DEVICE);
  const [saving, setSaving] = useState(false);

  const [tokenModal, setTokenModal] = useState({ open: false, deviceId: '', token: '' });
  const [logsModal, setLogsModal] = useState({ open: false, device: null, logs: [], loading: false });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [devRes, protoRes] = await Promise.all([
        api.listDevices(),
        api.getProtocolStatus(),
      ]);
      setDevices(devRes.data || []);
      setProtocolInfo(protoRes.data || null);
    } catch (err) {
      addToast({ variant: 'error', title: 'Load Error', message: err.message });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribe((event) => {
      if (event === 'device:status') {
        loadData();
      }
    });
  }, [subscribe, loadData]);

  const openRegister = () => {
    setEditingDevice(null);
    setForm({
      ...EMPTY_DEVICE,
      protocol: protocolInfo?.activeProtocol || 'unconfigured',
    });
    setFormModalOpen(true);
  };

  const openEdit = (dev) => {
    setEditingDevice(dev);
    setForm({
      deviceId: dev.deviceId,
      deviceName: dev.deviceName,
      model: dev.model,
      manufacturer: dev.manufacturer,
      serialNumber: dev.serialNumber || '',
      ipAddress: dev.ipAddress || '',
      connectionType: dev.connectionType || 'wifi',
      protocol: dev.protocol || 'unconfigured',
      branchId: dev.branchId,
    });
    setFormModalOpen(true);
  };

  const handleSaveDevice = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingDevice) {
        await api.updateDevice(editingDevice.deviceId, {
          deviceName: form.deviceName,
          model: form.model,
          manufacturer: form.manufacturer,
          serialNumber: form.serialNumber || undefined,
          ipAddress: form.ipAddress || null,
          connectionType: form.connectionType,
          protocol: form.protocol,
          branchId: form.branchId,
        });
        addToast({ variant: 'success', title: 'Device Updated', message: form.deviceName });
      } else {
        const res = await api.registerDevice({
          ...form,
          serialNumber: form.serialNumber || undefined,
          ipAddress: form.ipAddress || null,
        });
        addToast({ variant: 'success', title: 'Device Registered', message: form.deviceName });
        if (res.data?.deviceAuthToken) {
          setTokenModal({
            open: true,
            deviceId: form.deviceId,
            token: res.data.deviceAuthToken,
          });
        }
      }
      setFormModalOpen(false);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Save Failed', message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (dev) => {
    try {
      const res = await api.testDeviceConnection(dev.deviceId);
      const data = res.data;
      addToast({
        variant: data.reachable ? 'success' : 'info',
        title: `Connection Test: ${dev.deviceId}`,
        message: data.message,
      });
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Connection Test Failed', message: err.message });
    }
  };

  const handleSync = async (dev) => {
    try {
      const res = await api.syncDevice(dev.deviceId);
      const d = res?.data || {};
      const parts = [];
      if (d.updatedNames) parts.push(`${d.updatedNames} name(s) synced`);
      if (d.createdEmployees) parts.push(`${d.createdEmployees} new user(s)`);
      if (d.inserted !== undefined) parts.push(`${d.inserted} new punch(es)`);
      addToast({
        variant: 'success',
        title: 'Sync Completed',
        message: parts.length ? `${dev.deviceName}: ${parts.join(', ')}` : dev.deviceName,
      });
      loadData();
    } catch (err) {
      addToast({
        variant: 'error',
        title: err.code === 'PROTOCOL_UNCONFIGURED' ? 'Protocol Verification Required' : 'Sync Failed',
        message: err.message,
        duration: 7000,
      });
    }
  };

  const handleRotateToken = async (dev) => {
    try {
      const res = await api.rotateDeviceToken(dev.deviceId);
      setTokenModal({
        open: true,
        deviceId: dev.deviceId,
        token: res.data.deviceAuthToken,
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'Token Rotation Failed', message: err.message });
    }
  };

  const openLogs = async (dev) => {
    setLogsModal({ open: true, device: dev, logs: [], loading: true });
    try {
      const res = await api.getDeviceLogs(dev.deviceId, { limit: 50 });
      setLogsModal({ open: true, device: dev, logs: res.data || [], loading: false });
    } catch (err) {
      setLogsModal({ open: true, device: dev, logs: [], loading: false });
      addToast({ variant: 'error', title: 'Logs Error', message: err.message });
    }
  };

  const formatDate = (val) => (val ? new Date(val).toLocaleString() : 'Never');

  return (
    <div>
      {protocolInfo && (
        <div
          className={`card`}
          style={{
            marginBottom: 20,
            borderColor: protocolInfo.protocolVerified ? 'var(--kb-success-border)' : 'var(--kb-warning-border)',
          }}
        >
          <div
            className="card-header"
            style={{ background: protocolInfo.protocolVerified ? 'var(--kb-success-soft)' : 'var(--kb-warning-soft)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <AlertTriangle
                size={18}
                color={protocolInfo.protocolVerified ? 'var(--kb-success)' : 'var(--kb-warning)'}
              />
              <div>
                <h3 className="card-title">
                  TeamOffice Z900 Protocol Status: {protocolInfo.activeProtocol} (
                  {protocolInfo.protocolVerified ? 'Verified' : 'Verification Pending'})
                </h3>
                <div style={{ fontSize: 12.5, color: 'var(--kb-text-muted)' }}>
                  Active Push Path: <code>{protocolInfo.pushPath}</code>
                </div>
              </div>
            </div>
            <span
              className={`pill ${protocolInfo.capabilities?.supportsRemoteSyncPull ? 'pill-info' : 'pill-warning'}`}
            >
              {protocolInfo.capabilities?.supportsRemoteSyncPull
                ? 'Remote Pull Supported'
                : 'Push / Sync Verification Needed'}
            </span>
          </div>
          {!protocolInfo.protocolVerified && (
            <div className="card-body">
              <strong style={{ fontSize: 13.5 }}>
                Required Steps to Activate Live Physical Z900 Hardware:
              </strong>
              <ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13, color: 'var(--kb-text-muted)' }}>
                {(protocolInfo.hardwareInfo?.missingHardwareRequirements || []).map((req, idx) => (
                  <li key={idx} style={{ marginBottom: 4 }}>
                    {req}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div
            className="card-body"
            style={{
              borderTop: '1px solid var(--kb-sand)',
              background: 'var(--kb-cream)',
              fontSize: 12.5,
              color: 'var(--kb-text)',
            }}
          >
            <strong style={{ color: 'var(--kb-cocoa)' }}>
              Remote / Any-Network Live Sync (Outside Office Wi-Fi):
            </strong>
            <div style={{ marginTop: 4, color: 'var(--kb-text-muted)', lineHeight: 1.55 }}>
              Because Z900 listens on a private office Wi-Fi IP (e.g. <code>192.168.1.4:5005</code>), a remote laptop on mobile data cannot reach that local LAN IP directly unless one of the following is active:
              <br />
              <strong>1. Recommended (Office Relay Agent — Zero Router Setup):</strong> Keep one office PC on the office Wi-Fi running <code>start-office-z900-agent.bat</code> (<code>npm --prefix backend run agent:z900</code>). It syncs live punches to MongoDB Atlas and streams them to your remote laptop within 3 seconds.
              <br />
              <strong>2. Direct Remote Bridge (No Extra PC):</strong> Forward TCP port <code>5005</code> on the office router to the Z900 IP (or connect via Tailscale/DDNS) and set that public/DDNS host in the Z900 device&apos;s IP field below.
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={17} />
            <h3 className="card-title">Registered Biometric Terminals</h3>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadData}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openRegister}>
              <Plus size={14} /> Register Device
            </button>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Loading biometric devices...</div>
          ) : devices.length === 0 ? (
            <div className="empty-state">
              No devices registered yet. Click "Register Device" to add your TeamOffice Z900.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Device Name</th>
                  <th>Model / Serial</th>
                  <th>IP & Connection</th>
                  <th>Branch</th>
                  <th>Status</th>
                  <th>Last Connected</th>
                  <th>Last Sync</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((dev) => (
                  <tr key={dev.deviceId}>
                    <td>
                      <strong>{dev.deviceName}</strong>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>ID: {dev.deviceId}</div>
                    </td>
                    <td>
                      <div>
                        {dev.manufacturer} {dev.model}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                        SN: {dev.serialNumber || 'Not set'}
                      </div>
                    </td>
                    <td>
                      <div>{dev.ipAddress || 'Dynamic / Wi-Fi'}</div>
                      <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                        {dev.connectionType} · {dev.protocol}
                      </div>
                    </td>
                    <td>{dev.branchId}</td>
                    <td>
                      <DeviceStatusBadge status={dev.status} />
                    </td>
                    <td style={{ fontSize: 12.5 }}>{formatDate(dev.lastConnectedAt)}</td>
                    <td style={{ fontSize: 12.5 }}>{formatDate(dev.lastSyncAt)}</td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEdit(dev)}
                          title="Edit & Configure Device"
                        >
                          <Settings size={13} /> Configure
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleTestConnection(dev)}
                          title="Test Connection"
                        >
                          <Activity size={13} /> Test
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openLogs(dev)}
                          title="View Device Logs"
                        >
                          <FileText size={13} /> Logs
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleSync(dev)}
                          title="Sync Attendance"
                        >
                          <RefreshCw size={13} /> Sync
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleRotateToken(dev)}
                          title="Rotate Device Auth Token"
                        >
                          <KeyRound size={13} /> Token
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <Modal
        open={formModalOpen}
        title={editingDevice ? `Configure ${editingDevice.deviceName}` : 'Register TeamOffice Z900'}
        onClose={() => setFormModalOpen(false)}
      >
        <form onSubmit={handleSaveDevice} className="form-grid">
          <div className="form-field">
            <label>Device ID</label>
            <input
              className="input"
              required
              disabled={Boolean(editingDevice)}
              value={form.deviceId}
              onChange={(e) => setForm((p) => ({ ...p, deviceId: e.target.value }))}
              placeholder="Z900-BLR-01"
            />
          </div>
          <div className="form-field">
            <label>Device Name</label>
            <input
              className="input"
              required
              value={form.deviceName}
              onChange={(e) => setForm((p) => ({ ...p, deviceName: e.target.value }))}
              placeholder="Main Lobby Z900"
            />
          </div>
          <div className="form-field">
            <label>Manufacturer</label>
            <input
              className="input"
              required
              value={form.manufacturer}
              onChange={(e) => setForm((p) => ({ ...p, manufacturer: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label>Model</label>
            <input
              className="input"
              required
              value={form.model}
              onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
            />
          </div>
          <div className="form-field">
            <label>Serial Number (Optional)</label>
            <input
              className="input"
              value={form.serialNumber}
              onChange={(e) => setForm((p) => ({ ...p, serialNumber: e.target.value }))}
              placeholder="TOZ900-..."
            />
          </div>
          <div className="form-field">
            <label>IP Address (Optional)</label>
            <input
              className="input"
              value={form.ipAddress}
              onChange={(e) => setForm((p) => ({ ...p, ipAddress: e.target.value }))}
              placeholder="192.168.1.150"
            />
          </div>
          <div className="form-field">
            <label>Connection Type</label>
            <select
              className="select"
              value={form.connectionType}
              onChange={(e) => setForm((p) => ({ ...p, connectionType: e.target.value }))}
            >
              <option value="wifi">Wi-Fi</option>
              <option value="tcp_ip">TCP/IP</option>
              <option value="cloud_push">Cloud Push</option>
              <option value="sync_agent">Local Sync Agent</option>
            </select>
          </div>
          <div className="form-field">
            <label>Protocol Adapter</label>
            <select
              className="select"
              value={form.protocol}
              onChange={(e) => setForm((p) => ({ ...p, protocol: e.target.value }))}
            >
              <option value="unconfigured">unconfigured (Verification Pending)</option>
              <option value="http_push">http_push (Direct Wi-Fi HTTPS)</option>
              <option value="adms_push">adms_push (ADMS Cloud Push)</option>
              <option value="etimeoffice_cloud">etimeoffice_cloud (eTimeOffice API)</option>
              <option value="lan_sync_agent">lan_sync_agent (Office LAN Sync Bridge)</option>
            </select>
          </div>
          <div className="form-field">
            <label>Branch ID</label>
            <input
              className="input"
              required
              value={form.branchId}
              onChange={(e) => setForm((p) => ({ ...p, branchId: e.target.value }))}
              placeholder="HQ-BLR"
            />
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setFormModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Device'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={tokenModal.open}
        title={`Device Auth Token — ${tokenModal.deviceId}`}
        onClose={() => setTokenModal({ open: false, deviceId: '', token: '' })}
      >
        <p style={{ marginTop: 0, fontSize: 13.5, color: 'var(--kb-text-muted)' }}>
          Copy and store this token securely now. It is hashed in MongoDB and will{' '}
          <strong>not</strong> be shown again. Pass it via header{' '}
          <code>x-device-token</code> when sending authenticated push requests.
        </p>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'var(--kb-cream-deep)',
            padding: 12,
            borderRadius: 8,
            fontFamily: 'monospace',
            fontSize: 13,
            wordBreak: 'break-all',
          }}
        >
          <span style={{ flex: 1 }}>{tokenModal.token}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(tokenModal.token);
              addToast({ variant: 'success', title: 'Copied', message: 'Device token copied' });
            }}
          >
            <Copy size={13} /> Copy
          </button>
        </div>
      </Modal>

      <Modal
        open={logsModal.open}
        title={`Device Communication Logs — ${logsModal.device?.deviceName || ''}`}
        onClose={() => setLogsModal({ open: false, device: null, logs: [], loading: false })}
      >
        {logsModal.loading ? (
          <div className="loading-state">Loading device logs...</div>
        ) : logsModal.logs.length === 0 ? (
          <div className="empty-state">No communication logs recorded for this device yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Level</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {logsModal.logs.map((log) => (
                  <tr key={log._id}>
                    <td style={{ fontSize: 12 }}>{new Date(log.createdAt).toLocaleString()}</td>
                    <td>
                      <code>{log.eventType}</code>
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          log.level === 'error'
                            ? 'pill-danger'
                            : log.level === 'warn'
                              ? 'pill-warning'
                              : 'pill-info'
                        }`}
                      >
                        {log.level}
                      </span>
                    </td>
                    <td style={{ fontSize: 13 }}>{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
}
