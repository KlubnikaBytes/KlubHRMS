import mongoose from 'mongoose';

const attendanceAlertLogSchema = new mongoose.Schema(
  {
    dedupKey: { type: String, required: true, unique: true, index: true },
    dateStr: { type: String, required: true, index: true }, // YYYY-MM-DD (IST)
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, default: '' },
    recipientEmail: { type: String, default: '' },
    alertType: {
      type: String,
      enum: [
        'MORNING_0955',
        'MORNING_1001',
        'LUNCH_END_1335',
        'OUTSIDE_15M',
        'OUTSIDE_20M',
        'EVENING_OUT_1755',
        'EVENING_MISSED_1805',
      ],
      required: true,
      index: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    emailSent: { type: Boolean, default: false },
    sessionOutTime: { type: Date, default: null },
    outsideMinutesExcludingLunch: { type: Number, default: 0 },
  },
  { timestamps: true }
);

attendanceAlertLogSchema.index({ employeeId: 1, dateStr: 1, createdAt: -1 });

export default mongoose.model('AttendanceAlertLog', attendanceAlertLogSchema);
