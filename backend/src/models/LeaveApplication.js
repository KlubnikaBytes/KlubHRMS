import mongoose from 'mongoose';

const leaveApplicationSchema = new mongoose.Schema(
  {
    applicationId: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    designation: { type: String, default: '' },
    department: { type: String, default: '' },
    leaveTypeCode: { type: String, required: true, uppercase: true, trim: true },
    leaveTypeName: { type: String, required: true },
    startDate: { type: String, required: true }, // YYYY-MM-DD
    endDate: { type: String, required: true }, // YYYY-MM-DD
    dayMode: { type: String, enum: ['FULL_DAY', 'HALF_DAY'], default: 'FULL_DAY' },
    halfDaySession: { type: String, enum: ['', 'FIRST_HALF', 'SECOND_HALF'], default: '' },
    totalDays: { type: Number, required: true, min: 0.5 },
    reason: { type: String, required: true, trim: true },
    emergencyContact: { type: String, trim: true, default: '' },
    supportingDocument: {
      originalName: { type: String, default: null },
      storageKey: { type: String, default: null },
      mimeType: { type: String, default: null },
      size: { type: Number, default: null },
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: { type: String, default: null },
    reviewedByName: { type: String, default: null },
    reviewedByRole: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    reviewRemarks: { type: String, default: '' },
    emailNotified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

leaveApplicationSchema.index({ createdAt: -1 });

export default mongoose.model('LeaveApplication', leaveApplicationSchema);
