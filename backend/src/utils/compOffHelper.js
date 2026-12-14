import CompOffClaim from '../models/CompOffClaim.js';
import AuditLog from '../models/AuditLog.js';
import env from '../config/env.js';
import { ROLES, normalizeRole } from '../config/permissions.js';
import { dayjs } from './timezone.js';
import { ValidationError } from './errors.js';

export const COMPOFF_VALIDITY_NOTICE =
  'Comp-off is applicable only in the month it is approved. It will not carry forward.';

export function round2(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Only Manager and CEO can approve, reject, or adjust a Comp-Off claim,
 * and nobody can act on their own claim (so Manager claims require CEO action).
 * HR and Super Admin are strictly view-only in the Comp-Off module.
 */
export function canActOnCompOffClaim(actorUser, claimEmployeeId, claimUserId = null) {
  const actorRole = normalizeRole(actorUser?.role);
  if (actorRole !== ROLES.MANAGER && actorRole !== ROLES.CEO) {
    return false;
  }
  if (
    actorUser?.employeeId &&
    claimEmployeeId &&
    String(actorUser.employeeId).trim() === String(claimEmployeeId).trim()
  ) {
    return false;
  }
  if (actorUser?.id && claimUserId && String(actorUser.id) === String(claimUserId)) {
    return false;
  }
  return true;
}

/**
 * Computes strict Asia/Kolkata calendar-month expiry info based on the APPROVAL instant.
 * Valid until 23:59:59.999 IST on the last day of the approval calendar month.
 */
export function getMonthExpiryInfoIst(approvalDate = new Date(), tz = env.TIMEZONE) {
  const ist = dayjs(approvalDate).tz(tz);
  const approvalYear = ist.year();
  const approvalMonth = ist.month() + 1;
  const endOfMonthIst = ist.endOf('month');
  const expiryDateStr = endOfMonthIst.format('YYYY-MM-DD');
  const expiresAt = dayjs
    .tz(`${expiryDateStr} 23:59:59`, 'YYYY-MM-DD HH:mm:ss', tz)
    .millisecond(999)
    .toDate();

  return {
    approvalYear,
    approvalMonth,
    monthKey: `${approvalYear}-${String(approvalMonth).padStart(2, '0')}`,
    expiryDateStr,
    expiresAt,
  };
}

export function isCompOffExpired(claim, nowDate = new Date()) {
  if (!claim || claim.status !== 'Approved' || !(Number(claim.remainingDays || 0) > 0)) {
    return false;
  }
  if (!claim.expiresAt) return false;
  return new Date(nowDate).getTime() > new Date(claim.expiresAt).getTime();
}

export function validateAdjustmentDatesAgainstApprovalMonth(adjustments = [], expiryDateStr) {
  if (!expiryDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDateStr)) {
    throw new ValidationError('Invalid Comp-Off approval expiry month');
  }
  const allowedMonthKey = expiryDateStr.slice(0, 7); // YYYY-MM

  for (const adj of adjustments) {
    const dt = String(adj?.adjustmentDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || !dayjs(dt, 'YYYY-MM-DD', true).isValid()) {
      throw new ValidationError(`Invalid adjustment date '${dt}'. Expected YYYY-MM-DD.`);
    }
    if (dt.slice(0, 7) !== allowedMonthKey) {
      throw new ValidationError(
        `Adjustment date ${dt} is outside the approval month (${allowedMonthKey}). ${COMPOFF_VALIDITY_NOTICE}`
      );
    }
  }
}

/**
 * Automatically expires any Approved Comp-Off claims whose approval month ended (23:59:59.999 IST)
 * before `nowDate`. Safe to call on every read, adjustment, payroll computation, and cron tick.
 */
export async function expireStaleCompOffs({ employeeId = null, nowDate = new Date() } = {}) {
  const filter = {
    status: 'Approved',
    remainingDays: { $gt: 0 },
    expiresAt: { $lt: new Date(nowDate) },
  };
  if (employeeId) {
    filter.employeeId = String(employeeId).trim();
  }

  const staleClaims = await CompOffClaim.find(filter).lean();
  if (!staleClaims.length) return 0;

  const staleIds = staleClaims.map((c) => c._id);
  const res = await CompOffClaim.updateMany(
    {
      _id: { $in: staleIds },
      status: 'Approved',
      expiresAt: { $lt: new Date(nowDate) },
    },
    {
      $set: {
        status: 'Expired',
        expiredAt: new Date(nowDate),
      },
    }
  );

  const modified = Number(res.modifiedCount || 0);
  if (modified > 0) {
    await AuditLog.insertMany(
      staleClaims.map((c) => ({
        actorId: 'system',
        actorEmail: 'system@klubnikabytes.com',
        actorRole: 'system',
        action: 'COMPOFF_EXPIRED',
        resourceType: 'CompOffClaim',
        resourceId: c.claimCode,
        details: {
          employeeId: c.employeeId,
          expiryDateStr: c.expiryDateStr,
          unutilizedDaysExpired: c.remainingDays,
        },
      }))
    );
  }

  return modified;
}
