import mongoose from 'mongoose';

const attendanceSummarySchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    branchId: { type: String, default: 'HQ-MAIN', index: true },
    firstIn: { type: Date, default: null },
    lastOut: { type: Date, default: null },
    totalPunches: { type: Number, default: 0 },
    workingMinutes: { type: Number, default: 0 },
    lateMinutes: { type: Number, default: 0 },
    earlyDepartureMinutes: { type: Number, default: 0 },
    missingPunch: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY', 'ON_LEAVE', 'MISSING_PUNCH'],
      default: 'PRESENT',
    },
    regularized: { type: Boolean, default: false },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

attendanceSummarySchema.index({ employeeId: 1, date: 1 }, { unique: true });

export default mongoose.model('AttendanceSummary', attendanceSummarySchema);
