import mongoose from 'mongoose';

const hrTicketSchema = new mongoose.Schema(
  {
    ticketNumber: {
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
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      required: true,
      enum: [
        'Payroll & Salary',
        'Leave & Attendance',
        'Benefits & Insurance',
        'Company Policy',
        'Documents & Letters',
        'Onboarding & Induction',
        'Appraisal & Feedback',
        'Workplace & Grievance',
        'Exit & Full-Final',
        'Other',
      ],
      index: true,
    },
    subcategory: { type: String, trim: true, default: '' },
    priority: {
      type: String,
      required: true,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
      index: true,
    },
    description: { type: String, required: true, trim: true },
    relatedPeriod: { type: String, trim: true, default: '' },
    locationOrDepartment: { type: String, trim: true, default: '' },
    isConfidential: { type: Boolean, default: false },
    workBlocked: { type: Boolean, default: false },
    additionalInfo: { type: String, trim: true, default: '' },
    attachments: {
      type: [
        {
          originalName: String,
          storageKey: String,
          mimeType: String,
          size: Number,
        },
      ],
      default: [],
    },
    status: {
      type: String,
      enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_EMPLOYEE', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    assignedToId: { type: String, default: null },
    assignedToName: { type: String, trim: true, default: '' },
    resolutionNotes: { type: String, trim: true, default: '' },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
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

hrTicketSchema.index({ employeeId: 1, status: 1, createdAt: -1 });

export default mongoose.model('HRTicket', hrTicketSchema);
