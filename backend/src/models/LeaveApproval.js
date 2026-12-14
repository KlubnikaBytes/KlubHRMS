import mongoose from 'mongoose';

const leaveApprovalSchema = new mongoose.Schema(
  {
    applicationId: { type: String, required: true, index: true },
    leaveApplicationRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeaveApplication',
      required: true,
    },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    submittedAt: { type: Date, required: true },
    reviewerId: { type: String, required: true },
    reviewerName: { type: String, required: true },
    reviewerRole: { type: String, required: true },
    decision: { type: String, enum: ['APPROVED', 'REJECTED', 'CANCELLED'], required: true },
    remarks: { type: String, default: '' },
    decidedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model('LeaveApproval', leaveApprovalSchema);
