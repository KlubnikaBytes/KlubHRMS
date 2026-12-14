import AttendanceTransaction from '../models/AttendanceTransaction.js';
import { dayjs } from '../utils/timezone.js';
import env from '../config/env.js';

/**
 * Configurable Attendance Classification Engine.
 *
 * Rules:
 * 1. If the device explicitly reports a valid punchType (IN, OUT, BREAK_IN, BREAK_OUT),
 *    preserve it as 'device_reported'.
 * 2. If the device does NOT provide punchType:
 *    - Never silently convert an unknown event into IN or OUT.
 *    - Only classify using shift configuration + prior punches on the same date if
 *      employee.shiftConfig.autoClassifyPunch === true AND employee is mapped.
 */
export async function classifyPunch({
  explicitPunchType,
  employee,
  punchDate,
  punchTimestamp,
  isTestData = false,
}) {
  if (
    explicitPunchType &&
    ['IN', 'OUT', 'BREAK_IN', 'BREAK_OUT'].includes(explicitPunchType)
  ) {
    return {
      punchType: explicitPunchType,
      punchTypeSource: 'device_reported',
    };
  }

  if (!employee || !employee.shiftConfig || employee.shiftConfig.autoClassifyPunch !== true) {
    return {
      punchType: 'UNKNOWN',
      punchTypeSource: 'unclassified',
    };
  }

  const previousPunches = await AttendanceTransaction.find({
    employeeId: employee.employeeId,
    punchDate,
    isTestData,
    punchTimestamp: { $lt: punchTimestamp },
    punchType: { $in: ['IN', 'OUT'] },
  })
    .sort({ punchTimestamp: -1 })
    .limit(1)
    .lean();

  if (previousPunches.length === 0) {
    const shiftStart = employee.shiftConfig.shiftStart || '10:00';
    const [startH, startM] = shiftStart.split(':').map(Number);
    const localTime = dayjs(punchTimestamp).tz(env.TIMEZONE);
    const punchMinutes = localTime.hour() * 60 + localTime.minute();
    const shiftStartMinutes = startH * 60 + startM;
    const grace = Number(employee.shiftConfig.graceMinutes ?? 15);

    // First punch of the day near/after shift start window -> IN; otherwise leave UNKNOWN if far outside shift end
    const shiftEnd = employee.shiftConfig.shiftEnd || '18:00';
    const [endH, endM] = shiftEnd.split(':').map(Number);
    const shiftEndMinutes = endH * 60 + endM;

    if (punchMinutes >= shiftStartMinutes - 180 && punchMinutes <= shiftEndMinutes + grace) {
      return { punchType: 'IN', punchTypeSource: 'shift_classified' };
    }
    return { punchType: 'UNKNOWN', punchTypeSource: 'unclassified' };
  }

  const lastType = previousPunches[0].punchType;
  return {
    punchType: lastType === 'IN' ? 'OUT' : 'IN',
    punchTypeSource: 'shift_classified',
  };
}
