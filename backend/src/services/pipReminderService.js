import Employee from '../models/Employee.js';
import User from '../models/User.js';
import PerformanceImprovementPlan from '../models/PerformanceImprovementPlan.js';
import env from '../config/env.js';
import { dayjs, getTodayDateString } from '../utils/timezone.js';
import { getHolidayCalendarContext, isWeeklyPipReminderDue } from '../utils/pipHelper.js';
import { buildPipNotificationEmail, sendMail } from './emailService.js';
import { notifyRoles, notifyUserByEmployeeId } from './notificationService.js';
import { getReportingContext } from '../utils/reportingManagerHelper.js';

let reminderInterval = null;
let startupTimeout = null;
let checkInFlight = false;

export async function dispatchPipWeeklyReminder(pip, { todayStr = getTodayDateString(), actorName = 'System Scheduler', actorId = null, actorRole = 'system' } = {}) {
  const employee = await Employee.findOne({ employeeId: pip.employeeId }).lean();
  const linkedUser = await User.findOne({ employeeId: pip.employeeId }).select('email').lean();
  const recipientEmail =
    employee?.officialEmail || linkedUser?.email || employee?.personalEmail || pip.emailRecipient || '';

  const deepLinkRoute = `/pip?pip=${encodeURIComponent(pip.pipCode)}`;

  let emailResult = null;
  if (recipientEmail) {
    emailResult = await sendMail(buildPipNotificationEmail(pip, recipientEmail, 'WEEKLY_REMINDER'));
  }

  await notifyUserByEmployeeId(pip.employeeId, {
    title: `Weekly PIP Update Required (${pip.pipCode})`,
    message: `Please open your PIP (${pip.startDate} to ${pip.endDate}) and submit your weekly progress update.`,
    type: 'PIP_REMINDER',
    relatedRecordId: pip.pipCode,
    relatedRoute: deepLinkRoute,
  });

  const oversightRoles =
    String(pip.targetRole || 'employee').toLowerCase() === 'hr'
      ? ['super_admin', 'ceo', 'manager']
      : ['super_admin', 'ceo', 'manager', 'hr'];

  const reportingCtx = await getReportingContext(pip.employeeId);
  if (reportingCtx?.hasDelegatedEmployeeManager && reportingCtx.reportingManagerId) {
    await notifyUserByEmployeeId(reportingCtx.reportingManagerId, {
      title: `Weekly PIP Update Required (${pip.employeeName})`,
      message: `Please review ${pip.employeeName}'s PIP (${pip.pipCode}) weekly progress update.`,
      type: 'PIP_REMINDER',
      relatedRecordId: pip.pipCode,
      relatedRoute: deepLinkRoute,
    });
  }

  await notifyRoles(oversightRoles, {
    title: `Weekly PIP Update Reminder Sent: ${pip.employeeName}`,
    message: `Weekly update reminder sent for ${pip.pipCode} (${pip.workingDaysDuration} working days). Open to review progress or check-ins.`,
    type: 'PIP_REMINDER',
    relatedRecordId: pip.pipCode,
    relatedRoute: deepLinkRoute,
  });

  pip.lastWeeklyReminderDate = todayStr;
  pip.weeklyReminderCount = (pip.weeklyReminderCount || 0) + 1;
  pip.timeline.push({
    action: 'WEEKLY_REMINDER_SENT',
    actorId,
    actorName,
    actorRole,
    details: `Sent weekly progress update reminder (#${pip.weeklyReminderCount}) with direct link ${deepLinkRoute}`,
  });
  await pip.save();

  return {
    pipCode: pip.pipCode,
    employeeId: pip.employeeId,
    employeeName: pip.employeeName,
    route: deepLinkRoute,
    emailSent: Boolean(emailResult?.sent || emailResult?.success),
    weeklyReminderCount: pip.weeklyReminderCount,
  };
}

/**
 * Check all active/extended PIPs and send weekly update reminders on Monday
 * or every 5 working days (at most once per PIP per calendar day).
 */
export async function runWeeklyPipReminderCheck({
  nowDate = null,
  force = false,
  targetPip = null,
  actorUser = null,
} = {}) {
  const istNow = nowDate ? dayjs(nowDate).tz(env.TIMEZONE) : dayjs().tz(env.TIMEZONE);
  const todayStr = istNow.format('YYYY-MM-DD');
  const isMondayNow = istNow.day() === 1;

  if (targetPip) {
    if (!['ACTIVE', 'EXTENDED'].includes(targetPip.status)) {
      return [];
    }
    const result = await dispatchPipWeeklyReminder(targetPip, {
      todayStr,
      actorName: actorUser?.name || 'Management',
      actorId: actorUser?.id || null,
      actorRole: actorUser?.role || 'manager',
    });
    return [result];
  }

  const { holidayDates } = await getHolidayCalendarContext(todayStr, 2);
  const ongoingPips = await PerformanceImprovementPlan.find({
    status: { $in: ['ACTIVE', 'EXTENDED'] },
  });

  const sent = [];
  for (const pip of ongoingPips) {
    if (!force && !isWeeklyPipReminderDue(pip, todayStr, isMondayNow, holidayDates)) {
      continue;
    }
    if (!force && pip.lastWeeklyReminderDate === todayStr) {
      continue;
    }
    const result = await dispatchPipWeeklyReminder(pip, {
      todayStr,
      actorName: actorUser?.name || 'System Scheduler',
      actorId: actorUser?.id || null,
      actorRole: actorUser?.role || 'system',
    });
    sent.push(result);
  }

  return sent;
}

export function startPipReminderScheduler() {
  if (reminderInterval) return;

  const runSafeCheck = async () => {
    if (checkInFlight) return;
    checkInFlight = true;
    try {
      await runWeeklyPipReminderCheck();
    } catch (err) {
      console.error('PIP weekly reminder check failed:', err?.message || err);
    } finally {
      checkInFlight = false;
    }
  };

  startupTimeout = setTimeout(() => {
    runSafeCheck();
  }, 15_000);

  // Check every hour so Monday IST transition or 5-working-day milestones trigger automatically
  reminderInterval = setInterval(runSafeCheck, 60 * 60 * 1000);
}

export function stopPipReminderScheduler() {
  if (startupTimeout) {
    clearTimeout(startupTimeout);
    startupTimeout = null;
  }
  if (reminderInterval) {
    clearInterval(reminderInterval);
    reminderInterval = null;
  }
}
