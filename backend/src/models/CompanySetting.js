import mongoose from 'mongoose';

const companySettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'GLOBAL' },
    companyName: { type: String, default: 'Klubnika Bytes' },
    brandName: { type: String, default: 'KlubHRMS — a Klubnika Bytes (KB) product' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    defaultNoticePeriodDays: { type: Number, default: 30, min: 0 },
    defaultWeeklyOffs: { type: [Number], default: [0, 6] },
    leaveApprovalPolicy: {
      type: String,
      enum: ['HR_OR_MANAGEMENT', 'MANAGEMENT_ONLY', 'HR_ONLY'],
      default: 'HR_OR_MANAGEMENT',
    },
    authorizedSignatoryName: { type: String, default: 'HR Department' },
    authorizedSignatoryTitle: { type: String, default: 'Human Resources - Klubnika Bytes' },
    companyAddress: { type: String, default: 'Klubnika Bytes HQ' },
    policiesInitialized: { type: Boolean, default: false },
    leaveAccrualStartDate: { type: String, default: '2026-12-01' },
    annualLeaveQuota: { type: Number, default: 14 },
    rolePermissionOverrides: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

export default mongoose.model('CompanySetting', companySettingSchema);
