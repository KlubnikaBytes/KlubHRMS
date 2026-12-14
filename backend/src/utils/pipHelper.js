import CalendarEvent from '../models/CalendarEvent.js';
import { normalizeRole } from '../config/permissions.js';
import { getTodayDateString } from './timezone.js';

function parseYmdUtc(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatYmdUtc(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

export async function getHolidayCalendarContext(startDateStr, daysAhead = 120) {
  const start = parseYmdUtc(startDateStr || getTodayDateString());
  const end = new Date(start.getTime());
  end.setUTCDate(end.getUTCDate() + Math.max(1, daysAhead));
  const minStr = formatYmdUtc(start);
  const maxStr = formatYmdUtc(end);

  const events = await CalendarEvent.find({
    eventType: { $in: ['HOLIDAY', 'SPECIAL_WORKING_DAY'] },
    startDate: { $lte: maxStr },
    endDate: { $gte: minStr },
  })
    .select('eventType startDate endDate')
    .lean();

  const holidayDates = new Set();
  const specialWorkingDates = new Set();
  for (const ev of events) {
    let cur = parseYmdUtc(ev.startDate < minStr ? minStr : ev.startDate);
    const evEnd = parseYmdUtc(ev.endDate > maxStr ? maxStr : ev.endDate);
    while (cur <= evEnd) {
      const ymd = formatYmdUtc(cur);
      if (ev.eventType === 'HOLIDAY') holidayDates.add(ymd);
      if (ev.eventType === 'SPECIAL_WORKING_DAY') specialWorkingDates.add(ymd);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }
  return { holidayDates, specialWorkingDates };
}

/**
 * Computes exact N working dates starting from startDateStr (skipping weeklyOffs AND
 * company HOLIDAY events unless overridden by SPECIAL_WORKING_DAY).
 */
export function computeWorkingDates(
  startDateStr,
  workingDaysCount = 5,
  weeklyOffs = [0, 6],
  { holidayDates = [], specialWorkingDates = [] } = {}
) {
  const count = Math.max(1, Number(workingDaysCount) || 5);
  const offSet = new Set(Array.isArray(weeklyOffs) && weeklyOffs.length ? weeklyOffs : [0, 6]);
  // Guard against misconfigured weeklyOffs blocking all 7 days
  if (offSet.size >= 7) {
    offSet.clear();
    offSet.add(0);
    offSet.add(6);
  }
  const holidaySet = holidayDates instanceof Set ? holidayDates : new Set(holidayDates || []);
  const specialSet =
    specialWorkingDates instanceof Set ? specialWorkingDates : new Set(specialWorkingDates || []);

  const cursor = parseYmdUtc(startDateStr || getTodayDateString());
  const workingDates = [];
  let safety = 0;

  while (workingDates.length < count && safety < 180) {
    const ymd = formatYmdUtc(cursor);
    const dow = cursor.getUTCDay();
    const isWorking = !holidaySet.has(ymd) && (!offSet.has(dow) || specialSet.has(ymd));
    if (isWorking) {
      workingDates.push(ymd);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }

  return {
    startDate: workingDates[0] || startDateStr || getTodayDateString(),
    endDate: workingDates[workingDates.length - 1] || startDateStr || getTodayDateString(),
    workingDates,
  };
}

export function nextDateStr(dateStr) {
  const d = parseYmdUtc(dateStr);
  d.setUTCDate(d.getUTCDate() + 1);
  return formatYmdUtc(d);
}

export function computeWorkingDayProgress(pip, todayStr = getTodayDateString()) {
  const dates = Array.isArray(pip?.workingDates) ? pip.workingDates : [];
  const totalWorkingDays = dates.length || Number(pip?.workingDaysDuration) || 5;
  if (!dates.length) {
    return {
      totalWorkingDays,
      elapsedWorkingDays: 0,
      remainingWorkingDays: totalWorkingDays,
      currentWorkingDay: 1,
      isPastEndDate: Boolean(pip?.endDate && todayStr > pip.endDate),
    };
  }

  const elapsed = dates.filter((d) => d <= todayStr).length;
  const remaining = Math.max(0, totalWorkingDays - elapsed);
  const currentWorkingDay = Math.min(totalWorkingDays, Math.max(1, elapsed || 1));

  return {
    totalWorkingDays,
    elapsedWorkingDays: elapsed,
    remainingWorkingDays: remaining,
    currentWorkingDay,
    isPastEndDate: Boolean(pip?.endDate && todayStr > pip.endDate),
  };
}

/**
 * Role authority rules for handling someone's PIP:
 * - Nobody can manage/review/close their own PIP.
 * - HR employee PIPs can ONLY be handled by Manager, CEO, or Super Admin.
 * - Manager PIPs can ONLY be handled by CEO or Super Admin.
 * - CEO PIPs can ONLY be handled by Super Admin.
 * - Standard employee PIPs can be handled by HR, Manager, CEO, or Super Admin.
 */
export function canHandleTargetEmployeePip(actorUser, targetEmployeeId, targetRoleRaw = 'employee') {
  if (!actorUser) return false;
  if (actorUser.employeeId && targetEmployeeId && actorUser.employeeId === targetEmployeeId) {
    return false;
  }

  const actorRole = normalizeRole(actorUser.role);
  const targetRole = normalizeRole(targetRoleRaw || 'employee');

  if (actorRole === 'super_admin') {
    return targetRole !== 'super_admin';
  }
  if (actorRole === 'ceo') {
    return targetRole === 'manager' || targetRole === 'hr' || targetRole === 'employee';
  }
  if (actorRole === 'manager') {
    return targetRole === 'hr' || targetRole === 'employee';
  }
  if (actorRole === 'hr') {
    return targetRole === 'employee';
  }
  return false;
}

export function canHrViewerSeePipInManagementQueue(actorUser, pipDoc) {
  if (!actorUser || !pipDoc) return false;
  const actorRole = normalizeRole(actorUser.role);
  if (actorRole === 'super_admin' || actorRole === 'ceo' || actorRole === 'manager') {
    return true;
  }
  if (actorRole === 'hr') {
    // HR should never view or manage HR/Manager/CEO PIP records from the management queue
    return normalizeRole(pipDoc.targetRole || 'employee') === 'employee';
  }
  return false;
}

/**
 * Only Manager, CEO, or Super Admin may reduce the working-day duration of a PIP.
 * HR cannot reduce PIP days, and nobody may self-reduce their own PIP.
 */
export function canReducePipDays(actorUser, targetEmployeeId, targetRoleRaw = 'employee') {
  const actorRole = normalizeRole(actorUser?.role);
  if (!['super_admin', 'ceo', 'manager'].includes(actorRole)) return false;
  return canHandleTargetEmployeePip(actorUser, targetEmployeeId, targetRoleRaw);
}

/**
 * Determine whether a PIP is due for a weekly/periodic update reminder today.
 * Reminders trigger on Mondays OR every 5 working days of an ongoing PIP,
 * capped to at most once per calendar date (`lastWeeklyReminderDate !== todayStr`).
 */
export function isWeeklyPipReminderDue(
  pip,
  todayStr,
  isMondayNow = false,
  holidayDates = new Set()
) {
  if (!pip || !['ACTIVE', 'EXTENDED'].includes(pip.status)) return false;
  if (!todayStr || pip.lastWeeklyReminderDate === todayStr) return false;
  const holidaySet = holidayDates instanceof Set ? holidayDates : new Set(holidayDates || []);
  if (holidaySet.has(todayStr)) return false;

  const workingDates = Array.isArray(pip.workingDates) ? pip.workingDates : [];
  if (!workingDates.length) return false;
  if (pip.startDate && todayStr < pip.startDate) return false;

  if (isMondayNow) {
    return true;
  }

  const elapsedWorkingDays = workingDates.filter((d) => d <= todayStr).length;
  return elapsedWorkingDays >= 5 && elapsedWorkingDays % 5 === 0;
}
