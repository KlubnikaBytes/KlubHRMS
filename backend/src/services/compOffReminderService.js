import CompOffClaim from '../models/CompOffClaim.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import env from '../config/env.js';
import { dayjs } from '../utils/timezone.js';
import { expireStaleCompOffs, round2 } from '../utils/compOffHelper.js';
import { buildCompOffExpiryReminderEmail, sendMail } from './emailService.js';
import { notifyUserByEmployeeId } from './notificationService.js';
import logger from '../utils/logger.js';

let compOffInterval = null;
let compOffStartupTimeout = null;
let jobRunning = false;

/**
 * 1) Automatically expires any Approved Comp-Offs past 23:59:59 IST on month end.
 * 2) In the last 3 days before month end (IST), notifies employees who still have unused Comp-Off days.
 */
export async function runCompOffMaintenanceJob({ nowDate = null, forceReminder = false } = {}) {
  const currentNow = nowDate ? new Date(nowDate) : new Date();
  const istNow = dayjs(currentNow).tz(env.TIMEZONE);
  const todayStr = istNow.format('YYYY-MM-DD');

  const expiredCount = await expireStaleCompOffs({ nowDate: currentNow });

  const daysUntilMonthEnd = istNow.endOf('month').date() - istNow.date();
  const remindersSent = [];

  if (forceReminder || daysUntilMonthEnd <= 3) {
    const activeClaims = await CompOffClaim.find({
      status: 'Approved',
      remainingDays: { $gt: 0 },
      expiresAt: { $gte: currentNow },
      $or: [
        { expiryReminderSentDate: null },
        { expiryReminderSentDate: { $ne: todayStr } },
      ],
    });

    const groupedByEmployee = new Map();
    for (const claim of activeClaims) {
      if (!groupedByEmployee.has(claim.employeeId)) {
        groupedByEmployee.set(claim.employeeId, []);
      }
      groupedByEmployee.get(claim.employeeId).push(claim);
    }

    for (const [empId, claims] of groupedByEmployee.entries()) {
      const totalRemaining = claims.reduce((sum, c) => round2(sum + Number(c.remainingDays || 0)), 0);
      if (totalRemaining <= 0) continue;

      const expiryDateStr = claims[0].expiryDateStr || istNow.endOf('month').format('YYYY-MM-DD');
      const [employee, user] = await Promise.all([
        Employee.findOne({ employeeId: empId }).select('employeeName officialEmail personalEmail').lean(),
        User.findOne({ employeeId: empId, isActive: true }).select('email name').lean(),
      ]);

      const recipientEmail = employee?.officialEmail || user?.email || employee?.personalEmail || '';
      const employeeName = employee?.employeeName || claims[0].employeeName;

      if (recipientEmail) {
        await sendMail(
          buildCompOffExpiryReminderEmail({
            employeeName,
            employeeEmail: recipientEmail,
            remainingDays: totalRemaining,
            expiryDateStr,
            claims,
          })
        );
      }

      await notifyUserByEmployeeId(empId, {
        title: `Comp-Off Expiring Soon (${expiryDateStr})`,
        message: `You have ${totalRemaining} unused Comp-Off day(s) expiring on ${expiryDateStr} at 23:59:59 IST. Unused days do not carry forward.`,
        type: 'COMPOFF_EXPIRING_SOON',
        relatedRecordId: claims[0].claimCode,
        relatedRoute: '/comp-off',
      });

      await CompOffClaim.updateMany(
        { _id: { $in: claims.map((c) => c._id) } },
        { $set: { expiryReminderSentDate: todayStr } }
      );

      remindersSent.push({
        employeeId: empId,
        remainingDays: totalRemaining,
        expiryDateStr,
        claimsCount: claims.length,
      });
    }
  }

  return {
    expiredCount,
    remindersSent,
  };
}

export function startCompOffScheduler() {
  if (compOffInterval) return;

  const safeRun = async () => {
    if (jobRunning) return;
    jobRunning = true;
    try {
      await runCompOffMaintenanceJob();
    } catch (err) {
      logger.error('Comp-Off scheduled maintenance job failed', { message: err?.message });
    } finally {
      jobRunning = false;
    }
  };

  compOffStartupTimeout = setTimeout(safeRun, 20_000);
  compOffInterval = setInterval(safeRun, 60 * 60 * 1000);
}

export function stopCompOffScheduler() {
  if (compOffStartupTimeout) {
    clearTimeout(compOffStartupTimeout);
    compOffStartupTimeout = null;
  }
  if (compOffInterval) {
    clearInterval(compOffInterval);
    compOffInterval = null;
  }
}
