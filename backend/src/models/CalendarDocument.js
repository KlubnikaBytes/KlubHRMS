import mongoose from 'mongoose';

const calendarDocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    year: { type: Number, required: true, index: true },
    description: { type: String, trim: true, default: '' },
    storageKey: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, default: '' },
    size: { type: Number, default: 0 },
    isVisibleToEmployees: { type: Boolean, default: true, index: true },
    uploadedById: { type: String, required: true },
    uploadedByName: { type: String, default: '' },
  },
  { timestamps: true }
);

calendarDocumentSchema.index({ year: -1, createdAt: -1 });

export default mongoose.model('CalendarDocument', calendarDocumentSchema);
