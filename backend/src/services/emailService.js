import nodemailer from 'nodemailer';
import env from '../config/env.js';
import EmailLog from '../models/EmailLog.js';
import logger from '../utils/logger.js';

function getChannelConfig(channel) {
  switch (channel) {
    case 'LEAVE_DECISION':
      return {
        host: env.LEAVE_DECISION_SMTP_HOST || env.PIP_SMTP_HOST || env.PAYSLIP_SMTP_HOST,
        port: env.LEAVE_DECISION_SMTP_PORT || env.PIP_SMTP_PORT || env.PAYSLIP_SMTP_PORT,
        secure: env.LEAVE_DECISION_SMTP_HOST
          ? env.LEAVE_DECISION_SMTP_SECURE
          : env.PIP_SMTP_HOST
            ? env.PIP_SMTP_SECURE
            : env.PAYSLIP_SMTP_SECURE,
        user: env.LEAVE_DECISION_EMAIL_USER || env.PIP_EMAIL_USER || env.PAYSLIP_EMAIL_USER,
        pass: env.LEAVE_DECISION_EMAIL_PASS || env.PIP_EMAIL_PASS || env.PAYSLIP_EMAIL_PASS,
        from:
          env.LEAVE_DECISION_EMAIL_FROM ||
          env.LEAVE_DECISION_EMAIL_USER ||
          env.PIP_EMAIL_FROM ||
          env.PAYSLIP_EMAIL_FROM,
      };
    case 'LEAVE':
    case 'COMPOFF':
    case 'REIMBURSEMENT':
      return {
        host: env.LEAVE_SMTP_HOST,
        port: env.LEAVE_SMTP_PORT,
        secure: env.LEAVE_SMTP_SECURE,
        user: env.LEAVE_EMAIL_USER,
        pass: env.LEAVE_EMAIL_PASS,
        from: env.LEAVE_EMAIL_FROM || env.LEAVE_EMAIL_USER,
      };
    case 'ATTENDANCE_ALERT':
      return {
        host: env.ATTENDANCE_ALERT_SMTP_HOST || env.LEAVE_SMTP_HOST,
        port: env.ATTENDANCE_ALERT_SMTP_PORT || env.LEAVE_SMTP_PORT,
        secure: env.ATTENDANCE_ALERT_SMTP_HOST
          ? env.ATTENDANCE_ALERT_SMTP_SECURE
          : env.LEAVE_SMTP_SECURE,
        user: env.ATTENDANCE_ALERT_EMAIL_USER || env.LEAVE_EMAIL_USER,
        pass: env.ATTENDANCE_ALERT_EMAIL_PASS || env.LEAVE_EMAIL_PASS,
        from:
          env.ATTENDANCE_ALERT_EMAIL_FROM ||
          env.ATTENDANCE_ALERT_EMAIL_USER ||
          'klubnika.bytes.email@gmail.com',
      };
    case 'PAYSLIP':
      return {
        host: env.PAYSLIP_SMTP_HOST,
        port: env.PAYSLIP_SMTP_PORT,
        secure: env.PAYSLIP_SMTP_SECURE,
        user: env.PAYSLIP_EMAIL_USER,
        pass: env.PAYSLIP_EMAIL_PASS,
        from: env.PAYSLIP_EMAIL_FROM || env.PAYSLIP_EMAIL_USER,
      };
    case 'IT_TICKET':
      return {
        host: env.IT_SMTP_HOST,
        port: env.IT_SMTP_PORT,
        secure: env.IT_SMTP_SECURE,
        user: env.IT_EMAIL_USER,
        pass: env.IT_EMAIL_PASS,
        from: env.IT_EMAIL_FROM || env.IT_EMAIL_USER,
      };
    case 'PIP':
      return {
        host: env.PIP_SMTP_HOST || env.PAYSLIP_SMTP_HOST,
        port: env.PIP_SMTP_PORT || env.PAYSLIP_SMTP_PORT,
        secure: env.PIP_SMTP_HOST ? env.PIP_SMTP_SECURE : env.PAYSLIP_SMTP_SECURE,
        user: env.PIP_EMAIL_USER || env.PAYSLIP_EMAIL_USER,
        pass: env.PIP_EMAIL_PASS || env.PAYSLIP_EMAIL_PASS,
        from: env.PIP_EMAIL_FROM || env.PIP_EMAIL_USER || env.PAYSLIP_EMAIL_FROM || env.PAYSLIP_EMAIL_USER,
      };
    case 'APP_AUTH':
    case 'NOTIFICATION':
    default:
      return {
        host: env.APP_SMTP_HOST || env.LEAVE_SMTP_HOST,
        port: env.APP_SMTP_PORT || env.LEAVE_SMTP_PORT,
        secure: env.APP_SMTP_HOST ? env.APP_SMTP_SECURE : env.LEAVE_SMTP_SECURE,
        user: env.APP_EMAIL_USER || env.LEAVE_EMAIL_USER,
        pass: env.APP_EMAIL_PASS || env.LEAVE_EMAIL_PASS,
        from: env.APP_EMAIL_FROM || env.APP_EMAIL_USER || env.LEAVE_EMAIL_FROM,
      };
  }
}

