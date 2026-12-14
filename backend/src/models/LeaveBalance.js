import mongoose from 'mongoose';

const leaveBalanceSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, index: true },
    leaveTypeCode: { type: String, required: true, uppercase: true, trim: true },
    leaveTypeName: { type: String, required: true, trim: true },
    year: { type: Number, required: true, index: true },
    allocated: { type: Number, default: 0, min: 0 },
    used: { type: Number, default: 0, min: 0 },
    pending: { type: Number, default: 0, min: 0 },
    carriedForward: { type: Number, default: 0, min: 0 },
    manualOverride: { type: Boolean, default: false },
  },
  { timestamps: true }
);

leaveBalanceSchema.index({ employeeId: 1, leaveTypeCode: 1, year: 1 }, { unique: true });

leaveBalanceSchema.virtual('available').get(function available() {
  const val = Math.max(0, (this.allocated || 0) + (this.carriedForward || 0) - (this.used || 0) - (this.pending || 0));
  return Math.round((val + Number.EPSILON) * 100) / 100;
});

leaveBalanceSchema.set('toJSON', { virtuals: true });

export default mongoose.model('LeaveBalance', leaveBalanceSchema);
