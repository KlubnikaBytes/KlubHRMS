import mongoose from 'mongoose';

export const RESIGNATION_STAGES = [
  'RESIGNATION_SUBMITTED',
  'HR_REVIEW',
  'MANAGEMENT_REVIEW',
  'NOTICE_PERIOD',
  'HANDOVER_PROCESS',
  'ASSET_CLEARANCE',
  'FINAL_SETTLEMENT',
  'EXIT_INTERVIEW',
  'RESIGNATION_COMPLETED',
  'REJECTED',
  'WITHDRAWN',
];

const exitChecklistItemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    ownerTeam: { type: String, enum: ['HR', 'IT', 'MANAGEMENT'], default: 'HR' },
    completed: { type: Boolean, default: false },
    completedBy: { type: String, default: null },
    completedAt: { type: Date, default: null },
    remarks: { type: String, default: '' },
  },
  { _id: false }
);

const resignationSchema = new mongoose.Schema(
  {
    resignationCode: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    designation: { type: String, default: '' },
    department: { type: String, default: '' },
    submissionDate: { type: String, required: true }, // YYYY-MM-DD
    proposedLastWorkingDay: { type: String, required: true }, // YYYY-MM-DD
    approvedLastWorkingDay: { type: String, default: null },
    actualLastWorkingDay: { type: String, default: null },
    noticePeriodDays: { type: Number, default: 30, min: 0 },
    noticePeriodExceptionApproved: { type: Boolean, default: false },
    reason: { type: String, required: true, trim: true },
    detailedRemarks: { type: String, trim: true, default: '' },
    supportingDocument: {
      originalName: { type: String, default: null },
      storageKey: { type: String, default: null },
      mimeType: { type: String, default: null },
      size: { type: Number, default: null },
    },
    stage: {
      type: String,
      enum: RESIGNATION_STAGES,
      default: 'RESIGNATION_SUBMITTED',
      index: true,
    },
    managementDecision: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
    },
    managementRemarks: { type: String, default: '' },
    hrRemarks: { type: String, default: '' },
    exitChecklist: { type: [exitChecklistItemSchema], default: [] },
    exitInterviewSummary: { type: String, default: '' },
    finalSettlementNotes: { type: String, default: '' },
    separationFinalized: { type: Boolean, default: false },
    accessRevokedAt: { type: Date, default: null },
    withdrawalReason: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('Resignation', resignationSchema);
