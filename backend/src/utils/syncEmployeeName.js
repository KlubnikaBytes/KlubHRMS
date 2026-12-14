import Employee from '../models/Employee.js';
import User from '../models/User.js';
import EmployeeDeviceMapping from '../models/EmployeeDeviceMapping.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import AttendanceSummary from '../models/AttendanceSummary.js';

/**
 * Propagates a cleaned employee display name across Employee, User, Device Mapping,
 * and Attendance collections so UI views stay consistent after a Z900 or HR rename.
 */
export async function syncEmployeeDisplayName(employeeId, rawName) {
  const cleanName = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!employeeId || !cleanName || /^Device User \d+$/i.test(cleanName)) {
    return false;
  }

  await Promise.all([
    Employee.updateOne({ employeeId }, { $set: { employeeName: cleanName } }),
    User.updateMany({ employeeId }, { $set: { name: cleanName } }),
    EmployeeDeviceMapping.updateMany(
      { employeeId, isActive: true },
      { $set: { employeeName: cleanName } }
    ),
    AttendanceTransaction.updateMany(
      { employeeId },
      { $set: { employeeName: cleanName } }
    ),
    AttendanceSummary.updateMany(
      { employeeId },
      { $set: { employeeName: cleanName } }
    ),
  ]);

  return true;
}
