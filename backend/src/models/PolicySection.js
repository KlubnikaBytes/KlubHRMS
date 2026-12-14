import mongoose from 'mongoose';

const subsectionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: '' },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const policySectionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, trim: true, default: '' },
    sortOrder: { type: Number, default: 0 },
    subsections: {
      type: [subsectionSchema],
      default: [],
    },
    createdById: { type: String, default: null },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

policySectionSchema.index({ sortOrder: 1, name: 1 });

export default mongoose.model('PolicySection', policySectionSchema);
