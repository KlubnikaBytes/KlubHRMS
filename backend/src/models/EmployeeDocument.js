import mongoose from 'mongoose';

export const DOCUMENT_CATEGORIES = [
  'Resume / CV',
  'Offer Letter',
  'Appointment Letter',
  'Aadhaar / Identity Proof',
  'PAN',
  'Educational Certificates',
  'Experience Letters',
  'NDA',
  'Employment Agreement',
  'Salary Documents',
  'Warning Letters',
  'Performance Documents',
  'Resignation Documents',
  'Relieving Letter',
  'Experience Certificate',
  'Other Documents',
];

const employeeDocumentSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    category: { type: String, enum: DOCUMENT_CATEGORIES, required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    issueDate: { type: Date, default: null },
    expiryDate: { type: Date, default: null },
    currentVersion: { type: Number, default: 1 },
    storageKey: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    verificationStatus: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    verificationRemarks: { type: String, default: '' },
    verifiedBy: { type: String, default: null },
    verifiedAt: { type: Date, default: null },
    uploadedById: { type: String, required: true },
    uploadedByName: { type: String, default: '' },
    uploadedByRole: { type: String, default: '' },
    visibleToEmployee: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model('EmployeeDocument', employeeDocumentSchema);
