import User from '../models/User.js';
import Employee from '../models/Employee.js';
import AttendanceTransaction from '../models/AttendanceTransaction.js';
import LeaveApplication from '../models/LeaveApplication.js';
import LeaveBalance from '../models/LeaveBalance.js';
import Payroll from '../models/Payroll.js';
import Payslip from '../models/Payslip.js';
import ITTicket from '../models/ITTicket.js';
import PerformanceImprovementPlan from '../models/PerformanceImprovementPlan.js';
import Resignation from '../models/Resignation.js';
import EmployeeDocument from '../models/EmployeeDocument.js';
import CalendarEvent from '../models/CalendarEvent.js';
import AuditLog from '../models/AuditLog.js';
import Notification from '../models/Notification.js';
import AttendanceAlertLog from '../models/AttendanceAlertLog.js';
import { computeOutsideDurationExcludingLunchMinutes } from '../services/attendanceAlertService.js';
import { ROLES, isHrOrManagement, normalizeRole } from '../config/permissions.js';
import { ValidationError } from '../utils/errors.js';
import { escapeCsvCell } from '../utils/sanitize.js';
import { dayjs, getTodayDateString } from '../utils/timezone.js';
import { getDashboardStats } from '../services/dashboardService.js';
import {
  getCompanyDailyAttendanceSummary,
  getEmployeeAttendanceSummary,
  getWorkforceHoursAnalytics,
} from '../services/attendanceAnalyticsService.js';
import { syncAndListLeaveBalances } from '../services/leaveAccrualService.js';
import { canHrViewerSeePipInManagementQueue, computeWorkingDayProgress } from '../utils/pipHelper.js';

