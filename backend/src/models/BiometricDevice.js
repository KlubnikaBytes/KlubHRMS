import mongoose from 'mongoose';

const biometricDeviceSchema = new mongoose.Schema(
  {
    deviceId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    deviceName: {
      type: String,
      required: true,
      trim: true,
    },
    model: {
      type: String,
      required: true,
      default: 'Z900',
      trim: true,
    },
    manufacturer: {
      type: String,
      required: true,
      default: 'TeamOffice',
      trim: true,
    },
    serialNumber: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
      default: undefined,
    },
    ipAddress: {
      type: String,
      trim: true,
      default: null,
    },
    connectionType: {
      type: String,
      enum: ['wifi', 'tcp_ip', 'cloud_push', 'sync_agent', 'unknown'],
      default: 'wifi',
    },
    protocol: {
      type: String,
      enum: ['unconfigured', 'http_push', 'adms_push', 'etimeoffice_cloud', 'lan_sync_agent'],
      default: 'unconfigured',
    },
    branchId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['online', 'offline', 'unconfigured', 'error', 'syncing'],
      default: 'unconfigured',
      index: true,
    },
    lastConnectedAt: {
      type: Date,
      default: null,
    },
    lastSyncAt: {
      type: Date,
      default: null,
    },
    configuration: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        timezone: 'Asia/Kolkata',
        heartbeatIntervalSec: 60,
        pushPath: '/api/attendance/device-push',
        protocolVerified: false,
        firmwareVersion: null,
        notes: 'Awaiting physical TeamOffice Z900 firmware protocol verification',
      }),
    },
    deviceAuthTokenHash: {
      type: String,
      select: false,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

biometricDeviceSchema.index({ branchId: 1, status: 1 });

biometricDeviceSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.deviceAuthTokenHash;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('BiometricDevice', biometricDeviceSchema);
