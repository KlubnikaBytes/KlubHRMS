import mongoose from 'mongoose';

const shiftSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    startTime: { type: String, required: true, default: '10:00' },
    endTime: { type: String, required: true, default: '18:00' },
    graceMinutes: { type: Number, default: 15, min: 0, max: 180 },
    earlyDepartureThresholdMinutes: { type: Number, default: 15, min: 0, max: 180 },
    weeklyOffs: { type: [Number], default: [0, 6] },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model('Shift', shiftSchema);
