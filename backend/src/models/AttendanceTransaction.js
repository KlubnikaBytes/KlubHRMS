import mongoose from 'mongoose';

const attendanceTransactionSchema = new mongoose.Schema(
  {
    employeeId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    deviceUserId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    employeeName: {
      type: String,
      default: null,
      trim: true,
    },
    isMapped: {
      type: Boolean,
      default: false,
      index: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    deviceName: {
      type: String,
      default: null,
      trim: true,
    },
    deviceSerialNumber: {
      type: String,
      default: null,
      trim: true,
    },
    branchId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    punchTimestamp: {
      type: Date,
      required: true,
      index: true,
    },
    punchDate: {
      type: String,
      required: true, // YYYY-MM-DD in configured timezone
      index: true,
    },
    punchTime: {
      type: String,
      required: true, // HH:mm:ss in configured timezone
    },
    punchType: {
      type: String,
      enum: ['IN', 'OUT', 'UNKNOWN', 'BREAK_IN', 'BREAK_OUT'],
      default: 'UNKNOWN',
      index: true,
    },
    punchTypeSource: {
      type: String,
      enum: ['device_reported', 'shift_classified', 'manual', 'unclassified'],
      default: 'unclassified',
    },
    verificationMethod: {
      type: String,
      enum: ['Fingerprint', 'Face', 'RFID', 'Password', 'Manual', 'Unknown'],
      default: 'Unknown',
      index: true,
    },
    authStatus: {
      type: String,
      enum: ['success', 'failed', 'unknown'],
      default: 'unknown',
    },
    rawTransaction: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    transactionHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    syncStatus: {
      type: String,
      enum: ['received', 'synced', 'unmapped', 'error'],
      default: 'received',
      index: true,
    },
    source: {
      type: String,
      enum: ['biometric_device', 'manual_admin', 'test_simulator'],
      default: 'biometric_device',
      index: true,
    },
    isTestData: {
      type: Boolean,
      default: false,
      index: true,
    },
    notes: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

attendanceTransactionSchema.index({ punchDate: -1, punchTimestamp: -1 });
attendanceTransactionSchema.index({ employeeId: 1, punchTimestamp: -1 });
attendanceTransactionSchema.index({ deviceId: 1, punchTimestamp: -1 });
attendanceTransactionSchema.index({ branchId: 1, punchDate: -1, isTestData: 1 });

attendanceTransactionSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('AttendanceTransaction', attendanceTransactionSchema);
