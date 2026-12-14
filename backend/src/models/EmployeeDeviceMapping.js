import mongoose from 'mongoose';

const employeeDeviceMappingSchema = new mongoose.Schema(
  {
    employeeId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    deviceUserId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    employeeName: {
      type: String,
      required: true,
      trim: true,
    },
    branchId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent conflicting active mappings for the same deviceUserId on the same device
employeeDeviceMappingSchema.index(
  { deviceId: 1, deviceUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
  }
);

employeeDeviceMappingSchema.index({ employeeId: 1, deviceId: 1 });

employeeDeviceMappingSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('EmployeeDeviceMapping', employeeDeviceMappingSchema);
