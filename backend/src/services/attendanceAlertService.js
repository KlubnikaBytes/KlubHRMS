import Employee from '../models/Employee.js';
import User from '../models/User.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import AttendanceAlertLog from '../models/AttendanceAlertLog.js';
import CalendarEvent from '../models/CalendarEvent.js';
import LeaveApplication from '../models/LeaveApplication.js';
import BiometricDevice from '../models/BiometricDevice.js';
import env from '../config/env.js';
import logger from '../utils/logger.js';
import { dayjs, formatTimeInZone } from '../utils/timezone.js';
import { summarizeDayTransactions } from './attendanceAnalyticsService.js';
import { notifyUserByEmployeeId } from './notificationService.js';
import { syncZ900Attendance } from './z900LanSyncService.js';
import {
  buildEveningPunchReminderEmail,
  buildLunchEndPunchReminderEmail,
  buildMorningPunchReminderEmail,
  buildOutsideOfficeAlertEmail,
  sendMail,
} from './emailService.js';

const SCHEDULER_INTERVAL_MS = 30 * 1000;
const PRE_ALERT_SYNC_MAX_AGE_MS = 15 * 1000;
const FRESH_DEVICE_MAX_AGE_MS = 180 * 1000;
let alertInterval = null;
let initialSweepTimeout = null;
let isSweepRunning = false;

async function getActiveBiometricDevices() {
  return BiometricDevice.find({
    isActive: true,
    deviceId: { $not: /^TEST/i },
  })
    .select('deviceId status lastSyncAt lastConnectedAt')
    .lean();
}

function getNewestDeviceTimestamp(devices, field) {
  let latest = 0;
  for (const d of devices) {
    const ts = d?.[field] ? new Date(d[field]).getTime() : 0;
    if (Number.isFinite(ts) && ts > latest) latest = ts;
  }
  return latest;
}

function hasFreshOnlineDevice(devices, nowMs) {
  return devices.some((d) => {
    if (d.status !== 'online') return false;
    const syncMs = d.lastSyncAt ? new Date(d.lastSyncAt).getTime() : 0;
    const connMs = d.lastConnectedAt ? new Date(d.lastConnectedAt).getTime() : 0;
    const freshest = Math.max(
      Number.isFinite(syncMs) ? syncMs : 0,
      Number.isFinite(connMs) ? connMs : 0
    );
    return freshest >= nowMs - FRESH_DEVICE_MAX_AGE_MS;
  });
}

/**
 * Computes outside-office duration in whole minutes between outTime and checkTime
 * in IST, strictly excluding overlap with the official lunch break (1:00 PM - 1:30 PM).
 */
export function computeOutsideDurationExcludingLunchMinutes(
  outTime,
  checkTime = new Date(),
  tz = env.TIMEZONE || 'Asia/Kolkata'
) {
  if (!outTime) return 0;
  const startMs = new Date(outTime).getTime();
  const endMs = new Date(checkTime).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }

  const outDayStr = dayjs(startMs).tz(tz).format('YYYY-MM-DD');
  const lunchStartMs = dayjs.tz(`${outDayStr} 13:00:00`, 'YYYY-MM-DD HH:mm:ss', tz).valueOf();
  const lunchEndMs = dayjs.tz(`${outDayStr} 13:30:00`, 'YYYY-MM-DD HH:mm:ss', tz).valueOf();

  const totalOutsideMs = endMs - startMs;
  const overlapMs = Math.max(0, Math.min(endMs, lunchEndMs) - Math.max(startMs, lunchStartMs));
  const netOutsideMs = Math.max(0, totalOutsideMs - overlapMs);
  return Math.floor(netOutsideMs / 60000);
}

/**
 * Resolves whether an employee already has a recorded alert for dedupKey and claims it
 * idempotently using AttendanceAlertLog before sending external notifications/emails.
 */
