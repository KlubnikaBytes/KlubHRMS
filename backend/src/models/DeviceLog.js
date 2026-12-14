import mongoose from 'mongoose';

const deviceLogSchema = new mongoose.Schema(
  {
    deviceId: {
      type: String,
      required: true,
      index: true,
    },
    branchId: {
      type: String,
      default: null,
      index: true,
    },
    eventType: {
      type: String,
      enum: [
        'registration',
        'heartbeat',
        'punch_received',
        'duplicate_rejected',
        'auth_failed',
        'protocol_unconfigured',
        'sync_attempt',
        'connection_test',
        'config_updated',
        'status_changed',
        'error',
      ],
      required: true,
      index: true,
    },
    level: {
      type: String,
      enum: ['info', 'warn', 'error'],
      default: 'info',
    },
    protocol: {
      type: String,
      default: 'unconfigured',
    },
    message: {
      type: String,
      required: true,
    },
    ipAddress: {
      type: String,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

deviceLogSchema.index({ deviceId: 1, createdAt: -1 });

export default mongoose.model('DeviceLog', deviceLogSchema);
