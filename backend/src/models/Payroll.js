import mongoose from 'mongoose';

const payrollSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    department: { type: String, default: '' },
    designation: { type: String, default: '' },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    revision: { type: Number, default: 1, min: 1 },
    earnings: {
      basicSalary: { type: Number, default: 0, min: 0 },
      hra: { type: Number, default: 0, min: 0 },
      conveyanceAllowance: { type: Number, default: 0, min: 0 },
      specialAllowance: { type: Number, default: 0, min: 0 },
      otherEarnings: { type: Number, default: 0, min: 0 },
      performanceIncentive: { type: Number, default: 0, min: 0 },
      overtimePay: { type: Number, default: 0, min: 0 },
    },
    deductions: {
      professionalTax: { type: Number, default: 0, min: 0 },
      providentFund: { type: Number, default: 0, min: 0 },
      tds: { type: Number, default: 0, min: 0 },
      otherDeductions: { type: Number, default: 0, min: 0 },
    },
    grossSalary: { type: Number, required: true, min: 0 },
    lopDeduction: { type: Number, default: 0, min: 0 },
    totalDeductions: { type: Number, required: true, min: 0 },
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
    netPayable: { type: Number, required: true, min: 0 },
    payableDays: { type: Number, default: 30, min: 0 },
    leavesTaken: { type: Number, default: 0, min: 0 },
    lopDays: { type: Number, default: 0, min: 0 },
    paymentDate: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['DRAFT', 'GENERATED', 'PAID', 'SUPERSEDED'],
      default: 'GENERATED',
    },
    createdBy: { type: String, required: true },
    createdByName: { type: String, default: '' },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

payrollSchema.index(
  { employeeId: 1, month: 1, year: 1, revision: 1 },
  { unique: true }
);

export default mongoose.model('Payroll', payrollSchema);