function buildBirthdayHighlights(employees = [], actorEmployeeId = null, todayStr = getTodayDateString(), windowDays = 15) {
  const todayObj = dayjs(todayStr);
  const currentYear = todayObj.year();
  const upcomingBirthdays = [];
  let myBirthdayToday = false;

  for (const emp of employees) {
    if (!emp?.dateOfBirth) continue;
    const dt = new Date(emp.dateOfBirth);
    if (Number.isNaN(dt.getTime())) continue;
    const dobMonth = dt.getUTCMonth() + 1;
    const dobDay = dt.getUTCDate();

    const makeDateInYear = (yr) => {
      // Handle Feb 29 gracefully on non-leap years as Feb 28
      const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
      const safeDay = dobMonth === 2 && dobDay === 29 && !isLeap ? 28 : dobDay;
      return `${yr}-${String(dobMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    };

    let nextStr = makeDateInYear(currentYear);
    if (nextStr < todayStr) {
      nextStr = makeDateInYear(currentYear + 1);
    }
    const daysUntil = dayjs(nextStr).diff(todayObj, 'day');

    if (actorEmployeeId && emp.employeeId === actorEmployeeId && daysUntil === 0) {
      myBirthdayToday = true;
    }

    if (daysUntil >= 0 && daysUntil <= windowDays) {
      upcomingBirthdays.push({
        employeeId: emp.employeeId,
        employeeName: emp.employeeName,
        department: emp.department || '',
        designation: emp.designation || '',
        birthdayDate: nextStr,
        displayDate: dayjs(nextStr).format('DD MMM'),
        daysUntil,
        isToday: daysUntil === 0,
      });
    }
  }

  upcomingBirthdays.sort(
    (a, b) => a.daysUntil - b.daysUntil || String(a.employeeName).localeCompare(String(b.employeeName))
  );

  return { myBirthdayToday, upcomingBirthdays };
}

export async function getRoleDashboard(req, res) {
  const role = normalizeRole(req.user.role);
  const today = getTodayDateString();
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const upcomingEvents = await CalendarEvent.find({ startDate: { $gte: today } })
    .sort({ startDate: 1 })
    .limit(6)
    .lean();

  if (role === ROLES.EMPLOYEE) {
    const empId = req.user.employeeId;
    const [
      employee,
      attendanceSummary,
      leaveBalances,
      recentLeaves,
      latestPayslip,
      openTickets,
      resignation,
      notifications,
      myPipsRaw,
      todayAttendanceAlerts,
    ] = await Promise.all([
      empId ? Employee.findOne({ employeeId: empId }).lean() : null,
      empId ? getEmployeeAttendanceSummary({ employeeId: empId }) : null,
      empId ? syncAndListLeaveBalances({ employeeIds: [empId], year: currentYear }) : [],
      empId ? LeaveApplication.find({ employeeId: empId }).sort({ createdAt: -1 }).limit(5).lean() : [],
      empId ? Payslip.findOne({ employeeId: empId }).sort({ year: -1, month: -1 }).lean() : null,
      empId
        ? ITTicket.find({ employeeId: empId, status: { $nin: ['CLOSED', 'RESOLVED'] } })
            .sort({ createdAt: -1 })
            .lean()
        : [],
      empId ? Resignation.findOne({ employeeId: empId }).sort({ createdAt: -1 }).lean() : null,
      Notification.find({ recipientUserId: req.user.id }).sort({ createdAt: -1 }).limit(8).lean(),
      empId ? PerformanceImprovementPlan.find({ employeeId: empId }).sort({ createdAt: -1 }).lean() : [],
      empId
        ? AttendanceAlertLog.find({ employeeId: empId, dateStr: today }).sort({ createdAt: -1 }).lean()
        : [],
    ]);

    const { myBirthdayToday } = buildBirthdayHighlights(
      employee ? [employee] : [],
      empId,
      today,
      15
    );

    if (attendanceSummary?.today) {
      attendanceSummary.today.liveOutsideMinutesExclLunch =
        attendanceSummary.today.floorState === 'CHECKED_OUT' && attendanceSummary.today.lastOut
          ? computeOutsideDurationExcludingLunchMinutes(attendanceSummary.today.lastOut, now)
          : 0;
    }

    const activePipRaw = myPipsRaw.find((p) => p.status === 'ACTIVE' || p.status === 'EXTENDED') || null;
    const activePip = activePipRaw
      ? {
          pipCode: activePipRaw.pipCode,
          status: activePipRaw.status,
          startDate: activePipRaw.startDate,
          endDate: activePipRaw.endDate,
          workingDaysDuration: activePipRaw.workingDaysDuration,
          reasonCategory: activePipRaw.reasonCategory,
          reasonSummary: activePipRaw.reasonSummary,
          recoveryPlan: activePipRaw.recoveryPlan,
          progress: computeWorkingDayProgress(activePipRaw, today),
        }
      : null;

    return res.json({
      success: true,
      data: {
        role,
        employee,
        attendanceSummary,
        leaveBalances,
        recentLeaves,
        latestPayslip,
        openTickets,
        resignation,
        activePip,
        pipCount: myPipsRaw.length,
        upcomingEvents,
        notifications,
        todayAttendanceAlerts,
        myBirthdayToday,
      },
    });
  }

  // Management / HR / Super Admin dashboard
  const includeTestData = req.query.includeTestData === 'true';
  const [
    attendanceOverview,
    totalUsersHr,
    totalManagers,
    totalCeos,
    pendingLeaves,
    approvedLeavesThisMonth,
    openItTickets,
    pendingResignations,
    monthlyPayrolls,
    pendingDocsCount,
    recentActivities,
    newJoinersCount,
    ongoingPipsRaw,
    myOwnActivePipRaw,
    myAttendanceSummary,
    todayAttendanceAlerts,
    activeEmployeesDob,
  ] = await Promise.all([
    getDashboardStats({ includeTestData }),
    User.countDocuments({ role: { $in: ['hr', 'hr_admin'] }, isActive: true }),
    User.countDocuments({ role: { $in: ['manager', 'branch_manager'] }, isActive: true }),
    User.countDocuments({ role: 'ceo', isActive: true }),
    LeaveApplication.countDocuments({ status: 'PENDING' }),
    LeaveApplication.countDocuments({
      status: 'APPROVED',
      startDate: { $regex: `^${currentYear}-${String(currentMonth).padStart(2, '0')}` },
    }),
    ITTicket.countDocuments({ status: { $nin: ['CLOSED', 'RESOLVED'] } }),
    Resignation.countDocuments({
      stage: { $nin: ['RESIGNATION_COMPLETED', 'REJECTED', 'WITHDRAWN'] },
    }),
    Payroll.find({ month: currentMonth, year: currentYear, status: { $ne: 'SUPERSEDED' } }).lean(),
    EmployeeDocument.countDocuments({ verificationStatus: 'PENDING' }),
    AuditLog.find().sort({ createdAt: -1 }).limit(12).lean(),
    Employee.countDocuments({
      joiningDate: { $gte: new Date(currentYear, currentMonth - 1, 1) },
    }),
    PerformanceImprovementPlan.find({ status: { $in: ['ACTIVE', 'EXTENDED'] } })
      .sort({ endDate: 1 })
      .lean(),
    req.user.employeeId
      ? PerformanceImprovementPlan.findOne({
          employeeId: req.user.employeeId,
          status: { $in: ['ACTIVE', 'EXTENDED'] },
        }).lean()
      : null,
    req.user.employeeId
      ? getEmployeeAttendanceSummary({ employeeId: req.user.employeeId, includeTestData })
      : null,
    req.user.employeeId
      ? AttendanceAlertLog.find({ employeeId: req.user.employeeId, dateStr: today })
          .sort({ createdAt: -1 })
          .lean()
      : [],
    Employee.find({
      status: { $in: ['active', 'notice_period'] },
      dateOfBirth: { $ne: null },
    })
      .select('employeeId employeeName department designation dateOfBirth')
      .lean(),
  ]);

  const { myBirthdayToday, upcomingBirthdays } = buildBirthdayHighlights(
    activeEmployeesDob,
    req.user.employeeId || null,
    today,
    15
  );

  if (myAttendanceSummary?.today) {
    myAttendanceSummary.today.liveOutsideMinutesExclLunch =
      myAttendanceSummary.today.floorState === 'CHECKED_OUT' && myAttendanceSummary.today.lastOut
        ? computeOutsideDurationExcludingLunchMinutes(myAttendanceSummary.today.lastOut, now)
        : 0;
  }

  const activePipEmployees = ongoingPipsRaw
    .filter((p) => canHrViewerSeePipInManagementQueue(req.user, p))
    .map((p) => ({
      pipCode: p.pipCode,
      employeeId: p.employeeId,
      employeeName: p.employeeName,
      department: p.department,
      designation: p.designation,
      targetRole: p.targetRole,
      status: p.status,
      reasonCategory: p.reasonCategory,
      endDate: p.endDate,
      progress: computeWorkingDayProgress(p, today),
    }));

  const myActivePip = myOwnActivePipRaw
    ? {
        pipCode: myOwnActivePipRaw.pipCode,
        status: myOwnActivePipRaw.status,
        startDate: myOwnActivePipRaw.startDate,
        endDate: myOwnActivePipRaw.endDate,
        workingDaysDuration: myOwnActivePipRaw.workingDaysDuration,
        reasonCategory: myOwnActivePipRaw.reasonCategory,
        reasonSummary: myOwnActivePipRaw.reasonSummary,
        recoveryPlan: myOwnActivePipRaw.recoveryPlan,
        progress: computeWorkingDayProgress(myOwnActivePipRaw, today),
      }
    : null;

  const totalPayrollAmount = monthlyPayrolls.reduce((s, p) => s + Number(p.netPayable || 0), 0);
  const pendingPayslipsCount = Math.max(
    0,
    (attendanceOverview.summary?.totalEmployees || 0) - monthlyPayrolls.length
  );

  res.json({
    success: true,
    data: {
      role,
      attendanceOverview,
      hrmsMetrics: {
        totalEmployees: attendanceOverview.summary?.totalEmployees || 0,
        presentToday: attendanceOverview.summary?.presentToday || 0,
        absentToday: attendanceOverview.summary?.absentToday || 0,
        totalHrStaff: totalUsersHr,
        totalManagers,
        totalCeos,
        newJoiners: newJoinersCount,
        pendingLeaves,
        approvedLeavesThisMonth,
        openItTickets,
        pendingResignations,
        activePipCount: activePipEmployees.length,
        totalPayrollAmount,
        generatedPayslipsThisMonth: monthlyPayrolls.length,
        pendingPayslipsCount,
        pendingDocumentsCount: pendingDocsCount,
      },
      activePipEmployees,
      activePip: myActivePip,
      myAttendanceSummary,
      todayAttendanceAlerts,
      myBirthdayToday,
      upcomingBirthdays,
      upcomingEvents,
      recentActivities,
    },
  });
}

async function getHrRestrictedSalaryEmployeeIds(actorEmployeeId = null) {
  const [privEmps, privUsers] = await Promise.all([
    Employee.find({
      assignedRole: { $in: ['super_admin', 'ceo', 'manager', 'hr', 'admin'] },
    })
      .select('employeeId')
      .lean(),
    User.find({
      role: { $in: ['super_admin', 'ceo', 'manager', 'hr', 'admin'] },
      employeeId: { $ne: null },
    })
      .select('employeeId')
      .lean(),
  ]);
  const restricted = new Set([
    ...privEmps.map((e) => e.employeeId),
    ...privUsers.map((u) => u.employeeId),
  ]);
  if (actorEmployeeId) restricted.delete(actorEmployeeId);
  return Array.from(restricted);
}

async function buildReportRows(reportType, query = {}, actorUser = null) {
  const month = Number(query.month) || new Date().getMonth() + 1;
  const year = Number(query.year) || new Date().getFullYear();
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;

  switch (reportType) {
    case 'employee-directory': {
      const emps = await Employee.find().sort({ employeeName: 1 }).lean();
      return emps.map((e) => ({
        employeeId: e.employeeId,
        employeeName: e.employeeName,
        department: e.department,
        designation: e.designation,
        branch: e.branch,
        officialEmail: e.officialEmail,
        mobileNumber: e.mobileNumber,
        joiningDate: e.joiningDate ? new Date(e.joiningDate).toISOString().slice(0, 10) : '',
        status: e.status,
        deviceUserId: e.deviceUserId || '',
      }));
    }
    case 'daily-attendance': {
      return getCompanyDailyAttendanceSummary({
        date: query.date || getTodayDateString(),
        department: query.department || null,
      });
    }
    case 'monthly-attendance': {
      const txs = await AttendanceTransaction.find({
        punchDate: { $regex: `^${monthPrefix}` },
        isTestData: false,
      }).lean();
      const byEmp = new Map();
      for (const tx of txs) {
        if (!tx.employeeId) continue;
        const entry = byEmp.get(tx.employeeId) || {
          employeeId: tx.employeeId,
          employeeName: tx.employeeName,
          dates: new Set(),
          totalPunches: 0,
        };
        entry.dates.add(tx.punchDate);
        entry.totalPunches += 1;
        byEmp.set(tx.employeeId, entry);
      }
      return [...byEmp.values()].map((v) => ({
        employeeId: v.employeeId,
        employeeName: v.employeeName,
        month: monthPrefix,
        presentDays: v.dates.size,
        totalPunches: v.totalPunches,
      }));
    }
    case 'employee-attendance': {
      if (!query.employeeId) {
        return getCompanyDailyAttendanceSummary({ date: query.date || getTodayDateString() });
      }
      const summary = await getEmployeeAttendanceSummary({
        employeeId: query.employeeId,
        month,
        year,
      });
      return summary.dailyRecords.map((d) => ({
        employeeId: summary.employeeId,
        employeeName: summary.employeeName,
        date: d.date,
        firstIn: d.firstInDisplay,
        lastOut: d.lastOutDisplay,
        workingHours: d.workingHoursFormatted,
        lateMinutes: d.lateMinutes,
        status: d.status,
      }));
    }
    case 'department-attendance': {
      const daily = await getCompanyDailyAttendanceSummary({
        date: query.date || getTodayDateString(),
      });
      const byDept = new Map();
      for (const row of daily) {
        const d = byDept.get(row.department) || { department: row.department, total: 0, present: 0, absent: 0, late: 0 };
        d.total += 1;
        if (row.status === 'ABSENT') d.absent += 1;
        else d.present += 1;
        if (row.lateMinutes > 0) d.late += 1;
        byDept.set(row.department, d);
      }
      return [...byDept.values()];
    }
    case 'leave-summary': {
      const apps = await LeaveApplication.find().sort({ createdAt: -1 }).limit(500).lean();
      return apps.map((a) => ({
        applicationId: a.applicationId,
        employeeId: a.employeeId,
        employeeName: a.employeeName,
        department: a.department,
        leaveType: a.leaveTypeName,
        startDate: a.startDate,
        endDate: a.endDate,
        totalDays: a.totalDays,
        status: a.status,
        reviewedBy: a.reviewedByName || '',
      }));
    }
    case 'leave-balance': {
      const bals = await LeaveBalance.find({ year }).sort({ employeeId: 1 }).lean();
      return bals.map((b) => ({
        employeeId: b.employeeId,
        leaveTypeCode: b.leaveTypeCode,
        leaveTypeName: b.leaveTypeName,
        year: b.year,
        allocated: b.allocated,
        used: b.used,
        pending: b.pending,
        available: Math.max(0, b.allocated + b.carriedForward - b.used - b.pending),
      }));
    }
    case 'payroll-summary': {
      const filter = { month, year, status: { $ne: 'SUPERSEDED' } };
      if (normalizeRole(actorUser?.role) === ROLES.HR) {
        const restricted = await getHrRestrictedSalaryEmployeeIds(actorUser?.employeeId || null);
        if (restricted.length) filter.employeeId = { $nin: restricted };
      }
      const rows = await Payroll.find(filter).lean();
      return rows.map((p) => ({
        employeeId: p.employeeId,
        employeeName: p.employeeName,
        department: p.department,
        month: p.month,
        year: p.year,
        grossSalary: p.grossSalary,
        lopDays: p.lopDays || 0,
        lopDeduction: p.lopDeduction || 0,
        totalDeductions: p.totalDeductions,
        netPayable: p.netPayable,
        status: p.status,
      }));
    }
    case 'payslip-history': {
      const filter = {};
      if (normalizeRole(actorUser?.role) === ROLES.HR) {
        const restricted = await getHrRestrictedSalaryEmployeeIds(actorUser?.employeeId || null);
        if (restricted.length) filter.employeeId = { $nin: restricted };
      }
      const slips = await Payslip.find(filter).sort({ year: -1, month: -1 }).limit(500).lean();
      return slips.map((s) => ({
        payslipNumber: s.payslipNumber,
        employeeId: s.employeeId,
        employeeName: s.employeeName,
        period: `${s.month}/${s.year}`,
        grossSalary: s.grossSalary,
        lopDays: s.lopDays || 0,
        lopDeduction: s.lopDeduction || 0,
        totalDeductions: s.totalDeductions,
        netSalary: s.netSalary,
        emailStatus: s.emailStatus,
      }));
    }
    case 'it-ticket-summary': {
      const tickets = await ITTicket.find().sort({ createdAt: -1 }).limit(500).lean();
      return tickets.map((t) => ({
        ticketNumber: t.ticketNumber,
        employeeId: t.employeeId,
        employeeName: t.employeeName,
        title: t.title,
        category: t.category,
        priority: t.priority,
        status: t.status,
        assignedTo: t.assignedToName || '',
      }));
    }
    case 'resignation-report': {
      const resigs = await Resignation.find().sort({ createdAt: -1 }).lean();
      return resigs.map((r) => ({
        resignationCode: r.resignationCode,
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        department: r.department,
        submissionDate: r.submissionDate,
        proposedLastWorkingDay: r.proposedLastWorkingDay,
        approvedLastWorkingDay: r.approvedLastWorkingDay || '',
        stage: r.stage,
        managementDecision: r.managementDecision,
      }));
    }
    case 'document-report': {
      const docs = await EmployeeDocument.find().sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({
        employeeId: d.employeeId,
        employeeName: d.employeeName,
        category: d.category,
        title: d.title,
        verificationStatus: d.verificationStatus,
        currentVersion: d.currentVersion,
      }));
    }
    case 'team-hours-analytics': {
      const analytics = await getWorkforceHoursAnalytics({
        month: query.month || month,
        year: query.year || year,
        date: query.date || null,
        department: query.department || '',
        search: query.search || '',
        includeTestData: query.includeTestData === 'true',
      });
      return analytics.teamAnalytics.map((t) => ({
        team: t.team,
        headcount: t.headcount,
        avgDayTimingPerEmployee: t.monthAvgMemberPerDayFormatted,
        monthAvgMemberHoursPerDay: t.monthAvgMemberHoursPerDay,
        monthTeamAvgHoursPerDay: t.monthTeamAvgHoursPerDay,
        avgWeekTimingPerEmployee: t.monthAvgMemberPerWeekFormatted,
        monthAvgMemberHoursPerWeek: t.monthAvgMemberHoursPerWeek,
        monthTeamAvgHoursPerWeek: t.monthTeamAvgHoursPerWeek,
        monthTotalTiming: t.monthTotalFormatted,
        monthTotalHours: t.monthTotalHours,
        monthAvgHoursPerMember: t.monthAvgHoursPerMember,
        monthWorkedEmployeeDays: t.monthWorkedEmployeeDays,
        monthLateDays: t.monthLateDays,
        monthMissingPunches: t.monthMissingPunches,
      }));
    }
    case 'employee-hours-analytics': {
      const analytics = await getWorkforceHoursAnalytics({
        month: query.month || month,
        year: query.year || year,
        date: query.date || null,
        department: query.department || '',
        search: query.search || '',
        includeTestData: query.includeTestData === 'true',
      });
      return analytics.employeeAnalytics.map((e) => ({
        employeeId: e.employeeId,
        employeeName: e.employeeName,
        team: e.department,
        designation: e.designation,
        avgDayTiming: e.monthAvgDailyFormatted,
        monthAvgHoursPerDay: e.monthAvgHoursPerDay,
        avgFirstIn: e.avgFirstInDisplay,
        avgLastOut: e.avgLastOutDisplay,
        avgWeekTiming: e.monthAvgWeeklyFormatted,
        monthAvgHoursPerWeek: e.monthAvgHoursPerWeek,
        monthTotalTiming: e.monthTotalFormatted,
        monthTotalHours: e.monthTotalHours,
        monthWorkedDays: e.monthWorkedDays,
        monthActiveWeeks: e.monthActiveWeeks,
        monthLateDays: e.monthLateDays,
        monthMissingPunches: e.monthMissingPunches,
      }));
    }
    default:
      throw new ValidationError(`Unknown report type '${reportType}'`);
  }
}

export async function getHoursAnalytics(req, res) {
  if (!isHrOrManagement(req.user.role)) {
    throw new ValidationError('Reports are restricted to HR and Management');
  }
  const data = await getWorkforceHoursAnalytics({
    month: req.query.month || null,
    year: req.query.year || null,
    date: req.query.date || null,
    department: req.query.department || '',
    search: req.query.search || '',
    includeTestData: req.query.includeTestData === 'true',
  });
  res.json({ success: true, data });
}

export async function getReportData(req, res) {
  if (!isHrOrManagement(req.user.role)) {
    throw new ValidationError('Reports are restricted to HR and Management');
  }
  const rows = await buildReportRows(req.params.type, req.query, req.user);
  res.json({ success: true, reportType: req.params.type, data: rows });
}

export async function exportReportCsv(req, res) {
  if (!isHrOrManagement(req.user.role)) {
    throw new ValidationError('Reports are restricted to HR and Management');
  }
  const rows = await buildReportRows(req.params.type, req.query, req.user);
  if (rows.length === 0) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.type}.csv"`);
    return res.send('');
  }

  const headers = Object.keys(rows[0]);
  const csvLines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    csvLines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.type}-${getTodayDateString()}.csv"`);
  return res.send(csvLines.join('\r\n'));
}
