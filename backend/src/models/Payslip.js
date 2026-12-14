import mongoose from 'mongoose';

const payslipSchema = new mongoose.Schema(
  {
    payslipNumber: { type: String, required: true, unique: true, index: true },
    payrollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payroll',
      required: true,
      index: true,
    },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    officialEmail: { type: String, default: '' },
    designation: { type: String, default: '' },
    department: { type: String, default: '' },
    month: { type: Number, required: true },
    year: { type: Number, required: true },
    revision: { type: Number, default: 1 },
    paymentDate: { type: Date, required: true },
    earnings: { type: mongoose.Schema.Types.Mixed, required: true },
    deductions: { type: mongoose.Schema.Types.Mixed, required: true },
    grossSalary: { type: Number, required: true },
    lopDeduction: { type: Number, default: 0, min: 0 },
    totalDeductions: { type: Number, required: true },
    reimbursementTotal: { type: Number, default: 0, min: 0 },
    reimbursementClaims: {
      type: [
        {
          claimCode: String,
          category: String,
          expenseDate: String,
          approvedAmount: Number,
        },
      ],
      default: [],
    },
    netSalary: { type: Number, required: true },
    payableDays: { type: Number, default: 30 },
    leavesTaken: { type: Number, default: 0 },
    lopDays: { type: Number, default: 0 },
    joiningDate: { type: Date, default: null },
    workLocation: { type: String, default: '' },
    bankName: { type: String, default: '' },
    accountNumber: { type: String, default: '' },
    accountNumberLast4: { type: String, default: '' },
    panNumber: { type: String, default: '' },
    pfNumber: { type: String, default: '' },
    uanNumber: { type: String, default: '' },
    notes: { type: String, default: '' },
    templateVersion: { type: Number, default: 4 },
    pdfStorageKey: { type: String, default: null },
    generatedBy: { type: String, required: true },
    generatedByName: { type: String, default: '' },
    emailedAt: { type: Date, default: null },
    emailedTo: { type: String, default: null },
    emailStatus: {
      type: String,
      enum: ['NOT_SENT', 'SENT', 'FAILED'],
      default: 'NOT_SENT',
    },
  },
  { timestamps: true }
);

payslipSchema.index({ employeeId: 1, year: -1, month: -1 });

export default mongoose.model('Payslip', payslipSchema);
