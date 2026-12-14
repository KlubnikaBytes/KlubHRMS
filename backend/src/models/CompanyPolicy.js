import mongoose from 'mongoose';

const acknowledgementSchema = new mongoose.Schema(
  {
    employeeId: { type: String, required: true },
    employeeName: { type: String, default: '' },
    acknowledgedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const companyPolicySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    contentText: { type: String, trim: true, default: '' },
    sectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PolicySection',
      required: true,
      index: true,
    },
    sectionName: { type: String, required: true, trim: true },
    subsectionId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    subsectionName: { type: String, trim: true, default: '' },
    version: { type: String, trim: true, default: 'v1.0' },
    effectiveDate: { type: Date, default: Date.now },
    storageKey: { type: String, default: null },
    originalName: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    size: { type: Number, default: 0 },
    isPublished: { type: Boolean, default: true, index: true },
    acknowledgedBy: {
      type: [acknowledgementSchema],
      default: [],
    },
    createdById: { type: String, required: true },
    createdByName: { type: String, default: '' },
    updatedById: { type: String, default: null },
    updatedByName: { type: String, default: '' },
  },
  { timestamps: true }
);

companyPolicySchema.index({ sectionId: 1, subsectionId: 1, createdAt: -1 });

export default mongoose.model('CompanyPolicy', companyPolicySchema);
