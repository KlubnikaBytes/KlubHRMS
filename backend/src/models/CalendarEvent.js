import mongoose from 'mongoose';

export const EVENT_TYPES = [
  'HOLIDAY',
  'WEEKLY_OFF',
  'COMPANY_EVENT',
  'MEETING',
  'TRAINING',
  'EMPLOYEE_EVENT',
  'OPTIONAL_HOLIDAY',
  'SPECIAL_WORKING_DAY',
  'RESTRICTED_OFFICE_DAY',
  'ANNUAL_LEAVE_SCHEDULE',
];

const calendarEventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    eventType: { type: String, enum: EVENT_TYPES, required: true, index: true },
    description: { type: String, trim: true, default: '' },
    startDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    endDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    startTime: { type: String, default: '' },
    endTime: { type: String, default: '' },
    allDay: { type: Boolean, default: true },
    applicableDepartments: { type: [String], default: ['ALL'] },
    applicableEmployees: { type: [String], default: ['ALL'] },
    visibility: { type: String, enum: ['ALL', 'MANAGEMENT', 'HR', 'DEPARTMENT'], default: 'ALL' },
    reminderMinutesBefore: { type: Number, default: 60 },
    notifyEmployees: { type: Boolean, default: false },
    createdById: { type: String, required: true },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

calendarEventSchema.index({ startDate: 1, endDate: 1 });

export default mongoose.model('CalendarEvent', calendarEventSchema);
