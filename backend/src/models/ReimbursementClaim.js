import mongoose from 'mongoose';

export const REIMBURSEMENT_CATEGORIES = [
  'Travel',
  'Food',
  'Internet/Mobile',
  'Office Supplies',
  'Client Meeting',
  'Medical',
  'Other',
];

const reimbursementClaimSchema = new mongoose.Schema(
  {
    claimCode: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    employeeName: { type: String, required: true, trim: true },
    department: { type: String, default: '' },
    designation: { type: String, default: '' },
    applicantRole: { type: String, default: 'employee' },

    category: {
      type: String,
      enum: REIMBURSEMENT_CATEGORIES,
      required: true,
      index: true,
    },
    expenseDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    claimedAmount: { type: Number, required: true, min: 0.01 },
    approvedAmount: { type: Number, default: 0, min: 0 },
    vendor: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },

    receipt: {
      originalName: { type: String, required: true },
      storageKey: { type: String, required: true },
      mimeType: { type: String, required: true },
      size: { type: Number, required: true },
      sha256: { type: String, required: true, index: true },
    },

    duplicateWarnings: {
      type: [
        {
          matchedClaimCode: String,
          reason: String,
        },
      ],
      default: [],
    },

    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Paid', 'Overdue'],
      default: 'Pending',
      index: true,
    },

    // Strict calendar month of APPROVAL (IST)
    approvedAt: { type: Date, default: null },
    approvalMonth: { type: Number, min: 1, max: 12, default: null, index: true },
    approvalYear: { type: Number, default: null, index: true },
    approvalMonthEndDateStr: { type: String, default: null }, // YYYY-MM-DD last day of approval month
    approvalMonthEndAt: { type: Date, default: null, index: true }, // 23:59:59.999 IST of last day

    // Finalized payroll handling (same month only; never moves to next month)
    separatePaymentRequired: { type: Boolean, default: false, index: true },
    includedInPayrollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payroll',
      default: null,
    },
    includedInPayslipNumber: { type: String, default: null },
    overdueAt: { type: Date, default: null },
    overdueAlertSent: { type: Boolean, default: false },

    reviewedByUserId: { type: String, default: null },
    reviewedByEmployeeId: { type: String, default: null },
    reviewedByName: { type: String, default: '' },
    reviewedByRole: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewRemarks: { type: String, trim: true, default: '' },

    paymentDetails: {
      paymentDate: { type: String, default: null },
      paymentMode: { type: String, trim: true, default: '' },
      referenceNumber: { type: String, trim: true, default: '' },
      paidByUserId: { type: String, default: null },
      paidByName: { type: String, default: '' },
      paidByRole: { type: String, default: '' },
      paidAt: { type: Date, default: null },
    },

    emailNotified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

reimbursementClaimSchema.index({ approvalYear: 1, approvalMonth: 1, status: 1 });
reimbursementClaimSchema.index({ status: 1, approvalMonthEndAt: 1 });
reimbursementClaimSchema.index({ createdAt: -1 });

export default mongoose.model('ReimbursementClaim', reimbursementClaimSchema);
