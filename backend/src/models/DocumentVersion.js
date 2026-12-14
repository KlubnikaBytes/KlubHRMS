import mongoose from 'mongoose';

const documentVersionSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmployeeDocument',
      required: true,
      index: true,
    },
    employeeId: { type: String, required: true, index: true },
    versionNumber: { type: Number, required: true },
    storageKey: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedById: { type: String, required: true },
    uploadedByName: { type: String, default: '' },
    changeNotes: { type: String, default: '' },
  },
  { timestamps: true }
);

export default mongoose.model('DocumentVersion', documentVersionSchema);