async function claimAlertSlot(doc) {
  try {
    await AttendanceAlertLog.create(doc);
    return true;
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
}

async function dispatchEmployeeAlert({
  employee,
  recipientEmail,
  dateStr,
  alertType,
  dedupKey,
  outTimestamp = null,
  outsideMinutesExclLunch = 0,
  notifTitle,
  notifMessage,
  notifType,
  mailPayload,
  skipEmail = false,
}) {
  const claimed = await claimAlertSlot({
    dedupKey,
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    recipientEmail: recipientEmail || '',
    dateStr,
    alertType,
    title: notifTitle,
    message: notifMessage,
    sessionOutTime: outTimestamp || null,
    outsideMinutesExcludingLunch: outsideMinutesExclLunch || 0,
    emailSent: false,
  });

  if (!claimed) return false;

  try {
    await notifyUserByEmployeeId(employee.employeeId, {
      title: notifTitle,
      message: notifMessage,
      type: notifType,
      relatedRecordId: dedupKey,
      relatedRoute: '/',
    });
  } catch (err) {
    logger.warn('Attendance alert in-app notification failed', {
      employeeId: employee.employeeId,
      alertType,
      message: err.message,
    });
  }

  let emailSent = false;
  if (!skipEmail && recipientEmail && mailPayload) {
    try {
      const mailRes = await sendMail(mailPayload);
      emailSent = Boolean(mailRes.sent);
    } catch (err) {
      logger.warn('Attendance alert email dispatch failed', {
        employeeId: employee.employeeId,
        alertType,
        message: err.message,
      });
    }
  }

  await AttendanceAlertLog.updateOne({ dedupKey }, { $set: { emailSent } });

  return true;
}

/**
 * Evaluates all active working employees for morning punch reminders, non-lunch
 * outside-office alerts, and evening punch reminders at the given IST instant.
 */
export async function runAttendanceAlertSweep({
  nowDate = new Date(),
  skipLiveSync = false,
  requireFreshDevice = true,
  skipEmail = false,
} = {}) {
  const tz = env.TIMEZONE || 'Asia/Kolkata';
  const nowIst = dayjs(nowDate).tz(tz);
  const dateStr = nowIst.format('YYYY-MM-DD');
  const dayOfWeek = nowIst.day();
  const hhmm = nowIst.hour() * 100 + nowIst.minute();

  // Only inspect inside active alert windows (09:55 .. 20:30 IST) on weekdays/special working days
  const inMorning0955 = hhmm >= 955 && hhmm < 1001;
  const inMorning1001 = hhmm >= 1001 && hhmm <= 1130;
  const inLunchEnd1335 = hhmm >= 1335 && hhmm <= 1415;
  const inOutsideWindow = hhmm >= 800 && hhmm < 1755;
  const inEvening1755 = hhmm >= 1755 && hhmm < 1805;
  const inEvening1805 = hhmm >= 1805 && hhmm <= 2030;

  if (
    !inMorning0955 &&
    !inMorning1001 &&
    !inLunchEnd1335 &&
    !inOutsideWindow &&
    !inEvening1755 &&
    !inEvening1805
  ) {
    return { dateStr, skipped: true, reason: 'outside_alert_hours', alertsCreated: 0 };
  }

  const eventsToday = await CalendarEvent.find({
    startDate: { $lte: dateStr },
    endDate: { $gte: dateStr },
    eventType: { $in: ['HOLIDAY', 'SPECIAL_WORKING_DAY'] },
  }).lean();

  const isCompanyHoliday = eventsToday.some((e) => e.eventType === 'HOLIDAY');
  const isSpecialWorkingDay = eventsToday.some((e) => e.eventType === 'SPECIAL_WORKING_DAY');

  if (isCompanyHoliday) {
    return { dateStr, skipped: true, reason: 'company_holiday', alertsCreated: 0 };
  }

  const nowMs = nowDate.getTime();
  let activeDevices = await getActiveBiometricDevices();

  if (
    env.DEVICE_PROTOCOL === 'lan_sync_agent' &&
    env.DEVICE_PROTOCOL_VERIFIED &&
    !skipLiveSync &&
    env.NODE_ENV !== 'test'
  ) {
    const newestSyncMs = getNewestDeviceTimestamp(activeDevices, 'lastSyncAt');
    if (activeDevices.length === 0 || newestSyncMs < nowMs - PRE_ALERT_SYNC_MAX_AGE_MS) {
      try {
        await syncZ900Attendance({ skipUsers: true, allowLanDiscovery: false });
        activeDevices = await getActiveBiometricDevices();
      } catch (syncErr) {
        logger.warn(
          'Pre-alert Z900 catch-up sync failed; skipping alert sweep to avoid false reminders',
          {
            dateStr,
            message: syncErr.message,
          }
        );
        return { dateStr, skipped: true, reason: 'biometric_sync_unreachable', alertsCreated: 0 };
      }
    }
  }

  if (
    requireFreshDevice &&
    (activeDevices.length > 0 || (env.NODE_ENV !== 'test' && env.DEVICE_PROTOCOL === 'lan_sync_agent')) &&
    !hasFreshOnlineDevice(activeDevices, nowMs)
  ) {
    logger.warn('Biometric device is offline or stale; skipping attendance alert sweep', {
      dateStr,
      deviceCount: activeDevices.length,
    });
    return { dateStr, skipped: true, reason: 'biometric_device_stale_or_offline', alertsCreated: 0 };
  }

  const [employees, users, leavesToday, txsToday] = await Promise.all([
    Employee.find({
      status: { $in: ['active', 'notice_period'] },
      employeeId: { $not: /^TEST/i },
    }).lean(),
    User.find({ isActive: true }).select('_id employeeId email role').lean(),
    LeaveApplication.find({
      status: 'APPROVED',
      dayMode: 'FULL_DAY',
      startDate: { $lte: dateStr },
      endDate: { $gte: dateStr },
    })
      .select('employeeId')
      .lean(),
    AttendanceTransaction.find({ punchDate: dateStr, isTestData: false })
      .sort({ punchTimestamp: 1 })
      .lean(),
  ]);

  const userByEmpId = new Map();
  for (const u of users) {
    if (u.employeeId) userByEmpId.set(u.employeeId, u);
  }
  const onFullLeaveSet = new Set(leavesToday.map((l) => l.employeeId));

  const txByEmpId = new Map();
  for (const tx of txsToday) {
    if (!txByEmpId.has(tx.employeeId)) txByEmpId.set(tx.employeeId, []);
    txByEmpId.get(tx.employeeId).push(tx);
  }

  let alertsCreated = 0;

  for (const emp of employees) {
    const linkedUser = userByEmpId.get(emp.employeeId);
    // CEO and test accounts are exempt from automated attendance punch alerts
    if (linkedUser?.role === 'ceo' || String(emp.employeeId).startsWith('KB-CEO')) continue;

    // Skip employee's assigned weekly off unless overridden as a special working day
    const weeklyOffs = Array.isArray(emp.weeklyOffs) && emp.weeklyOffs.length ? emp.weeklyOffs : [0, 6];
    if (!isSpecialWorkingDay && weeklyOffs.includes(dayOfWeek)) continue;

    // Skip employees on approved full-day leave
    if (onFullLeaveSet.has(emp.employeeId)) continue;

    const recipientEmail =
      String(emp.officialEmail || linkedUser?.email || emp.personalEmail || '').trim();
    const empTxs = txByEmpId.get(emp.employeeId) || [];
    const summary = summarizeDayTransactions(empTxs, emp.shiftConfig || {}, {
      date: dateStr,
      isToday: true,
      nowMs: nowIst.valueOf(),
    });

    const totalPunches = summary.totalPunches || 0;
    const hasOpenIn = Boolean(summary.currentlyOnFloor);
    const currentlyOutside = totalPunches > 0 && !hasOpenIn;
    const lastOutTs =
      summary.lastOut || (empTxs.length ? empTxs[empTxs.length - 1].punchTimestamp : null);

    // 1. Morning punch reminders (09:55 AM & 10:01 AM IST) when still 0 punches
    if (totalPunches === 0 && (inMorning0955 || inMorning1001)) {
      const stage = inMorning1001 ? 'MORNING_1001' : 'MORNING_0955';
      const dedupKey = `${stage}:${emp.employeeId}:${dateStr}`;
      const mailPayload = buildMorningPunchReminderEmail({
        employeeEmail: recipientEmail,
        employeeName: emp.employeeName,
        employeeId: emp.employeeId,
        dateStr,
        stage,
        dedupKey,
      });

      const sent = await dispatchEmployeeAlert({
        employee: emp,
        recipientEmail,
        dateStr,
        alertType: stage,
        dedupKey,
        notifTitle:
          stage === 'MORNING_1001'
            ? 'Urgent: Still No Morning Punch (10:01 AM)'
            : 'Morning Punch-In Reminder (9:55 AM)',
        notifMessage:
          stage === 'MORNING_1001'
            ? `No biometric punch recorded yet on ${dateStr} (10:01 AM IST). Please punch in immediately.`
            : `Friendly reminder: No biometric punch recorded yet on ${dateStr} (9:55 AM IST). Please punch in.`,
        notifType: 'ATTENDANCE_MORNING_REMINDER',
        mailPayload,
        skipEmail,
      });
      if (sent) alertsCreated += 1;
    }

    // 1b. Post-lunch 1:35 PM reminder if employee went out before/during lunch and still has not punched IN
    if (inLunchEnd1335 && currentlyOutside && lastOutTs) {
      const outIst = dayjs(lastOutTs).tz(tz);
      const outHhmm = outIst.hour() * 100 + outIst.minute();
      if (outHhmm < 1335) {
        const dedupKey = `LUNCH_END_1335:${emp.employeeId}:${dateStr}`;
        const outTimeStr = formatTimeInZone(lastOutTs);
        const sentLunch = await dispatchEmployeeAlert({
          employee: emp,
          recipientEmail,
          dateStr,
          alertType: 'LUNCH_END_1335',
          dedupKey,
          outTimestamp: new Date(lastOutTs),
          notifTitle: 'Lunch Time Over – Punching Not Given (1:35 PM)',
          notifMessage: `Lunch break ended at 1:30 PM IST. Your post-lunch punch-in after leaving at ${outTimeStr} IST is still missing at 1:35 PM IST. Please punch IN immediately.`,
          notifType: 'ATTENDANCE_LUNCH_REMINDER',
          mailPayload: buildLunchEndPunchReminderEmail({
            employeeEmail: recipientEmail,
            employeeName: emp.employeeName,
            employeeId: emp.employeeId,
            dateStr,
            outTimeStr,
            dedupKey,
          }),
          skipEmail,
        });
        if (sentLunch) alertsCreated += 1;
      }
    }

    // 2. Outside-office staged alerts (15 min & 20 min excluding 1:00 PM - 1:30 PM lunch)
    if (inOutsideWindow && currentlyOutside && lastOutTs) {
      const outsideMins = computeOutsideDurationExcludingLunchMinutes(lastOutTs, nowDate, tz);
      const outEpoch = new Date(lastOutTs).getTime();
      const outTimeStr = formatTimeInZone(lastOutTs);

      if (outsideMins >= 15) {
        const dedup15 = `OUTSIDE_15M:${emp.employeeId}:${dateStr}:${outEpoch}`;
        const sent15 = await dispatchEmployeeAlert({
          employee: emp,
          recipientEmail,
          dateStr,
          alertType: 'OUTSIDE_15M',
          dedupKey: dedup15,
          outTimestamp: new Date(lastOutTs),
          outsideMinutesExclLunch: outsideMins,
          notifTitle: 'Outside Office Reminder (15+ mins)',
          notifMessage: `You have been outside since ${outTimeStr} IST (${outsideMins}m excluding lunch). Please punch IN when back.`,
          notifType: 'ATTENDANCE_OUTSIDE_ALERT',
          mailPayload: buildOutsideOfficeAlertEmail({
            employeeEmail: recipientEmail,
            employeeName: emp.employeeName,
            employeeId: emp.employeeId,
            dateStr,
            outTimeStr,
            outsideMinutesExclLunch: outsideMins,
            stage: 'OUTSIDE_15M',
            dedupKey: dedup15,
          }),
          skipEmail,
        });
        if (sent15) alertsCreated += 1;
      }

      if (outsideMins >= 20) {
        const dedup20 = `OUTSIDE_20M:${emp.employeeId}:${dateStr}:${outEpoch}`;
        const sent20 = await dispatchEmployeeAlert({
          employee: emp,
          recipientEmail,
          dateStr,
          alertType: 'OUTSIDE_20M',
          dedupKey: dedup20,
          outTimestamp: new Date(lastOutTs),
          outsideMinutesExclLunch: outsideMins,
          notifTitle: 'Outside Office Alert (20+ mins)',
          notifMessage: `Extended outside alert: ${outsideMins}m outside since ${outTimeStr} IST (excluding lunch). Please return & punch IN immediately.`,
          notifType: 'ATTENDANCE_OUTSIDE_ALERT',
          mailPayload: buildOutsideOfficeAlertEmail({
            employeeEmail: recipientEmail,
            employeeName: emp.employeeName,
            employeeId: emp.employeeId,
            dateStr,
            outTimeStr,
            outsideMinutesExclLunch: outsideMins,
            stage: 'OUTSIDE_20M',
            dedupKey: dedup20,
          }),
          skipEmail,
        });
        if (sent20) alertsCreated += 1;
      }
    }

    // 3. Evening 5:55 PM punch-out reminder for employees still checked IN
    if (inEvening1755 && hasOpenIn) {
      const dedupKey = `EVENING_OUT_1755:${emp.employeeId}:${dateStr}`;
      const sent = await dispatchEmployeeAlert({
        employee: emp,
        recipientEmail,
        dateStr,
        alertType: 'EVENING_OUT_1755',
        dedupKey,
        notifTitle: 'Evening Punch-Out Reminder (5:55 PM)',
        notifMessage: `It is 5:55 PM IST. Remember to punch OUT on the biometric device before leaving the office.`,
        notifType: 'ATTENDANCE_EVENING_REMINDER',
        mailPayload: buildEveningPunchReminderEmail({
          employeeEmail: recipientEmail,
          employeeName: emp.employeeName,
          employeeId: emp.employeeId,
          dateStr,
          stage: 'EVENING_OUT_1755',
          hasAnyPunch: true,
          firstInFormatted: summary.firstInDisplay,
          dedupKey,
        }),
        skipEmail,
      });
      if (sent) alertsCreated += 1;
    }

    // 4. Evening 6:05 PM missed-punch alert ("Please do not miss punching")
    if (inEvening1805 && (totalPunches === 0 || hasOpenIn)) {
      const dedupKey = `EVENING_MISSED_1805:${emp.employeeId}:${dateStr}`;
      const sent = await dispatchEmployeeAlert({
        employee: emp,
        recipientEmail,
        dateStr,
        alertType: 'EVENING_MISSED_1805',
        dedupKey,
        notifTitle: 'Please Do Not Miss Punching (6:05 PM)',
        notifMessage:
          totalPunches === 0
            ? `Please do not miss punching! No biometric punches were recorded today (${dateStr}) as of 6:05 PM IST.`
            : `Please do not miss punching out! You have an active IN punch today (${dateStr}) without a final OUT punch.`,
        notifType: 'ATTENDANCE_EVENING_REMINDER',
        mailPayload: buildEveningPunchReminderEmail({
          employeeEmail: recipientEmail,
          employeeName: emp.employeeName,
          employeeId: emp.employeeId,
          dateStr,
          stage: 'EVENING_MISSED_1805',
          hasAnyPunch: totalPunches > 0,
          firstInFormatted: summary.firstInDisplay,
          dedupKey,
        }),
        skipEmail,
      });
      if (sent) alertsCreated += 1;
    }
  }

  return { dateStr, skipped: false, alertsCreated };
}

export function startAttendanceAlertScheduler() {
  stopAttendanceAlertScheduler();

  const tick = async () => {
    if (isSweepRunning) return;
    isSweepRunning = true;
    try {
      await runAttendanceAlertSweep();
    } catch (err) {
      logger.warn('Attendance alert scheduler sweep error', { message: err.message });
    } finally {
      isSweepRunning = false;
    }
  };

  initialSweepTimeout = setTimeout(() => {
    tick();
  }, 8000);
  alertInterval = setInterval(tick, SCHEDULER_INTERVAL_MS);
  logger.info('Started smart attendance alert scheduler', { intervalSec: SCHEDULER_INTERVAL_MS / 1000 });
}

export function stopAttendanceAlertScheduler() {
  if (initialSweepTimeout) {
    clearTimeout(initialSweepTimeout);
    initialSweepTimeout = null;
  }
  if (alertInterval) {
    clearInterval(alertInterval);
    alertInterval = null;
  }
}
