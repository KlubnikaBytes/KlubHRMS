import mongoose from 'mongoose';

const actionItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    targetMetric: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED'],
      default: 'PENDING',
    },
    employeeNote: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const checkInSchema = new mongoose.Schema(
  {
    note: { type: String, required: true, trim: true },
    actorId: { type: String, required: true },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    actorType: { type: String, enum: ['HANDLER', 'EMPLOYEE'], default: 'HANDLER' },
    visibility: { type: String, enum: ['PUBLIC', 'INTERNAL'], default: 'PUBLIC' },
    progressPercent: { type: Number, min: 0, max: 100, default: null },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: true }
);

const pipSchema = new mongoose.Schema(
  {
    pipCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    employeeId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    employeeName: { type: String, required: true, trim: true },
    department: { type: String, trim: true, default: '' },
    designation: { type: String, trim: true, default: '' },
    targetRole: { type: String, trim: true, default: 'employee', index: true },

    status: {
      type: String,
      enum: ['ACTIVE', 'EXTENDED', 'COMPLETED_PASSED', 'FAILED_ESCALATED', 'CANCELLED'],
      default: 'ACTIVE',
      index: true,
    },
    workingDaysDuration: { type: Number, default: 5, min: 1 },
    startDate: { type: String, required: true, index: true },
    endDate: { type: String, required: true, index: true },
    workingDates: { type: [String], default: [] },
    extensionCount: { type: Number, default: 0, min: 0 },
    reductionCount: { type: Number, default: 0, min: 0 },

    reasonCategory: {
      type: String,
      required: true,
      enum: [
        'Productivity & Delivery',
        'Attendance & Punctuality',
        'Code / Work Quality',
        'Communication & Collaboration',
        'Target / SLA Miss',
        'Policy & Conduct',
        'Other',
      ],
      default: 'Productivity & Delivery',
      index: true,
    },
    reasonSummary: { type: String, required: true, trim: true },
    detailedGaps: { type: [String], default: [] },
    recoveryPlan: { type: String, required: true, trim: true },
    actionItems: { type: [actionItemSchema], default: [] },

    acknowledgedByEmployee: { type: Boolean, default: false },
    acknowledgedAt: { type: Date, default: null },

    initiatedById: { type: String, required: true },
    initiatedByName: { type: String, required: true },
    initiatedByRole: { type: String, required: true },
    assignedReviewerId: { type: String, default: null },
    assignedReviewerName: { type: String, trim: true, default: '' },

    outcomeRemarks: { type: String, trim: true, default: '' },
    completedAt: { type: Date, default: null },

    emailSent: { type: Boolean, default: false },
    emailSentAt: { type: Date, default: null },
    emailRecipient: { type: String, trim: true, default: '' },
    lastWeeklyReminderDate: { type: String, default: null },
    weeklyReminderCount: { type: Number, default: 0, min: 0 },

    checkIns: { type: [checkInSchema], default: [] },
    timeline: {
      type: [
        {
          action: String,
          actorId: String,
          actorName: String,
          actorRole: String,
          details: String,
          timestamp: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

pipSchema.index({ employeeId: 1, status: 1, createdAt: -1 });

export default mongoose.model('PerformanceImprovementPlan', pipSchema);
