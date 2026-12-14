import mongoose from 'mongoose';

const designationSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, unique: true, trim: true },
    department: { type: String, trim: true, default: '' },
    level: { type: Number, default: 1, min: 1 },
    description: { type: String, trim: true, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model('Designation', designationSchema);
