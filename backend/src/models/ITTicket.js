import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const timelineEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actorId: { type: String, default: null },
    actorName: { type: String, default: '' },
    actorRole: { type: String, default: '' },
    details: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const itTicketSchema = new mongoose.Schema(
  {
    ticketNumber: { type: String, required: true, unique: true, index: true }, // e.g. KB-IT-2026-0001
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    department: { type: String, default: '' },
    designation: { type: String, default: '' },
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: [
        'Laptop / Desktop',
        'Software Issue',
        'Network / Wi-Fi',
        'Email Issue',
        'Account / Login',
        'Printer / Peripheral',
        'Access Permission',
        'Hardware Failure',
        'HRMS Technical Issue',
        'Other',
      ],
      default: 'Other',
    },
    subcategory: { type: String, trim: true, default: '' },
    priority: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
      index: true,
    },
    description: { type: String, required: true, trim: true },
    affectedDevice: { type: String, trim: true, default: '' },
    deviceName: { type: String, trim: true, default: '' },
    operatingSystem: { type: String, trim: true, default: '' },
    locationOrDepartment: { type: String, trim: true, default: '' },
    issueStartedAt: { type: String, trim: true, default: '' },
    workBlocked: { type: Boolean, default: false },
    additionalInfo: { type: String, trim: true, default: '' },
    attachments: { type: [attachmentSchema], default: [] },
    status: {
      type: String,
      enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_EMPLOYEE', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    assignedToId: { type: String, default: null },
    assignedToName: { type: String, default: '' },
    resolutionNotes: { type: String, trim: true, default: '' },
    resolvedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    timeline: { type: [timelineEntrySchema], default: [] },
  },
  { timestamps: true }
);

itTicketSchema.index({ createdAt: -1 });

export default mongoose.model('ITTicket', itTicketSchema);
