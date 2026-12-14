import Employee from '../models/Employee.js';
import BiometricDevice from '../models/BiometricDevice.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import { getTodayDateString } from '../utils/timezone.js';

export async function getDashboardStats({ branchFilter = null, includeTestData = false } = {}) {
  const today = getTodayDateString();

  const employeeQuery = { status: 'active' };
  const deviceQuery = {};
  const txQuery = { punchDate: today };

  if (branchFilter) {
    employeeQuery.branch = branchFilter;
    deviceQuery.branchId = branchFilter;
    txQuery.branchId = branchFilter;
  }

  if (!includeTestData) {
    txQuery.isTestData = false;
  }

  const [
    totalEmployees,
    devices,
    todayTransactions,
    recentPunches,
  ] = await Promise.all([
    Employee.countDocuments(employeeQuery),
    BiometricDevice.find(deviceQuery).sort({ updatedAt: -1 }).lean(),
    AttendanceTransaction.find(txQuery).sort({ punchTimestamp: 1 }).lean(),
    AttendanceTransaction.find({
      ...(branchFilter ? { branchId: branchFilter } : {}),
      ...(!includeTestData ? { isTestData: false } : {}),
    })
      .sort({ punchTimestamp: -1 })
      .limit(12)
      .lean(),
  ]);

  const presentEmployeeIds = new Set();
  const latestPunchByEmployee = new Map();
  let totalInPunches = 0;
  let totalOutPunches = 0;
  let unclassifiedPunches = 0;

  for (const tx of todayTransactions) {
    if (tx.employeeId) {
      presentEmployeeIds.add(tx.employeeId);
      latestPunchByEmployee.set(tx.employeeId, tx.punchType);
    }
    if (tx.punchType === 'IN') totalInPunches += 1;
    else if (tx.punchType === 'OUT') totalOutPunches += 1;
    else if (tx.punchType === 'UNKNOWN') unclassifiedPunches += 1;
  }

  // Compute Currently Inside Office ONLY when latest punches for present employees are reliably classified
  let insideCount = 0;
  let unreliableCount = 0;
  for (const lastType of latestPunchByEmployee.values()) {
    if (lastType === 'IN' || lastType === 'BREAK_IN') {
      insideCount += 1;
    } else if (lastType === 'UNKNOWN') {
      unreliableCount += 1;
    }
  }

  const currentlyInsideReliable =
    todayTransactions.length === 0 || (unclassifiedPunches === 0 && unreliableCount === 0);

  const connectedDevices = devices.filter((d) => d.status === 'online').length;
  const disconnectedDevices = devices.filter((d) => d.status !== 'online').length;

  // Hourly timeline for today
  const hourlyBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour: `${String(hour).padStart(2, '0')}:00`,
    total: 0,
    inCount: 0,
    outCount: 0,
    unknownCount: 0,
  }));

  for (const tx of todayTransactions) {
    const hour = Number((tx.punchTime || '00:00:00').split(':')[0]);
    if (hour >= 0 && hour < 24) {
      hourlyBuckets[hour].total += 1;
      if (tx.punchType === 'IN') hourlyBuckets[hour].inCount += 1;
      else if (tx.punchType === 'OUT') hourlyBuckets[hour].outCount += 1;
      else hourlyBuckets[hour].unknownCount += 1;
    }
  }

  const presentToday = presentEmployeeIds.size;
  const absentToday = Math.max(0, totalEmployees - presentToday);

  return {
    date: today,
    includeTestData,
    summary: {
      totalEmployees,
      presentToday,
      absentToday,
      totalInPunches,
      totalOutPunches,
      unclassifiedPunches,
      currentlyInsideOffice: currentlyInsideReliable ? insideCount : null,
      currentlyInsideNote: currentlyInsideReliable
        ? 'Derived from reliable IN/OUT punch states'
        : `${unclassifiedPunches} unclassified punch(es) today; enable verified IN/OUT reporting or shift classification for exact inside count.`,
      connectedDevices,
      disconnectedDevices,
      totalDevices: devices.length,
    },
    devices,
    recentPunches,
    timeline: hourlyBuckets,
  };
}
