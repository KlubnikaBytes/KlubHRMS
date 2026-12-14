import mongoose from 'mongoose';

const attendanceRegularizationSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    department: { type: String, default: '' },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    requestedInTime: { type: String, default: '' },
    requestedOutTime: { type: String, default: '' },
    requestType: {
      type: String,
      enum: ['MISSING_PUNCH', 'LATE_ARRIVAL', 'EARLY_DEPARTURE', 'WORK_FROM_HOME', 'ON_DUTY'],
      default: 'MISSING_PUNCH',
    },
    reason: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: { type: String, default: null },
    reviewedByName: { type: String, default: null },
    reviewedByRole: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    remarks: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('AttendanceRegularization', attendanceRegularizationSchema);
