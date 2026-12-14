import mongoose from 'mongoose';

const emailLogSchema = new mongoose.Schema(
  {
    channel: {
      type: String,
      enum: [
        'LEAVE',
        'LEAVE_DECISION',
        'ATTENDANCE_ALERT',
        'COMPOFF',
        'REIMBURSEMENT',
        'PAYSLIP',
        'IT_TICKET',
        'PIP',
        'APP_AUTH',
        'NOTIFICATION',
      ],
      required: true,
      index: true,
    },
    from: { type: String, required: true },
    to: { type: String, required: true },
    cc: { type: String, default: '' },
    subject: { type: String, required: true },
    status: {
      type: String,
      enum: ['SENT', 'FAILED', 'SKIPPED_UNCONFIGURED'],
      required: true,
      index: true,
    },
    messageId: { type: String, default: null },
    errorMessage: { type: String, default: null },
    relatedRecordId: { type: String, default: null },
    attemptCount: { type: Number, default: 1 },
  },
  { timestamps: true }
);

emailLogSchema.index({ createdAt: -1 });

export default mongoose.model('EmailLog', emailLogSchema);
