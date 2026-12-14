import mongoose from 'mongoose';

const shiftConfigSchema = new mongoose.Schema(
  {
    shiftName: { type: String, default: 'General Shift' },
    shiftStart: { type: String, default: '10:00' }, // HH:mm in configured timezone
    shiftEnd: { type: String, default: '18:00' },
    graceMinutes: { type: Number, default: 15, min: 0, max: 180 },
    autoClassifyPunch: { type: Boolean, default: false },
  },
  { _id: false }
);

const emergencyContactSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    relationship: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const salaryProfileSchema = new mongoose.Schema(
  {
    basicSalary: { type: Number, default: 0, min: 0 },
    hra: { type: Number, default: 0, min: 0 },
    conveyanceAllowance: { type: Number, default: 0, min: 0 },
    specialAllowance: { type: Number, default: 0, min: 0 },
    otherEarnings: { type: Number, default: 0, min: 0 },
    performanceIncentive: { type: Number, default: 0, min: 0 },
    overtimePay: { type: Number, default: 0, min: 0 },
    professionalTax: { type: Number, default: 0, min: 0 },
    providentFund: { type: Number, default: 0, min: 0 },
    tds: { type: Number, default: 0, min: 0 },
    otherDeductions: { type: Number, default: 0, min: 0 },
    bankName: { type: String, trim: true, default: '' },
    accountNumber: { type: String, trim: true, default: '' },
    accountNumberLast4: { type: String, trim: true, default: '' },
    panNumber: { type: String, trim: true, uppercase: true, default: '' },
    pfNumber: { type: String, trim: true, uppercase: true, default: '' },
    uanNumber: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const employeeSchema = new mongoose.Schema(
  {
    employeeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    employeeName: {
      type: String,
      required: true,
      trim: true,
    },
    // Personal Information
    personalEmail: { type: String, trim: true, lowercase: true, default: '' },
    officialEmail: { type: String, trim: true, lowercase: true, index: true, default: '' },
    mobileNumber: { type: String, trim: true, default: '' },
    dateOfBirth: { type: Date, default: null },
    gender: {
      type: String,
      enum: ['', 'Male', 'Female', 'Non-Binary', 'Prefer not to say'],
      default: '',
    },
    presentAddress: { type: String, trim: true, default: '' },
    permanentAddress: { type: String, trim: true, default: '' },
    emergencyContact: {
      type: emergencyContactSchema,
      default: () => ({}),
    },
    profilePhotoStorageKey: { type: String, default: null },

    // Professional Information
    department: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    departments: {
      type: [String],
      default: [],
      index: true,
    },
    designation: {
      type: String,
      required: true,
      trim: true,
    },
    designations: {
      type: [String],
      default: [],
    },
    isItHelpdeskAgent: {
      type: Boolean,
      default: false,
      index: true,
    },
    isHrHelpdeskAgent: {
      type: Boolean,
      default: false,
      index: true,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    employmentType: {
      type: String,
      enum: ['Full-Time', 'Part-Time', 'Contract', 'Intern', 'Consultant'],
      default: 'Full-Time',
    },
    joiningDate: { type: Date, default: null },
    reportingManagerId: { type: String, trim: true, default: null, index: true },
    reportingManagerName: { type: String, trim: true, default: '' },
    workLocation: { type: String, trim: true, default: 'Office' },
    probationPeriodDays: { type: Number, default: 90, min: 0 },
    workSchedule: { type: String, trim: true, default: 'Mon-Fri (10:00 - 18:00)' },
    weeklyOffs: { type: [Number], default: [0, 6] }, // 0=Sun, 6=Sat

    // Biometric & System Linkage
    deviceUserId: {
      type: String,
      trim: true,
      index: true,
      default: null,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assignedRole: {
      type: String,
      default: 'employee',
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'terminated', 'notice_period', 'separated'],
      default: 'active',
      index: true,
    },
    shiftConfig: {
      type: shiftConfigSchema,
      default: () => ({}),
    },
    salaryProfile: {
      type: salaryProfileSchema,
      default: () => ({}),
      select: false,
    },
    lastWorkingDay: { type: Date, default: null },
    separatedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

employeeSchema.index({ employeeName: 'text', employeeId: 'text', department: 'text', officialEmail: 'text' });

employeeSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model('Employee', employeeSchema);
