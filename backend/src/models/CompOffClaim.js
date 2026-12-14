import mongoose from 'mongoose';

const compOffAdjustmentSchema = new mongoose.Schema(
  {
    adjustmentDate: { type: String, required: true }, // YYYY-MM-DD inside approval month
    targetType: {
      type: String,
      enum: ['LEAVE', 'ABSENT', 'LWP'],
      default: 'LWP',
    },
    daysUsed: { type: Number, required: true, min: 0.5, max: 1 },
    leaveApplicationId: { type: String, trim: true, default: '' },
    remarks: { type: String, trim: true, default: '' },
    adjustedByUserId: { type: String, required: true },
    adjustedByName: { type: String, default: '' },
    adjustedByRole: { type: String, default: '' },
    adjustedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const attendanceSnapshotSchema = new mongoose.Schema(
  {
    firstIn: { type: Date, default: null },
    lastOut: { type: Date, default: null },
    firstInDisplay: { type: String, default: '--' },
    lastOutDisplay: { type: String, default: '--' },
    floorMinutes: { type: Number, default: 0 },
    floorHoursFormatted: { type: String, default: '0h 0m' },
    totalPunches: { type: Number, default: 0 },
    punchMissing: { type: Boolean, default: true },
    punchStatus: { type: String, default: 'ABSENT' },
    fetchedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const compOffClaimSchema = new mongoose.Schema(
  {
    claimCode: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    employeeName: { type: String, required: true, trim: true },
    department: { type: String, default: '' },
    designation: { type: String, default: '' },
    applicantRole: { type: String, default: 'employee' },

    workedDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    workedDayKind: {
      type: String,
      enum: ['WEEKLY_OFF', 'HOLIDAY', 'WEEKLY_OFF_AND_HOLIDAY', 'OVERTIME_WORKDAY'],
      required: true,
    },
    workedDayLabel: { type: String, default: '' },
    dayType: { type: String, enum: ['FULL_DAY', 'HALF_DAY'], default: 'FULL_DAY' },
    claimedDays: { type: Number, required: true, enum: [0.5, 1] },
    hoursWorked: { type: Number, required: true, min: 0.5, max: 24 },
    reason: { type: String, required: true, trim: true },

    attachment: {
      originalName: { type: String, default: null },
      storageKey: { type: String, default: null },
      mimeType: { type: String, default: null },
      size: { type: Number, default: null },
    },

    attendanceSnapshot: {
      type: attendanceSnapshotSchema,
      default: () => ({}),
    },

    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Used', 'Expired'],
      default: 'Pending',
      index: true,
    },

    approvedDays: { type: Number, default: 0, min: 0, max: 1 },
    usedDays: { type: Number, default: 0, min: 0, max: 1 },
    remainingDays: { type: Number, default: 0, min: 0, max: 1 },

    approvedAt: { type: Date, default: null },
    approvalMonth: { type: Number, min: 1, max: 12, default: null, index: true },
    approvalYear: { type: Number, default: null, index: true },
    expiryDateStr: { type: String, default: null, index: true }, // YYYY-MM-DD last day of approval month
    expiresAt: { type: Date, default: null, index: true },
    expiredAt: { type: Date, default: null },

    reviewedByUserId: { type: String, default: null },
    reviewedByEmployeeId: { type: String, default: null },
    reviewedByName: { type: String, default: '' },
    reviewedByRole: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewRemarks: { type: String, trim: true, default: '' },

    adjustments: { type: [compOffAdjustmentSchema], default: [] },

    expiryReminderSentDate: { type: String, default: null },
    emailNotified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Prevent duplicate active/approved/used/expired claims for the same employee and worked date
compOffClaimSchema.index(
  { employeeId: 1, workedDate: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['Pending', 'Approved', 'Used', 'Expired'] },
    },
  }
);

compOffClaimSchema.index({ status: 1, expiresAt: 1 });
compOffClaimSchema.index({ createdAt: -1 });

export default mongoose.model('CompOffClaim', compOffClaimSchema);