export async function sendMail({
  channel = 'NOTIFICATION',
  to,
  cc = '',
  subject,
  text,
  html,
  attachments = [],
  relatedRecordId = null,
}) {
  const cfg = getChannelConfig(channel);
  const fromAddr = cfg.from || 'noreply@klubnikabytes.com';
  const toAddr = Array.isArray(to) ? to.filter(Boolean).join(', ') : String(to || '').trim();
  const ccAddr = Array.isArray(cc) ? cc.filter(Boolean).join(', ') : String(cc || '').trim();

  if (!toAddr) {
    return {
      sent: false,
      status: 'FAILED',
      error: 'No recipient email address specified',
    };
  }

  if (!cfg.host || !cfg.user || !cfg.pass) {
    const reason = `SMTP not configured for channel ${channel} (missing host, user, or password in backend .env)`;
    await EmailLog.create({
      channel,
      from: fromAddr,
      to: toAddr,
      cc: ccAddr,
      subject,
      status: 'SKIPPED_UNCONFIGURED',
      errorMessage: reason,
      relatedRecordId,
    });
    logger.warn('Email skipped: SMTP credentials missing', { channel, to: toAddr, subject });
    return { sent: false, status: 'SKIPPED_UNCONFIGURED', error: reason };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: Number(cfg.port) || 465,
    secure: Boolean(cfg.secure),
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  let lastError = null;
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const info = await transporter.sendMail({
        from: fromAddr,
        to: toAddr,
        ...(ccAddr ? { cc: ccAddr } : {}),
        subject,
        text,
        html,
        attachments,
      });

      await EmailLog.create({
        channel,
        from: fromAddr,
        to: toAddr,
        cc: ccAddr,
        subject,
        status: 'SENT',
        messageId: info.messageId || null,
        relatedRecordId,
        attemptCount: attempt,
      });

      logger.info('Email sent successfully', {
        channel,
        to: toAddr,
        subject,
        messageId: info.messageId,
      });

      return { sent: true, status: 'SENT', messageId: info.messageId };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  const errMsg = lastError?.message || 'SMTP send failed';
  await EmailLog.create({
    channel,
    from: fromAddr,
    to: toAddr,
    cc: ccAddr,
    subject,
    status: 'FAILED',
    errorMessage: errMsg,
    relatedRecordId,
    attemptCount: maxAttempts,
  });

  logger.error('Email delivery failed', { channel, to: toAddr, subject, error: errMsg });
  return { sent: false, status: 'FAILED', error: errMsg };
}

export function buildLeaveApplicationEmail(leaveApp) {
  const link = `${env.APP_PUBLIC_URL}/leave`;
  const subject = `Leave Application – ${leaveApp.employeeName} – ${leaveApp.employeeId}`;
  const text = [
    `New Leave Application Submitted`,
    ``,
    `Application ID: ${leaveApp.applicationId}`,
    `Employee Name: ${leaveApp.employeeName}`,
    `Employee ID: ${leaveApp.employeeId}`,
    `Designation: ${leaveApp.designation || '-'}`,
    `Department: ${leaveApp.department || '-'}`,
    `Leave Type: ${leaveApp.leaveTypeName} (${leaveApp.leaveTypeCode})`,
    `Start Date: ${leaveApp.startDate}`,
    `End Date: ${leaveApp.endDate}`,
    `Total Leave Days: ${leaveApp.totalDays} (${leaveApp.dayMode})`,
    `Reason: ${leaveApp.reason}`,
    ``,
    `Review in KlubHRMS — a Klubnika Bytes (KB) product: ${link}`,
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;color:#3D2B24;">
      <h2 style="color:#E23A48;margin-bottom:8px;">Leave Application – ${leaveApp.employeeName}</h2>
      <p style="color:#6B5750;">A new leave request has been submitted in KlubHRMS — a Klubnika Bytes (KB) product.</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Application ID</td><td><strong>${leaveApp.applicationId}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Employee</td><td>${leaveApp.employeeName} (${leaveApp.employeeId})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Designation / Dept</td><td>${leaveApp.designation || '-'} / ${leaveApp.department || '-'}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Leave Type</td><td>${leaveApp.leaveTypeName}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Dates</td><td>${leaveApp.startDate} to ${leaveApp.endDate} (${leaveApp.totalDays} days)</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Reason</td><td>${leaveApp.reason}</td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open Leave Management</a></p>
    </div>
  `;

  return {
    channel: 'LEAVE',
    to: env.LEAVE_EMAIL_TO,
    cc: env.LEAVE_EMAIL_CC,
    subject,
    text,
    html,
    relatedRecordId: leaveApp.applicationId,
  };
}

export function buildTicketNotificationEmail(ticket) {
  const link = `${env.APP_PUBLIC_URL}/it-helpdesk`;
  const subject = `[${ticket.ticketNumber}] [${ticket.priority}] – ${ticket.title}`;
  const text = [
    `New IT Support Ticket Raised`,
    ``,
    `Ticket ID: ${ticket.ticketNumber}`,
    `Employee: ${ticket.employeeName} (${ticket.employeeId})`,
    `Department / Designation: ${ticket.department || '-'} / ${ticket.designation || '-'}`,
    `Title: ${ticket.title}`,
    `Category: ${ticket.category}${ticket.subcategory ? ` / ${ticket.subcategory}` : ''}`,
    `Priority: ${ticket.priority}`,
    `Work Blocked: ${ticket.workBlocked ? 'Yes' : 'No'}`,
    `Device: ${ticket.affectedDevice || '-'} / ${ticket.deviceName || '-'} (${ticket.operatingSystem || '-'})`,
    `Description: ${ticket.description}`,
    ``,
    `View in KlubHRMS — a Klubnika Bytes (KB) product: ${link}`,
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;color:#3D2B24;">
      <h2 style="color:#E23A48;margin-bottom:8px;">[${ticket.ticketNumber}] ${ticket.title}</h2>
      <p style="color:#6B5750;">Priority: <strong>${ticket.priority}</strong> | Work Blocked: <strong>${ticket.workBlocked ? 'Yes' : 'No'}</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Employee</td><td>${ticket.employeeName} (${ticket.employeeId})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Dept / Role</td><td>${ticket.department || '-'} / ${ticket.designation || '-'}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Category</td><td>${ticket.category}${ticket.subcategory ? ` / ${ticket.subcategory}` : ''}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Device / OS</td><td>${ticket.affectedDevice || '-'} / ${ticket.deviceName || '-'} (${ticket.operatingSystem || '-'})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Description</td><td>${ticket.description}</td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open IT Helpdesk</a></p>
    </div>
  `;

  return {
    channel: 'IT_TICKET',
    to: env.IT_EMAIL_TO,
    subject,
    text,
    html,
    relatedRecordId: ticket.ticketNumber,
  };
}

export function buildHrTicketNotificationEmail(ticket) {
  const link = `${env.APP_PUBLIC_URL}/hr-helpdesk`;
  const subject = `[${ticket.ticketNumber}] [${ticket.priority}] – ${ticket.title}`;
  const text = [
    `New HR Support Ticket Raised`,
    ``,
    `Ticket ID: ${ticket.ticketNumber}`,
    `Employee: ${ticket.employeeName} (${ticket.employeeId})`,
    `Department / Designation: ${ticket.department || '-'} / ${ticket.designation || '-'}`,
    `Title: ${ticket.title}`,
    `Category: ${ticket.category}${ticket.subcategory ? ` / ${ticket.subcategory}` : ''}`,
    `Priority: ${ticket.priority}`,
    `Confidential: ${ticket.isConfidential ? 'Yes' : 'No'}`,
    `Description: ${ticket.description}`,
    ``,
    `View in KlubHRMS — a Klubnika Bytes (KB) product: ${link}`,
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;color:#3D2B24;">
      <h2 style="color:#3D2B24;border-bottom:2px solid #E23A48;padding-bottom:6px;margin-bottom:8px;">[${ticket.ticketNumber}] ${ticket.title}</h2>
      <p style="color:#6B5750;">Priority: <strong>${ticket.priority}</strong> | Confidential: <strong>${ticket.isConfidential ? 'Yes' : 'No'}</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Employee</td><td>${ticket.employeeName} (${ticket.employeeId})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Dept / Role</td><td>${ticket.department || '-'} / ${ticket.designation || '-'}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Category</td><td>${ticket.category}${ticket.subcategory ? ` / ${ticket.subcategory}` : ''}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Related Month / Period</td><td>${ticket.relatedPeriod || '-'}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Description</td><td>${ticket.description}</td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open HR Helpdesk</a></p>
    </div>
  `;

  return {
    channel: 'NOTIFICATION',
    to: env.LEAVE_EMAIL_CC || 'hr@klubnikabytes.com',
    subject,
    text,
    html,
    relatedRecordId: ticket.ticketNumber,
  };
}

export function buildPipNotificationEmail(pip, recipientEmail, eventType = 'ISSUED') {
  const link = `${env.APP_PUBLIC_URL}/pip?pip=${encodeURIComponent(pip.pipCode)}`;
  const durationLabel = `${pip.workingDaysDuration || 5} Working Days`;
  const headingMap = {
    ISSUED: 'Performance Improvement Plan (PIP) Notice',
    EXTENDED: 'Performance Improvement Plan (PIP) Extended',
    REDUCED: 'Performance Improvement Plan (PIP) Duration Reduced',
    WEEKLY_REMINDER: 'PIP Weekly Progress Update Required',
    CONCLUDED: `Performance Improvement Plan (PIP) Update: ${pip.status.replace(/_/g, ' ')}`,
  };
  const heading = headingMap[eventType] || headingMap.ISSUED;
  const subject = `[${pip.pipCode}] ${heading} – ${pip.employeeName}`;

  const gapsList = (pip.detailedGaps || []).map((g) => `- ${g}`).join('\n');
  const goalsList = (pip.actionItems || [])
    .map((item, idx) => `${idx + 1}. ${item.title}${item.targetMetric ? ` (Target: ${item.targetMetric})` : ''}`)
    .join('\n');

  const introLine =
    eventType === 'CONCLUDED'
      ? `Your Performance Improvement Plan (${pip.pipCode}) status has been updated to: ${pip.status.replace(/_/g, ' ')}.`
      : eventType === 'REDUCED'
        ? `Your Performance Improvement Plan (${pip.pipCode}) duration has been reduced by Management to ${durationLabel} (${pip.startDate} to ${pip.endDate}).`
        : eventType === 'WEEKLY_REMINDER'
          ? `This is your scheduled PIP progress update reminder (Monday / 5-working-day milestone) for ${pip.pipCode} (${pip.startDate} to ${pip.endDate}, ${durationLabel}). Please submit your progress update using the direct link below.`
          : `You have been placed on a ${durationLabel} Performance Improvement Plan (${pip.pipCode}) from ${pip.startDate} to ${pip.endDate}.`;

  const text = [
    `${heading}`,
    ``,
    `Dear ${pip.employeeName} (${pip.employeeId}),`,
    ``,
    introLine,
    ``,
    `1. Why You Were Placed on PIP (${pip.reasonCategory}):`,
    `${pip.reasonSummary}`,
    gapsList ? `Observed Gaps:\n${gapsList}` : '',
    ``,
    `2. How to Recover & Expectations:`,
    `${pip.recoveryPlan}`,
    goalsList ? `Action Plan Milestones:\n${goalsList}` : '',
    pip.outcomeRemarks ? `\nFinal Review / Outcome Remarks:\n${pip.outcomeRemarks}` : '',
    ``,
    `Open your PIP directly and submit your progress update here: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');

  const htmlGaps = (pip.detailedGaps || []).length
    ? `<ul style="margin:6px 0 12px;padding-left:20px;color:#3D2B24;">${pip.detailedGaps.map((g) => `<li>${g}</li>`).join('')}</ul>`
    : '';
  const htmlGoals = (pip.actionItems || []).length
    ? `<ol style="margin:6px 0 12px;padding-left:20px;color:#3D2B24;">${pip.actionItems
        .map((item) => `<li><strong>${item.title}</strong>${item.targetMetric ? ` — <em>${item.targetMetric}</em>` : ''}</li>`)
        .join('')}</ol>`
    : '';

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#9B1F2E;margin-bottom:6px;">${heading}</h2>
      <p style="color:#6B5750;margin-top:0;">PIP ID: <strong>${pip.pipCode}</strong> • Window: <strong>${pip.startDate} to ${pip.endDate}</strong> (${durationLabel})</p>
      <p>Dear <strong>${pip.employeeName}</strong>,</p>
      <p style="color:#3D2B24;">${introLine}</p>
      <div style="background:#FBE4E6;border:1px solid #F2B5BC;border-radius:8px;padding:12px;margin:12px 0;">
        <div style="font-weight:700;color:#9B1F2E;margin-bottom:4px;">Why You Were Placed on PIP (${pip.reasonCategory})</div>
        <div style="color:#3D2B24;">${pip.reasonSummary}</div>
        ${htmlGaps}
      </div>
      <div style="background:#D9F0E0;border:1px solid #A8DFB8;border-radius:8px;padding:12px;margin:12px 0;">
        <div style="font-weight:700;color:#1B6B3A;margin-bottom:4px;">How to Recover &amp; Success Criteria</div>
        <div style="color:#3D2B24;">${pip.recoveryPlan}</div>
        ${htmlGoals}
      </div>
      ${
        pip.outcomeRemarks
          ? `<div style="background:#F3E9DF;border:1px solid #D9C9BC;border-radius:8px;padding:12px;margin:12px 0;"><strong>Review Remarks:</strong> ${pip.outcomeRemarks}</div>`
          : ''
      }
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Submit Update / Open PIP (${pip.pipCode})</a></p>
    </div>
  `;

  const managerCc = String(env.PIP_EMAIL_CC || env.LEAVE_EMAIL_TO || 'asifshaikh@klubnikabytes.com').trim();
  const normalizedRecipient = String(recipientEmail || '').trim().toLowerCase();
  const ccAddr =
    managerCc && managerCc.toLowerCase() !== normalizedRecipient ? managerCc : '';

  return {
    channel: 'PIP',
    to: recipientEmail,
    cc: ccAddr,
    subject,
    text,
    html,
    relatedRecordId: pip.pipCode,
  };
}

export function buildCompOffClaimEmail({ claim, managerEmails = [], ceoEmails = [], hrEmails = [] }) {
  const link = `${env.APP_PUBLIC_URL}/comp-off`;
  const toSet = Array.from(new Set([...managerEmails, ...ceoEmails].filter(Boolean)));
  const ccSet = Array.from(
    new Set(hrEmails.filter((e) => e && !toSet.includes(e)))
  );
  const punchSummary = claim.attendanceSnapshot?.punchMissing
    ? `Missing or incomplete biometric punch (${claim.attendanceSnapshot?.totalPunches || 0} punches logged — Flagged for Review)`
    : `First IN: ${claim.attendanceSnapshot?.firstInDisplay || '--'} | Last OUT: ${claim.attendanceSnapshot?.lastOutDisplay || '--'} | Time on Floor: ${claim.attendanceSnapshot?.floorHoursFormatted || '0h 0m'}`;

  const subject = `Comp-Off Claim [${claim.claimCode}] – ${claim.employeeName} (${claim.workedDate})`;
  const text = [
    `New Comp-Off Claim Submitted`,
    ``,
    `Claim ID: ${claim.claimCode}`,
    `Employee: ${claim.employeeName} (${claim.employeeId})`,
    `Department / Designation: ${claim.department || '-'} / ${claim.designation || '-'}`,
    `Worked Date: ${claim.workedDate} (${claim.workedDayLabel || claim.workedDayKind})`,
    `Claimed Credit: ${claim.claimedDays} Day (${claim.dayType}) • Hours Worked: ${claim.hoursWorked} hrs`,
    `Biometric Attendance: ${punchSummary}`,
    `Reason / Work Done: ${claim.reason}`,
    ``,
    `Note: Comp-off is applicable only in the month it is approved. It will not carry forward.`,
    ``,
    `Review in KlubHRMS — a Klubnika Bytes (KB) product: ${link}`,
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#E23A48;margin-bottom:6px;">Comp-Off Claim – ${claim.employeeName}</h2>
      <p style="color:#6B5750;margin-top:0;">Claim ID: <strong>${claim.claimCode}</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Employee</td><td>${claim.employeeName} (${claim.employeeId})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Worked Date</td><td><strong>${claim.workedDate}</strong> (${claim.workedDayLabel || claim.workedDayKind})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Claimed / Hours</td><td><strong>${claim.claimedDays} Day</strong> (${claim.dayType}) • ${claim.hoursWorked} hrs</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Biometric Punches</td><td>${punchSummary}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Work Done</td><td>${claim.reason}</td></tr>
      </table>
      <div style="background:#FBEFD5;border:1px solid #E5C88B;border-radius:6px;padding:10px;font-size:12.5px;color:#8A5A00;margin-bottom:14px;">
        Comp-off is applicable only in the month it is approved. It will not carry forward.
      </div>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Review Comp-Off Claim</a></p>
    </div>
  `;

  return {
    channel: 'COMPOFF',
    to: toSet.length ? toSet : [env.LEAVE_EMAIL_TO].filter(Boolean),
    cc: ccSet.length ? ccSet : env.LEAVE_EMAIL_CC || '',
    subject,
    text,
    html,
    relatedRecordId: claim.claimCode,
  };
}

export function buildCompOffDecisionEmail({ claim, employeeEmail, actionType = 'Approved' }) {
  const link = `${env.APP_PUBLIC_URL}/comp-off`;
  const subject = `Comp-Off ${actionType} [${claim.claimCode}] – Worked Date ${claim.workedDate}`;

  const adjLines = (claim.adjustments || [])
    .map((a) => `- ${a.adjustmentDate} (${a.targetType}): ${a.daysUsed} day(s)`)
    .join('\n');

  const text = [
    `Dear ${claim.employeeName},`,
    ``,
    `Your Comp-Off claim (${claim.claimCode}) for ${claim.workedDate} has been ${actionType} by ${claim.reviewedByName || 'Management'}.`,
    `Status: ${claim.status}`,
    `Claimed Days: ${claim.claimedDays} | Approved Days: ${claim.approvedDays} | Used Days: ${claim.usedDays} | Remaining Days: ${claim.remainingDays}`,
    claim.expiryDateStr ? `Valid Until: ${claim.expiryDateStr} 23:59:59 IST` : '',
    adjLines ? `Applied Adjustments:\n${adjLines}` : '',
    claim.reviewRemarks ? `Remarks: ${claim.reviewRemarks}` : '',
    ``,
    `Comp-off is applicable only in the month it is approved. It will not carry forward.`,
    ``,
    `Open Comp-Off Dashboard: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#E23A48;margin-bottom:6px;">Comp-Off ${actionType} – ${claim.claimCode}</h2>
      <p>Dear <strong>${claim.employeeName}</strong>,</p>
      <p>Your Comp-Off claim for <strong>${claim.workedDate}</strong> has status <strong>${claim.status}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Claimed / Approved</td><td>${claim.claimedDays} / <strong>${claim.approvedDays}</strong> day(s)</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Used / Remaining</td><td>${claim.usedDays} / <strong>${claim.remainingDays}</strong> day(s)</td></tr>
        ${claim.expiryDateStr ? `<tr><td style="padding:6px 0;color:#8C6F63;">Expiry (IST)</td><td><strong>${claim.expiryDateStr} 23:59:59 IST</strong></td></tr>` : ''}
        ${claim.reviewRemarks ? `<tr><td style="padding:6px 0;color:#8C6F63;">Remarks</td><td>${claim.reviewRemarks}</td></tr>` : ''}
      </table>
      <div style="background:#FBEFD5;border:1px solid #E5C88B;border-radius:6px;padding:10px;font-size:12.5px;color:#8A5A00;margin-bottom:14px;">
        Comp-off is applicable only in the month it is approved. It will not carry forward.
      </div>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open Comp-Off Dashboard</a></p>
    </div>
  `;

  return {
    channel: 'COMPOFF',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: claim.claimCode,
  };
}

export function buildCompOffExpiryReminderEmail({ employeeName, employeeEmail, remainingDays, expiryDateStr, claims = [] }) {
  const link = `${env.APP_PUBLIC_URL}/comp-off`;
  const subject = `Reminder: ${remainingDays} Comp-Off day(s) expiring on ${expiryDateStr} (23:59:59 IST)`;
  const claimList = claims.map((c) => `- ${c.claimCode} (Worked ${c.workedDate}): ${c.remainingDays} day(s) remaining`).join('\n');

  const text = [
    `Dear ${employeeName},`,
    ``,
    `You have ${remainingDays} unused Comp-Off day(s) expiring on ${expiryDateStr} at 23:59:59 IST.`,
    ``,
    claimList,
    ``,
    `Comp-off is applicable only in the month it is approved. It will not carry forward.`,
    `Please contact your Manager/CEO if you wish to adjust it against a leave/absent/LWP date in this month.`,
    ``,
    `Open Comp-Off Dashboard: ${link}`,
  ].join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#E23A48;margin-bottom:6px;">Comp-Off Month-End Expiry Reminder</h2>
      <p>Dear <strong>${employeeName}</strong>,</p>
      <p>You have <strong>${remainingDays} unused Comp-Off day(s)</strong> expiring on <strong>${expiryDateStr} at 23:59:59 IST</strong>.</p>
      <div style="background:#FBEFD5;border:1px solid #E5C88B;border-radius:6px;padding:10px;font-size:12.5px;color:#8A5A00;margin:12px 0;">
        Comp-off is applicable only in the month it is approved. It will not carry forward.
      </div>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">View Comp-Off Balance</a></p>
    </div>
  `;

  return {
    channel: 'COMPOFF',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: claims[0]?.claimCode || 'COMPOFF-EXPIRY-REMINDER',
  };
}

export function buildReimbursementClaimEmail({ claim, recipientEmails = [], ccEmails = [] }) {
  const link = `${env.APP_PUBLIC_URL}/reimbursement`;
  const subject = `Reimbursement Claim [${claim.claimCode}] – ${claim.employeeName} (INR ${Number(claim.claimedAmount).toFixed(2)})`;
  const dupNotice = (claim.duplicateWarnings || []).length
    ? `\nDuplicate Warning: ${claim.duplicateWarnings.map((w) => `${w.matchedClaimCode}: ${w.reason}`).join('; ')}`
    : '';

  const text = [
    `New Reimbursement Claim Submitted`,
    ``,
    `Claim ID: ${claim.claimCode}`,
    `Employee: ${claim.employeeName} (${claim.employeeId})`,
    `Category: ${claim.category}`,
    `Expense Date: ${claim.expenseDate}`,
    `Claimed Amount: INR ${Number(claim.claimedAmount).toFixed(2)}`,
    `Vendor: ${claim.vendor}`,
    `Description: ${claim.description}`,
    dupNotice,
    ``,
    `Month Rule: Approved reimbursements apply ONLY to the calendar month in which they are approved (IST).`,
    `Review in KlubHRMS — a Klubnika Bytes (KB) product: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#E23A48;margin-bottom:6px;">Reimbursement Claim – ${claim.employeeName}</h2>
      <p style="color:#6B5750;margin-top:0;">Claim ID: <strong>${claim.claimCode}</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Employee</td><td>${claim.employeeName} (${claim.employeeId})</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Category / Expense Date</td><td>${claim.category} • <strong>${claim.expenseDate}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Amount (INR)</td><td><strong>INR ${Number(claim.claimedAmount).toFixed(2)}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Vendor</td><td>${claim.vendor}</td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Description</td><td>${claim.description}</td></tr>
      </table>
      ${
        dupNotice
          ? `<div style="background:#FBE4E6;border:1px solid #F2B5BC;border-radius:6px;padding:10px;font-size:12.5px;color:#9B1F2E;margin-bottom:10px;">${dupNotice}</div>`
          : ''
      }
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Review Reimbursement Claim</a></p>
    </div>
  `;

  return {
    channel: 'REIMBURSEMENT',
    to: recipientEmails.length ? recipientEmails : [env.LEAVE_EMAIL_TO].filter(Boolean),
    cc: ccEmails.length ? ccEmails : env.LEAVE_EMAIL_CC || '',
    subject,
    text,
    html,
    relatedRecordId: claim.claimCode,
  };
}

export function buildReimbursementStatusEmail({ claim, employeeEmail, eventType = 'Approved' }) {
  const link = `${env.APP_PUBLIC_URL}/reimbursement`;
  const subject = `Reimbursement ${eventType} [${claim.claimCode}] – INR ${Number(claim.approvedAmount || claim.claimedAmount).toFixed(2)}`;

  const text = [
    `Dear ${claim.employeeName},`,
    ``,
    `Your reimbursement claim (${claim.claimCode}) for ${claim.category} (${claim.expenseDate}, Vendor: ${claim.vendor}) is now ${claim.status}.`,
    `Claimed Amount: INR ${Number(claim.claimedAmount).toFixed(2)}`,
    `Approved Amount: INR ${Number(claim.approvedAmount || 0).toFixed(2)}`,
    claim.approvalYear && claim.approvalMonth
      ? `Applicable Payroll Month: ${claim.approvalYear}-${String(claim.approvalMonth).padStart(2, '0')} (IST)`
      : '',
    claim.separatePaymentRequired
      ? `Note: Payroll for this month is already finalized. Marked as Separate Payment Required within the same month.`
      : '',
    claim.paymentDetails?.referenceNumber
      ? `Payment: ${claim.paymentDetails.paymentDate} via ${claim.paymentDetails.paymentMode} (Ref: ${claim.paymentDetails.referenceNumber})`
      : '',
    claim.reviewRemarks ? `Remarks: ${claim.reviewRemarks}` : '',
    ``,
    `Open Reimbursements: ${link}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:620px;color:#3D2B24;line-height:1.5;">
      <h2 style="color:#E23A48;margin-bottom:6px;">Reimbursement ${eventType} – ${claim.claimCode}</h2>
      <p>Dear <strong>${claim.employeeName}</strong>,</p>
      <p>Status: <strong>${claim.status}</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;">Claimed / Approved</td><td>INR ${Number(claim.claimedAmount).toFixed(2)} / <strong>INR ${Number(claim.approvedAmount || 0).toFixed(2)}</strong></td></tr>
        ${
          claim.approvalYear && claim.approvalMonth
            ? `<tr><td style="padding:6px 0;color:#8C6F63;">Applicable Month</td><td><strong>${claim.approvalYear}-${String(claim.approvalMonth).padStart(2, '0')}</strong> (IST)</td></tr>`
            : ''
        }
        ${
          claim.separatePaymentRequired
            ? `<tr><td style="padding:6px 0;color:#8C6F63;">Payout Mode</td><td><strong style="color:#8A5A00;">Separate Payment Required (Payroll already finalized)</strong></td></tr>`
            : ''
        }
        ${
          claim.paymentDetails?.referenceNumber
            ? `<tr><td style="padding:6px 0;color:#8C6F63;">Payment Reference</td><td>${claim.paymentDetails.paymentDate} • ${claim.paymentDetails.paymentMode} • <strong>${claim.paymentDetails.referenceNumber}</strong></td></tr>`
            : ''
        }
        ${claim.reviewRemarks ? `<tr><td style="padding:6px 0;color:#8C6F63;">Remarks</td><td>${claim.reviewRemarks}</td></tr>` : ''}
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">View Reimbursement</a></p>
    </div>
  `;

  return {
    channel: 'REIMBURSEMENT',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: claim.claimCode,
  };
}

export function buildMorningPunchReminderEmail({
  employeeEmail,
  employeeName,
  employeeId,
  dateStr,
  stage,
  dedupKey,
}) {
  const link = `${env.APP_PUBLIC_URL}/`;
  const isFinal = stage === 'MORNING_1001';
  const subject = isFinal
    ? `Urgent Morning Punch Reminder (10:01 AM IST) – ${employeeName}`
    : `Morning Punch-In Reminder (9:55 AM IST) – ${employeeName}`;

  const headline = isFinal
    ? 'Second Morning Punch Reminder – Still No Punch Recorded'
    : 'Friendly Morning Punch-In Reminder';
  const msg = isFinal
    ? `We have not received any biometric punch-in for you yet today (${dateStr}, 10:01 AM IST). Please punch in immediately at the Z900 biometric device to avoid a late mark or missing attendance.`
    : `Good morning! It is 9:55 AM IST on ${dateStr} and your morning biometric punch-in has not been recorded yet. Please remember to punch in at the Z900 biometric device before 10:00 AM.`;

  const text = `Dear ${employeeName},\n\n${msg}\n\nView your Personal Attendance Dashboard: ${link}\n\nRegards,\nKlubnika Bytes HRMS`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#3D2B24;border:1px solid #D9C9BC;border-radius:10px;padding:24px;background:#FFFFFF;">
      <h2 style="color:#E23A48;margin-top:0;">${headline}</h2>
      <p>Dear <strong>${employeeName}</strong> (${employeeId}),</p>
      <p>${msg}</p>
      <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;width:150px;">Date</td><td><strong>${dateStr}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Alert Stage</td><td><strong>${isFinal ? '10:01 AM Follow-Up' : '9:55 AM Reminder'}</strong></td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open My Attendance Dashboard</a></p>
    </div>
  `;

  return {
    channel: 'ATTENDANCE_ALERT',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: dedupKey,
  };
}

export function buildOutsideOfficeAlertEmail({
  employeeEmail,
  employeeName,
  employeeId,
  dateStr,
  outTimeStr,
  outsideMinutesExclLunch,
  stage,
  dedupKey,
}) {
  const link = `${env.APP_PUBLIC_URL}/`;
  const isTwenty = stage === 'OUTSIDE_20M';
  const subject = isTwenty
    ? `Outside Office Alert (20+ mins) – Please Punch Back In (${employeeName})`
    : `Outside Office Reminder (15+ mins) – ${employeeName}`;

  const msg = isTwenty
    ? `You have been outside the office premises since ${outTimeStr} IST (${outsideMinutesExclLunch} minutes outside, excluding the 1:00 PM–1:30 PM lunch break). Please return to the office and punch IN on the Z900 biometric device immediately.`
    : `You punched OUT at ${outTimeStr} IST and have been outside the office for ${outsideMinutesExclLunch} minutes (excluding the 1:00 PM–1:30 PM lunch break). Kindly return and punch IN at the biometric device when back.`;

  const text = `Dear ${employeeName},\n\n${msg}\n\nView your Personal Attendance Dashboard: ${link}\n\nRegards,\nKlubnika Bytes HRMS`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#3D2B24;border:1px solid #D9C9BC;border-radius:10px;padding:24px;background:#FFFFFF;">
      <h2 style="color:#E23A48;margin-top:0;">${isTwenty ? 'Outside Office Alert (20 Minutes Exceeded)' : 'Outside Office Reminder (15 Minutes)'}</h2>
      <p>Dear <strong>${employeeName}</strong> (${employeeId}),</p>
      <p>${msg}</p>
      <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;width:180px;">Date</td><td><strong>${dateStr}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Last OUT Punch</td><td><strong>${outTimeStr} IST</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Outside Duration (Excl. Lunch)</td><td><strong>${outsideMinutesExclLunch} minutes</strong></td></tr>
      </table>
      <p style="font-size:12px;color:#6B5750;">Note: Official lunch hours (1:00 PM – 1:30 PM IST) are automatically excluded from outside duration alerts.</p>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open My Attendance Dashboard</a></p>
    </div>
  `;

  return {
    channel: 'ATTENDANCE_ALERT',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: dedupKey,
  };
}

export function buildEveningPunchReminderEmail({
  employeeEmail,
  employeeName,
  employeeId,
  dateStr,
  stage,
  hasAnyPunch,
  firstInFormatted,
  dedupKey,
}) {
  const link = `${env.APP_PUBLIC_URL}/`;
  const isFinal = stage === 'EVENING_MISSED_1805';
  const subject = isFinal
    ? `Please Do Not Miss Punching (6:05 PM IST) – ${employeeName}`
    : `Evening Punch-Out Reminder (5:55 PM IST) – ${employeeName}`;

  const msg = isFinal
    ? !hasAnyPunch
      ? `Please do not miss punching! No biometric punches were recorded for you today (${dateStr}) as of 6:05 PM IST. If you were in the office, please punch immediately or raise an attendance regularization check.`
      : `Please do not miss punching out! You punched IN at ${firstInFormatted || 'earlier today'} on ${dateStr}, and your final evening punch-out is still missing as of 6:05 PM IST. Please punch OUT before leaving so your working hours are recorded accurately.`
    : `It is 5:55 PM IST on ${dateStr}. Your biometric attendance currently shows an active IN punch (${firstInFormatted || 'recorded earlier'}). Please remember to punch OUT on the Z900 biometric device before leaving the office.`;

  const text = `Dear ${employeeName},\n\n${msg}\n\nView your Personal Attendance Dashboard: ${link}\n\nRegards,\nKlubnika Bytes HRMS`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#3D2B24;border:1px solid #D9C9BC;border-radius:10px;padding:24px;background:#FFFFFF;">
      <h2 style="color:#E23A48;margin-top:0;">${isFinal ? 'Please Do Not Miss Punching' : 'Evening Punch-Out Reminder'}</h2>
      <p>Dear <strong>${employeeName}</strong> (${employeeId}),</p>
      <p>${msg}</p>
      <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;width:150px;">Date</td><td><strong>${dateStr}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Punch Status</td><td><strong>${!hasAnyPunch ? 'No Punches Recorded Today' : `Active IN since ${firstInFormatted || 'today'} (Missing OUT)`}</strong></td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open My Attendance Dashboard</a></p>
    </div>
  `;

  return {
    channel: 'ATTENDANCE_ALERT',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: dedupKey,
  };
}

export function buildLunchEndPunchReminderEmail({
  employeeEmail,
  employeeName,
  employeeId,
  dateStr,
  outTimeStr,
  dedupKey,
}) {
  const link = `${env.APP_PUBLIC_URL}/`;
  const subject = `Lunch Time Over – Post-Lunch Punch Not Given (1:35 PM IST) – ${employeeName}`;
  const msg = `Lunch break (1:00 PM – 1:30 PM IST) is over, and your post-lunch biometric punch-in has not been recorded as of 1:35 PM IST on ${dateStr} (last OUT punch: ${outTimeStr || 'earlier'} IST). Please punch IN at the Z900 biometric device immediately.`;

  const text = `Dear ${employeeName},\n\n${msg}\n\nView your Personal Attendance Dashboard: ${link}\n\nRegards,\nKlubnika Bytes HRMS`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#3D2B24;border:1px solid #D9C9BC;border-radius:10px;padding:24px;background:#FFFFFF;">
      <h2 style="color:#E23A48;margin-top:0;">Lunch Time Over – Punching Not Given</h2>
      <p>Dear <strong>${employeeName}</strong> (${employeeId}),</p>
      <p>${msg}</p>
      <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">
        <tr><td style="padding:6px 0;color:#8C6F63;width:160px;">Date</td><td><strong>${dateStr}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Last OUT Punch</td><td><strong>${outTimeStr || '--'} IST</strong></td></tr>
        <tr><td style="padding:6px 0;color:#8C6F63;">Lunch Window Ended</td><td><strong>1:30 PM IST (Alert at 1:35 PM IST)</strong></td></tr>
      </table>
      <p><a href="${link}" style="display:inline-block;background:#E23A48;color:#FFFFFF;padding:10px 18px;border-radius:6px;text-decoration:none;">Open My Attendance Dashboard</a></p>
    </div>
  `;

  return {
    channel: 'ATTENDANCE_ALERT',
    to: employeeEmail,
    subject,
    text,
    html,
    relatedRecordId: dedupKey,
  };
}
