import crypto from 'crypto';
import fs from 'fs';
import ReimbursementClaim from '../models/ReimbursementClaim.js';
import AuditLog from '../models/AuditLog.js';
import env from '../config/env.js';
import { ROLES, normalizeRole } from '../config/permissions.js';
import { dayjs } from './timezone.js';
import { notifyRoles } from '../services/notificationService.js';

export const REIMBURSEMENT_MONTH_RULE_NOTICE =
  'Approved reimbursements apply ONLY to the calendar month in which they are approved (IST), never to the expense month or next month.';

export function roundMoney(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Only Manager and CEO can approve, reject, adjust, or mark a reimbursement claim as Paid.
 * HR and Super Admin are strictly view-only; nobody can act on their own claim.
 * Manager's own claim -> CEO only; CEO's own claim -> Manager only.
 */
export function canActOnReimbursement(actorUser, claimEmployeeId, claimUserId = null, claimApplicantRole = null) {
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
  const targetRole = normalizeRole(claimApplicantRole);
  if (targetRole === ROLES.MANAGER && actorRole !== ROLES.CEO) {
    return false;
  }
  if (targetRole === ROLES.CEO && actorRole !== ROLES.MANAGER) {
    return false;
  }
  return true;
}

export function getApprovalMonthWindowIst(approvalDate = new Date(), tz = env.TIMEZONE) {
  const ist = dayjs(approvalDate).tz(tz);
  const approvalYear = ist.year();
  const approvalMonth = ist.month() + 1;
  const endOfMonthIst = ist.endOf('month');
  const approvalMonthEndDateStr = endOfMonthIst.format('YYYY-MM-DD');
  const approvalMonthEndAt = dayjs
    .tz(`${approvalMonthEndDateStr} 23:59:59`, 'YYYY-MM-DD HH:mm:ss', tz)
    .millisecond(999)
    .toDate();

  return {
    approvalYear,
    approvalMonth,
    monthKey: `${approvalYear}-${String(approvalMonth).padStart(2, '0')}`,
    approvalMonthEndDateStr,
    approvalMonthEndAt,
  };
}

export function computeFileSha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Detects potential duplicate claims for the same employee:
 * 1) Same expenseDate + claimedAmount + vendor (case-insensitive)
 * 2) Identical receipt file SHA-256 hash
 */
export async function detectPotentialDuplicates({
  employeeId,
  expenseDate,
  claimedAmount,
  vendor,
  sha256,
  excludeClaimId = null,
}) {
  const cleanVendor = String(vendor || '').trim().toLowerCase();
  const candidates = await ReimbursementClaim.find({
    employeeId,
    status: { $nin: ['Cancelled', 'Rejected'] },
    ...(excludeClaimId ? { _id: { $ne: excludeClaimId } } : {}),
    $or: [
      { expenseDate, claimedAmount: Number(claimedAmount) },
      ...(sha256 ? [{ 'receipt.sha256': sha256 }] : []),
    ],
  })
    .select('claimCode expenseDate claimedAmount vendor receipt.sha256')
    .lean();

  const warnings = [];
  for (const c of candidates) {
    const reasons = [];
    if (
      c.expenseDate === expenseDate &&
      Math.abs(Number(c.claimedAmount) - Number(claimedAmount)) < 0.01 &&
      String(c.vendor || '').trim().toLowerCase() === cleanVendor
    ) {
      reasons.push('Same expense date, amount, and vendor');
    }
    if (sha256 && c.receipt?.sha256 === sha256) {
      reasons.push('Identical receipt file hash');
    }
    if (reasons.length > 0) {
      warnings.push({
        matchedClaimCode: c.claimCode,
        reason: reasons.join(' & '),
      });
    }
  }
  return warnings;
}

/**
 * Transitions unpaid Approved reimbursement claims whose approval calendar month has ended
 * (after 23:59:59.999 IST on month-end) into Overdue, alerts Manager & CEO, and logs AuditLog.
 * Never deletes claims or shifts them to the next month.
 */
export async function markOverdueReimbursements({ employeeId = null, nowDate = new Date() } = {}) {
  const filter = {
    status: 'Approved',
    approvalMonthEndAt: { $lt: new Date(nowDate) },
  };
  if (employeeId) filter.employeeId = String(employeeId).trim();

  const overdueList = await ReimbursementClaim.find(filter).lean();
  if (!overdueList.length) return [];

  const ids = overdueList.map((c) => c._id);
  const res = await ReimbursementClaim.updateMany(
    {
      _id: { $in: ids },
      status: 'Approved',
      approvalMonthEndAt: { $lt: new Date(nowDate) },
    },
    {
      $set: {
        status: 'Overdue',
        overdueAt: new Date(nowDate),
        overdueAlertSent: true,
      },
    }
  );

  if (Number(res.modifiedCount || 0) > 0) {
    await AuditLog.insertMany(
      overdueList.map((c) => ({
        actorId: 'system',
        actorEmail: 'system@klubnikabytes.com',
        actorRole: 'system',
        action: 'REIMBURSEMENT_OVERDUE',
        resourceType: 'ReimbursementClaim',
        resourceId: c.claimCode,
        details: {
          employeeId: c.employeeId,
          approvedAmount: c.approvedAmount,
          approvalMonth: c.approvalMonth,
          approvalYear: c.approvalYear,
          approvalMonthEndDateStr: c.approvalMonthEndDateStr,
          separatePaymentRequired: c.separatePaymentRequired,
        },
      }))
    );

    const totalOverdue = overdueList.reduce((sum, c) => roundMoney(sum + Number(c.approvedAmount || 0)), 0);
    await notifyRoles(['manager', 'ceo'], {
      title: `Overdue Reimbursements Alert (${overdueList.length})`,
      message: `${overdueList.length} approved reimbursement(s) totaling INR ${totalOverdue.toFixed(2)} passed month-end unpaid and are now Overdue.`,
      type: 'REIMBURSEMENT_OVERDUE',
      relatedRecordId: overdueList[0].claimCode,
      relatedRoute: '/reimbursement',
    });
  }

  return overdueList;
}
