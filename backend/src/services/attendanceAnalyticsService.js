import AttendanceTransaction from '../models/AttendanceTransaction.js';
import Employee from '../models/Employee.js';
import { dayjs, formatTimeInZone, getTodayDateString } from '../utils/timezone.js';
import env from '../config/env.js';

function parseHHMMToMinutes(hhmm = '10:00') {
  const [h, m] = String(hhmm || '10:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 10) * 60 + (Number.isFinite(m) ? m : 0);
}

function formatDurationMinutes(totalMinutes = 0) {
  const mins = Math.max(0, Math.round(Number(totalMinutes || 0)));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

/**
 * Computes daily attendance & true "Time on Floor" by pairing chronological IN/OUT
 * biometric punches (summing exact IN -> OUT intervals and live open session today).
 */
export function summarizeDayTransactions(txs = [], shiftConfig = {}, options = {}) {
  const targetDate = options.date || txs[0]?.punchDate || null;
  const isToday = Boolean(options.isToday ?? (targetDate && targetDate === getTodayDateString()));
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();

  if (!txs.length) {
    return {
      firstIn: null,
      lastOut: null,
      firstInDisplay: '--',
      lastOutDisplay: '--',
      totalPunches: 0,
      workingMinutes: 0,
      workingHoursFormatted: '0h 0m',
      floorMinutes: 0,
      floorHoursFormatted: '0h 0m',
      completedFloorMinutes: 0,
      completedFloorHoursFormatted: '0h 0m',
      outsideMinutes: 0,
      outsideHoursFormatted: '0h 0m',
      currentlyOnFloor: false,
      floorState: 'ABSENT',
      sessions: [],
      lateMinutes: 0,
      earlyDepartureMinutes: 0,
      missingPunch: false,
      status: 'ABSENT',
    };
  }

  const rawSorted = [...txs].sort(
    (a, b) => new Date(a.punchTimestamp).getTime() - new Date(b.punchTimestamp).getTime()
  );

  const hasExplicitDir = rawSorted.some(
    (t) => t.punchType === 'IN' || t.punchType === 'OUT'
  );

  // First collapse exact-same-second hardware duplicates (e.g., paired vmode=1 & vmode=23 events)
  const sameSecondDeduped = [];
  for (const tx of rawSorted) {
    const prev = sameSecondDeduped[sameSecondDeduped.length - 1];
    if (
      prev &&
      tx.source !== 'manual_admin' &&
      prev.source !== 'manual_admin' &&
      new Date(tx.punchTimestamp).getTime() === new Date(prev.punchTimestamp).getTime()
    ) {
      if (prev.verificationMethod === 'Unknown' && tx.verificationMethod !== 'Unknown') {
        sameSecondDeduped[sameSecondDeduped.length - 1] = tx;
      }
      continue;
    }
    sameSecondDeduped.push(tx);
  }

  // Deduplicate rapid hardware bounces (<= 10s) ONLY when keeping them would break pairing:
  // - Never silently discard any punch if explicit directions are present (handled safely in loop).
  // - In alternating UNKNOWN mode: never drop punches on an even-count sequence (unless paired explicitly),
  //   only collapse an accidental <= 10s double-tap when count is odd so real step-out/re-entry scans stay intact.
  const DOUBLE_PUNCH_WINDOW_MS = 10 * 1000;
  let sorted = sameSecondDeduped;

  if (!hasExplicitDir && sameSecondDeduped.length >= 3 && sameSecondDeduped.length % 2 === 1) {
    const candidate = [];
    let droppedForParity = false;

    for (let i = 0; i < sameSecondDeduped.length; i++) {
      const tx = sameSecondDeduped[i];
      const prev = candidate[candidate.length - 1];
      if (!droppedForParity && prev && tx.source !== 'manual_admin') {
        const gapMs = new Date(tx.punchTimestamp).getTime() - new Date(prev.punchTimestamp).getTime();
        const isRapidBounce = gapMs >= 0 && gapMs <= DOUBLE_PUNCH_WINDOW_MS;
        // Drop bounce only if:
        // 1) It's an inside-session double-tap at entry (prev is IN -> candidate index before push is odd), OR
        // 2) It's a completed past day (!isToday) with a trailing rapid double-tap on exit.
        const prevIsInSlot = (candidate.length - 1) % 2 === 0;
        const isTrailingEndOfPastDay = !isToday && i === sameSecondDeduped.length - 1;
        if (isRapidBounce && (prevIsInSlot || isTrailingEndOfPastDay)) {
          droppedForParity = true;
          continue;
        }
      }
      candidate.push(tx);
    }
    sorted = candidate;
  }

  const sessions = [];
  let completedFloorMs = 0;
  let openInTx = null;

  if (!hasExplicitDir) {
    // Biometric punches alternate chronologically: 1st = IN, 2nd = OUT, 3rd = IN, 4th = OUT...
    for (let i = 0; i < sorted.length; i += 2) {
      const inTx = sorted[i];
      const outTx = sorted[i + 1] || null;
      if (outTx) {
        const durMs = Math.max(
          0,
          new Date(outTx.punchTimestamp).getTime() - new Date(inTx.punchTimestamp).getTime()
        );
        completedFloorMs += durMs;
        const durMin = Math.round(durMs / 60000);
        sessions.push({
          inTime: inTx.punchTimestamp,
          outTime: outTx.punchTimestamp,
          inTimeDisplay: formatTimeInZone(inTx.punchTimestamp),
          outTimeDisplay: formatTimeInZone(outTx.punchTimestamp),
          durationMinutes: durMin,
          durationFormatted: formatDurationMinutes(durMin),
          isLive: false,
        });
      } else {
        openInTx = inTx;
      }
    }
  } else {
    for (const tx of sorted) {
      const dir =
        tx.punchType === 'IN' || tx.punchType === 'BREAK_OUT'
          ? 'IN'
          : tx.punchType === 'OUT' || tx.punchType === 'BREAK_IN'
          ? 'OUT'
          : openInTx
          ? 'OUT'
          : 'IN';

      if (dir === 'IN') {
        if (!openInTx) openInTx = tx;
      } else if (openInTx) {
        const durMs = Math.max(
          0,
          new Date(tx.punchTimestamp).getTime() - new Date(openInTx.punchTimestamp).getTime()
        );
        completedFloorMs += durMs;
        const durMin = Math.round(durMs / 60000);
        sessions.push({
          inTime: openInTx.punchTimestamp,
          outTime: tx.punchTimestamp,
          inTimeDisplay: formatTimeInZone(openInTx.punchTimestamp),
          outTimeDisplay: formatTimeInZone(tx.punchTimestamp),
          durationMinutes: durMin,
          durationFormatted: formatDurationMinutes(durMin),
          isLive: false,
        });
        openInTx = null;
      }
    }
  }

  let activeFloorMs = 0;
  let currentlyOnFloor = false;

  if (openInTx && isToday) {
    currentlyOnFloor = true;
    activeFloorMs = Math.max(0, nowMs - new Date(openInTx.punchTimestamp).getTime());
    const activeFloorMinutes = Math.round(activeFloorMs / 60000);
    sessions.push({
      inTime: openInTx.punchTimestamp,
      outTime: null,
      inTimeDisplay: formatTimeInZone(openInTx.punchTimestamp),
      outTimeDisplay: 'On Floor',
      durationMinutes: activeFloorMinutes,
      durationFormatted: formatDurationMinutes(activeFloorMinutes),
      isLive: true,
    });
  }

  const completedFloorMinutes = Math.round(completedFloorMs / 60000);
  const floorMinutes = Math.round((completedFloorMs + activeFloorMs) / 60000);
  const firstTx = sorted[0];
  const lastTx = sorted.length > 1 ? sorted[sorted.length - 1] : null;
  const effectiveEndMs = currentlyOnFloor
    ? nowMs
    : lastTx
    ? new Date(lastTx.punchTimestamp).getTime()
    : new Date(firstTx.punchTimestamp).getTime();
  const spanMinutes = Math.max(
    floorMinutes,
    Math.round((effectiveEndMs - new Date(firstTx.punchTimestamp).getTime()) / 60000)
  );
  const outsideMinutes = Math.max(0, spanMinutes - floorMinutes);

  const firstTime = dayjs(firstTx.punchTimestamp).tz(env.TIMEZONE);
  const firstMinutes = firstTime.hour() * 60 + firstTime.minute();
  const shiftStartMin = parseHHMMToMinutes(shiftConfig.shiftStart || '10:00');
  const grace = Number(shiftConfig.graceMinutes ?? 15);
  const lateMinutes = Math.max(0, firstMinutes - (shiftStartMin + grace));

  let earlyDepartureMinutes = 0;
  if (lastTx && !currentlyOnFloor) {
    const lastTime = dayjs(lastTx.punchTimestamp).tz(env.TIMEZONE);
    const lastMinutes = lastTime.hour() * 60 + lastTime.minute();
    const shiftEndMin = parseHHMMToMinutes(shiftConfig.shiftEnd || '18:00');
    earlyDepartureMinutes = Math.max(0, shiftEndMin - lastMinutes);
  }

  const missingPunch = Boolean(openInTx && !isToday);
  const status = missingPunch ? 'MISSING_PUNCH' : 'PRESENT';
  const floorState = currentlyOnFloor ? 'ON_FLOOR' : 'CHECKED_OUT';

  return {
    firstIn: firstTx.punchTimestamp,
    lastOut: lastTx ? lastTx.punchTimestamp : null,
    firstInDisplay: formatTimeInZone(firstTx.punchTimestamp),
    lastOutDisplay: currentlyOnFloor
      ? 'On Floor'
      : lastTx
      ? formatTimeInZone(lastTx.punchTimestamp)
      : '--',
    totalPunches: sorted.length,
    workingMinutes: floorMinutes,
    workingHoursFormatted: formatDurationMinutes(floorMinutes),
    floorMinutes,
    floorHoursFormatted: formatDurationMinutes(floorMinutes),
    completedFloorMinutes,
    completedFloorHoursFormatted: formatDurationMinutes(completedFloorMinutes),
    outsideMinutes,
    outsideHoursFormatted: formatDurationMinutes(outsideMinutes),
    currentlyOnFloor,
    floorState,
    sessions,
    lateMinutes,
    earlyDepartureMinutes,
    missingPunch,
    status,
  };
}

export async function getEmployeeAttendanceSummary({
  employeeId,
  month = null,
  year = null,
  includeTestData = false,
}) {
  const employee = await Employee.findOne({ employeeId }).lean();
  const now = dayjs().tz(env.TIMEZONE);
  const targetYear = Number(year) || now.year();
  const targetMonth = Number(month) || now.month() + 1;
  const monthPrefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
  const today = getTodayDateString();

  const txFilter = {
    employeeId,
    punchDate: { $regex: `^${monthPrefix}` },
  };
  if (!includeTestData) {
    txFilter.isTestData = false;
  }

  const [monthTransactions, todayTransactions] = await Promise.all([
    AttendanceTransaction.find(txFilter).sort({ punchTimestamp: 1 }).lean(),
    AttendanceTransaction.find({
      employeeId,
      punchDate: today,
      ...(!includeTestData ? { isTestData: false } : {}),
    })
      .sort({ punchTimestamp: 1 })
      .lean(),
  ]);

  const byDate = new Map();
  for (const tx of monthTransactions) {
    const arr = byDate.get(tx.punchDate) || [];
    arr.push(tx);
    byDate.set(tx.punchDate, arr);
  }

  const dailyRecords = [];
  let presentDays = 0;
  let lateDays = 0;
  let missingPunchDays = 0;
  let totalWorkingMinutes = 0;

  for (const [date, txs] of [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))) {
    const summary = summarizeDayTransactions(txs, employee?.shiftConfig || {}, {
      date,
      isToday: date === today,
    });
    presentDays += 1;
    if (summary.lateMinutes > 0) lateDays += 1;
    if (summary.missingPunch) missingPunchDays += 1;
    totalWorkingMinutes += summary.floorMinutes;
    dailyRecords.push({
      date,
      ...summary,
      punches: txs,
    });
  }

  const todaySummary = summarizeDayTransactions(todayTransactions, employee?.shiftConfig || {}, {
    date: today,
    isToday: true,
  });

  // Elapsed working days in month (Mon-Fri up to today or end of month)
  const daysInMonth = dayjs(`${monthPrefix}-01`).daysInMonth();
  const maxDay =
    targetYear === now.year() && targetMonth === now.month() + 1 ? now.date() : daysInMonth;
  const weeklyOffs = new Set(employee?.weeklyOffs || [0, 6]);
  let expectedWorkDays = 0;
  for (let d = 1; d <= maxDay; d++) {
    const dateObj = dayjs(`${monthPrefix}-${String(d).padStart(2, '0')}`);
    if (!weeklyOffs.has(dateObj.day())) expectedWorkDays += 1;
  }
  const absentDays = Math.max(0, expectedWorkDays - presentDays);

  return {
    employeeId,
    employeeName: employee?.employeeName || '',
    month: targetMonth,
    year: targetYear,
    today: {
      date: today,
      ...todaySummary,
      punches: todayTransactions,
    },
    monthly: {
      presentDays,
      absentDays,
      lateDays,
      missingPunchDays,
      expectedWorkDays,
      totalWorkingMinutes,
      totalWorkingHoursFormatted: `${Math.floor(totalWorkingMinutes / 60)}h ${totalWorkingMinutes % 60}m`,
    },
    dailyRecords,
  };
}

export async function getCompanyDailyAttendanceSummary({
  date = getTodayDateString(),
  department = null,
  designation = null,
  status = null,
  employeeId = null,
  includeTestData = false,
}) {
  const empFilter = { status: { $in: ['active', 'notice_period'] } };
  if (department) empFilter.department = department;
  if (designation) empFilter.designation = designation;
  if (employeeId) empFilter.employeeId = employeeId;

  const employees = await Employee.find(empFilter).sort({ employeeName: 1 }).lean();
  const empIds = employees.map((e) => e.employeeId);

  const txFilter = {
    punchDate: date,
    employeeId: { $in: empIds },
  };
  if (!includeTestData) txFilter.isTestData = false;

  const txs = await AttendanceTransaction.find(txFilter).sort({ punchTimestamp: 1 }).lean();
  const byEmp = new Map();
  for (const tx of txs) {
    const arr = byEmp.get(tx.employeeId) || [];
    arr.push(tx);
    byEmp.set(tx.employeeId, arr);
  }

  let rows = employees.map((emp) => {
    const empTxs = byEmp.get(emp.employeeId) || [];
    const summary = summarizeDayTransactions(empTxs, emp.shiftConfig || {}, {
      date,
      isToday: date === getTodayDateString(),
    });
    return {
      employeeId: emp.employeeId,
      employeeName: emp.employeeName,
      department: emp.department,
      designation: emp.designation,
      branch: emp.branch,
      date,
      ...summary,
    };
  });

  if (status) {
    rows = rows.filter((r) => r.status === status);
  }

  return rows;
}

function roundHours(value = 0) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function getIsoWeekKey(dateStr) {
  const d = dayjs.tz(dateStr, 'YYYY-MM-DD', env.TIMEZONE);
  const dow = d.day();
  const offsetToMon = dow === 0 ? 6 : dow - 1;
  return d.subtract(offsetToMon, 'day').format('YYYY-MM-DD');
}

function formatAverageClockMinutes(minutesArr = []) {
  if (!minutesArr.length) return '--';
  const avg = Math.round(minutesArr.reduce((a, b) => a + b, 0) / minutesArr.length);
  const h24 = Math.floor(avg / 60) % 24;
  const m = avg % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

function getExpectedDailyHours(shiftConfig = {}) {
  const startMin = parseHHMMToMinutes(shiftConfig.shiftStart || '10:00');
  const endMin = parseHHMMToMinutes(shiftConfig.shiftEnd || '18:00');
  const breakMin = Number(shiftConfig.breakMinutes ?? 60);
  const gross = endMin >= startMin ? endMin - startMin : 24 * 60 - startMin + endMin;
  const net = Math.max(60, gross - (Number.isFinite(breakMin) ? breakMin : 0));
  return roundHours(net / 60);
}

/**
 * Computes comprehensive working hours analytics per Team (Department) and per Employee
 * across Day, Week (Mon-Sun containing anchor day), and Calendar Month in IST.
 */
export async function getWorkforceHoursAnalytics({
  month = null,
  year = null,
  date = null,
  department = '',
  search = '',
  includeTestData = false,
  nowMs = Date.now(),
} = {}) {
  const todayStr = getTodayDateString();
  const todayObj = dayjs.tz(todayStr, 'YYYY-MM-DD', env.TIMEZONE);

  const parsedYear = Number(year);
  const parsedMonth = Number(month);
  const hasExplicitDate = Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(String(date).trim()));

  let targetYear = Number.isFinite(parsedYear) && parsedYear >= 2000 ? parsedYear : todayObj.year();
  let targetMonth =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : todayObj.month() + 1;

  if (hasExplicitDate && (!month || !year)) {
    const dObj = dayjs.tz(String(date).trim(), 'YYYY-MM-DD', env.TIMEZONE);
    if (dObj.isValid()) {
      targetYear = dObj.year();
      targetMonth = dObj.month() + 1;
    }
  }

  const monthPrefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
  const monthStartObj = dayjs.tz(`${monthPrefix}-01`, 'YYYY-MM-DD', env.TIMEZONE);
  const monthEndObj = monthStartObj.endOf('month');
  const monthStart = monthStartObj.format('YYYY-MM-DD');
  const monthEnd = monthEndObj.format('YYYY-MM-DD');

  const isCurrentMonth = targetYear === todayObj.year() && targetMonth === todayObj.month() + 1;
  const anchorDay = hasExplicitDate
    ? String(date).trim()
    : isCurrentMonth
    ? todayStr
    : monthEnd;

  const anchorObj = dayjs.tz(anchorDay, 'YYYY-MM-DD', env.TIMEZONE);
  const dow = anchorObj.day();
  const offsetToMonday = dow === 0 ? 6 : dow - 1;
  const weekStartObj = anchorObj.subtract(offsetToMonday, 'day');
  const weekEndObj = weekStartObj.add(6, 'day');
  const weekStart = weekStartObj.format('YYYY-MM-DD');
  const weekEnd = weekEndObj.format('YYYY-MM-DD');

  const weekDaysList = Array.from({ length: 7 }, (_, i) => {
    const d = weekStartObj.add(i, 'day');
    return {
      date: d.format('YYYY-MM-DD'),
      label: d.format('ddd'),
    };
  });

  const fetchStart = weekStart < monthStart ? weekStart : monthStart;
  const fetchEnd = weekEnd > monthEnd ? weekEnd : monthEnd;

  const empFilter = {
    status: { $in: ['active', 'notice_period'] },
  };
  if (department) {
    empFilter.$or = [{ department }, { departments: department }];
  }

  const employees = await Employee.find(empFilter)
    .select(
      'employeeId employeeName department departments designation role branch shiftConfig weeklyOffs email officialEmail'
    )
    .sort({ department: 1, employeeName: 1 })
    .lean();

  const employeeIds = employees.map((e) => e.employeeId);
  const txFilter = {
    employeeId: { $in: employeeIds },
    punchDate: { $gte: fetchStart, $lte: fetchEnd },
  };
  if (!includeTestData) {
    txFilter.isTestData = false;
  }

  const transactions = employeeIds.length
    ? await AttendanceTransaction.find(txFilter).sort({ punchTimestamp: 1 }).lean()
    : [];

  // Map: employeeId -> punchDate -> txs[]
  const txByEmpAndDate = new Map();
  for (const tx of transactions) {
    let empMap = txByEmpAndDate.get(tx.employeeId);
    if (!empMap) {
      empMap = new Map();
      txByEmpAndDate.set(tx.employeeId, empMap);
    }
    const list = empMap.get(tx.punchDate) || [];
    list.push(tx);
    empMap.set(tx.punchDate, list);
  }

  const searchLower = String(search || '').trim().toLowerCase();
  const teamBuckets = new Map();
  const employeeAnalytics = [];

  for (const emp of employees) {
    const teamName = emp.department || emp.departments?.[0] || 'General';
    const empMap = txByEmpAndDate.get(emp.employeeId) || new Map();
    const expectedDailyHours = getExpectedDailyHours(emp.shiftConfig || {});

    // Summarize every date the employee has transactions for in fetchStart..fetchEnd
    const daySummaryCache = new Map();
    for (const [d, dayTxs] of empMap.entries()) {
      daySummaryCache.set(
        d,
        summarizeDayTransactions(dayTxs, emp.shiftConfig || {}, {
          date: d,
          isToday: d === todayStr,
          nowMs,
        })
      );
    }

    // Anchor Day metrics
    const anchorSummary = daySummaryCache.get(anchorDay) || summarizeDayTransactions([], emp.shiftConfig || {}, {
      date: anchorDay,
      isToday: anchorDay === todayStr,
      nowMs,
    });
    const dayMinutes = anchorSummary.workingMinutes || 0;
    const dayHours = roundHours(dayMinutes / 60);

    // Week metrics (weekStart .. weekEnd)
    let weekMinutes = 0;
    let weekWorkedDays = 0;
    let weekOutsideMinutes = 0;
    const weekDaily = weekDaysList.map((wd) => {
      const s = daySummaryCache.get(wd.date);
      const mins = s?.workingMinutes || 0;
      const hrs = roundHours(mins / 60);
      if (s && s.totalPunches > 0) {
        weekWorkedDays += 1;
        weekMinutes += mins;
        weekOutsideMinutes += s.outsideMinutes || 0;
      }
      return {
        date: wd.date,
        label: wd.label,
        hours: hrs,
        minutes: mins,
        status: s?.status || 'ABSENT',
      };
    });
    const weekTotalHours = roundHours(weekMinutes / 60);
    const weekAvgHoursPerDay = weekWorkedDays > 0 ? roundHours(weekTotalHours / weekWorkedDays) : 0;

    // Month metrics (monthStart .. monthEnd — strictly resets every calendar month)
    let monthMinutes = 0;
    let monthWorkedDays = 0;
    let monthOutsideMinutes = 0;
    let monthLateDays = 0;
    let monthMissingPunches = 0;
    const monthActiveWeeksSet = new Set();
    const monthWeekBuckets = new Map();
    const firstInMinutesList = [];
    const lastOutMinutesList = [];

    const empWeeklyOffs =
      Array.isArray(emp.weeklyOffs) && emp.weeklyOffs.length ? emp.weeklyOffs : [0, 6];

    for (const [d, s] of daySummaryCache.entries()) {
      if (d < monthStart || d > monthEnd) continue;
      if (s.totalPunches > 0) {
        const dayDow = dayjs.tz(d, 'YYYY-MM-DD', env.TIMEZONE).day();
        const isWeeklyOff = empWeeklyOffs.includes(dayDow);
        monthWorkedDays += 1;
        monthMinutes += s.workingMinutes || 0;
        monthOutsideMinutes += s.outsideMinutes || 0;
        if (!isWeeklyOff && (s.lateMinutes || 0) > 0) monthLateDays += 1;
        if (s.missingPunch) monthMissingPunches += 1;

        if (s.firstIn) {
          const inT = dayjs(s.firstIn).tz(env.TIMEZONE);
          firstInMinutesList.push(inT.hour() * 60 + inT.minute());
        }
        if (s.lastOut && !s.currentlyOnFloor) {
          const outT = dayjs(s.lastOut).tz(env.TIMEZONE);
          lastOutMinutesList.push(outT.hour() * 60 + outT.minute());
        }

        const wkKey = getIsoWeekKey(d);
        monthActiveWeeksSet.add(wkKey);
        let wkEntry = monthWeekBuckets.get(wkKey);
        if (!wkEntry) {
          const wkMon = dayjs.tz(wkKey, 'YYYY-MM-DD', env.TIMEZONE);
          const wkSun = wkMon.add(6, 'day');
          const clippedStart = wkMon.format('YYYY-MM-DD') < monthStart ? monthStartObj : wkMon;
          const clippedEnd = wkSun.format('YYYY-MM-DD') > monthEnd ? monthEndObj : wkSun;
          wkEntry = {
            weekStart: clippedStart.format('YYYY-MM-DD'),
            weekEnd: clippedEnd.format('YYYY-MM-DD'),
            label: `${clippedStart.format('DD MMM')} – ${clippedEnd.format('DD MMM')}`,
            minutes: 0,
            workedDays: 0,
          };
          monthWeekBuckets.set(wkKey, wkEntry);
        }
        wkEntry.minutes += s.workingMinutes || 0;
        wkEntry.workedDays += 1;
      }
    }

    const monthWeeklyBreakdown = Array.from(monthWeekBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([_k, w], idx) => {
        const totalHours = roundHours(w.minutes / 60);
        const avgDailyMinutes = w.workedDays > 0 ? Math.round(w.minutes / w.workedDays) : 0;
        return {
          weekNumber: idx + 1,
          label: w.label,
          weekStart: w.weekStart,
          weekEnd: w.weekEnd,
          workedDays: w.workedDays,
          totalHours,
          totalFormatted: formatDurationMinutes(w.minutes),
          avgDailyHours: w.workedDays > 0 ? roundHours(totalHours / w.workedDays) : 0,
          avgDailyFormatted: formatDurationMinutes(avgDailyMinutes),
        };
      });

    const monthTotalHours = roundHours(monthMinutes / 60);
    const monthActiveWeeks = monthActiveWeeksSet.size;
    const monthAvgHoursPerDay = monthWorkedDays > 0 ? roundHours(monthTotalHours / monthWorkedDays) : 0;
    const monthAvgHoursPerWeek = monthActiveWeeks > 0 ? roundHours(monthTotalHours / monthActiveWeeks) : 0;
    const monthAvgDailyFormatted = formatDurationMinutes(
      monthWorkedDays > 0 ? Math.round(monthMinutes / monthWorkedDays) : 0
    );
    const monthAvgWeeklyFormatted = formatDurationMinutes(
      monthActiveWeeks > 0 ? Math.round(monthMinutes / monthActiveWeeks) : 0
    );
    const avgFirstInDisplay = formatAverageClockMinutes(firstInMinutesList);
    const avgLastOutDisplay = formatAverageClockMinutes(lastOutMinutesList);
    const expectedMonthHoursForWorkedDays = roundHours(monthWorkedDays * expectedDailyHours);
    const utilizationPct =
      expectedMonthHoursForWorkedDays > 0
        ? Math.min(200, Math.round((monthTotalHours / expectedMonthHoursForWorkedDays) * 100))
        : 0;

    const empRow = {
      employeeId: emp.employeeId,
      employeeName: emp.employeeName,
      department: teamName,
      departments: emp.departments?.length ? emp.departments : [teamName],
      designation: emp.designation || '',
      role: emp.role || 'employee',
      branch: emp.branch || '',
      expectedDailyHours,
      // Day
      dayHours,
      dayMinutes,
      dayFormatted: anchorSummary.workingHoursFormatted,
      dayStatus: anchorSummary.status,
      dayFirstIn: anchorSummary.firstInDisplay,
      dayLastOut: anchorSummary.lastOutDisplay,
      dayOutsideMinutes: anchorSummary.outsideMinutes || 0,
      dayLateMinutes: anchorSummary.lateMinutes || 0,
      // Week
      weekTotalHours,
      weekTotalMinutes: weekMinutes,
      weekTotalFormatted: formatDurationMinutes(weekMinutes),
      weekWorkedDays,
      weekAvgHoursPerDay,
      weekOutsideMinutes,
      weekDaily,
      // Month
      monthTotalHours,
      monthTotalMinutes: monthMinutes,
      monthTotalFormatted: formatDurationMinutes(monthMinutes),
      monthWorkedDays,
      monthActiveWeeks,
      monthAvgHoursPerDay,
      monthAvgDailyFormatted,
      monthAvgHoursPerWeek,
      monthAvgWeeklyFormatted,
      avgFirstInDisplay,
      avgLastOutDisplay,
      monthWeeklyBreakdown,
      monthLateDays,
      monthMissingPunches,
      monthOutsideHours: roundHours(monthOutsideMinutes / 60),
      utilizationPct,
    };

    const matchesSearch =
      !searchLower ||
      emp.employeeName.toLowerCase().includes(searchLower) ||
      emp.employeeId.toLowerCase().includes(searchLower) ||
      teamName.toLowerCase().includes(searchLower) ||
      (emp.designation || '').toLowerCase().includes(searchLower);

    if (matchesSearch) {
      employeeAnalytics.push(empRow);
    }

    // Team aggregation (aggregate all matched-department employees cleanly)
    let bucket = teamBuckets.get(teamName);
    if (!bucket) {
      bucket = {
        team: teamName,
        headcount: 0,
        dayTotalMinutes: 0,
        dayPresentCount: 0,
        weekTotalMinutes: 0,
        weekWorkedEmployeeDays: 0,
        weekDistinctDates: new Set(),
        monthTotalMinutes: 0,
        monthWorkedEmployeeDays: 0,
        monthDistinctDates: new Set(),
        monthMemberActiveWeeksSum: 0,
        monthDistinctWeeks: new Set(),
        monthLateDays: 0,
        monthMissingPunches: 0,
        expectedMonthHoursForWorkedDays: 0,
      };
      teamBuckets.set(teamName, bucket);
    }

    bucket.headcount += 1;
    bucket.dayTotalMinutes += dayMinutes;
    if (anchorSummary.totalPunches > 0) {
      bucket.dayPresentCount += 1;
    }
    bucket.weekTotalMinutes += weekMinutes;
    bucket.weekWorkedEmployeeDays += weekWorkedDays;
    for (const wd of weekDaily) {
      if (wd.status !== 'ABSENT') bucket.weekDistinctDates.add(wd.date);
    }
    bucket.monthTotalMinutes += monthMinutes;
    bucket.monthWorkedEmployeeDays += monthWorkedDays;
    bucket.monthMemberActiveWeeksSum += monthActiveWeeks;
    for (const [d, s] of daySummaryCache.entries()) {
      if (d >= monthStart && d <= monthEnd && s.totalPunches > 0) {
        bucket.monthDistinctDates.add(d);
        bucket.monthDistinctWeeks.add(getIsoWeekKey(d));
      }
    }
    bucket.monthLateDays += monthLateDays;
    bucket.monthMissingPunches += monthMissingPunches;
    bucket.expectedMonthHoursForWorkedDays += expectedMonthHoursForWorkedDays;
  }

  const teamAnalytics = Array.from(teamBuckets.values())
    .map((b) => {
      const dayTotalHours = roundHours(b.dayTotalMinutes / 60);
      const weekTotalHours = roundHours(b.weekTotalMinutes / 60);
      const monthTotalHours = roundHours(b.monthTotalMinutes / 60);
      const activeTeamDaysWeek = b.weekDistinctDates.size;
      const activeTeamDaysMonth = b.monthDistinctDates.size;
      const activeTeamWeeksMonth = b.monthDistinctWeeks.size;

      return {
        team: b.team,
        headcount: b.headcount,
        // Day
        dayTotalHours,
        dayTotalFormatted: formatDurationMinutes(b.dayTotalMinutes),
        dayPresentCount: b.dayPresentCount,
        dayAvgHoursPerMember: b.headcount > 0 ? roundHours(dayTotalHours / b.headcount) : 0,
        dayAvgHoursPerPresent: b.dayPresentCount > 0 ? roundHours(dayTotalHours / b.dayPresentCount) : 0,
        // Week
        weekTotalHours,
        weekTotalFormatted: formatDurationMinutes(b.weekTotalMinutes),
        weekWorkedEmployeeDays: b.weekWorkedEmployeeDays,
        weekTeamAvgHoursPerDay: activeTeamDaysWeek > 0 ? roundHours(weekTotalHours / activeTeamDaysWeek) : 0,
        weekAvgMemberHoursPerDay:
          b.weekWorkedEmployeeDays > 0 ? roundHours(weekTotalHours / b.weekWorkedEmployeeDays) : 0,
        weekAvgHoursPerMember: b.headcount > 0 ? roundHours(weekTotalHours / b.headcount) : 0,
        // Month
        monthTotalHours,
        monthTotalFormatted: formatDurationMinutes(b.monthTotalMinutes),
        monthWorkedEmployeeDays: b.monthWorkedEmployeeDays,
        monthTeamAvgHoursPerDay: activeTeamDaysMonth > 0 ? roundHours(monthTotalHours / activeTeamDaysMonth) : 0,
        monthAvgMemberHoursPerDay:
          b.monthWorkedEmployeeDays > 0 ? roundHours(monthTotalHours / b.monthWorkedEmployeeDays) : 0,
        monthTeamAvgHoursPerWeek:
          activeTeamWeeksMonth > 0 ? roundHours(monthTotalHours / activeTeamWeeksMonth) : 0,
        monthAvgMemberHoursPerWeek:
          b.monthMemberActiveWeeksSum > 0 ? roundHours(monthTotalHours / b.monthMemberActiveWeeksSum) : 0,
        monthAvgHoursPerMember: b.headcount > 0 ? roundHours(monthTotalHours / b.headcount) : 0,
        monthAvgMemberPerDayFormatted: formatDurationMinutes(
          b.monthWorkedEmployeeDays > 0 ? Math.round(b.monthTotalMinutes / b.monthWorkedEmployeeDays) : 0
        ),
        monthAvgMemberPerWeekFormatted: formatDurationMinutes(
          b.monthMemberActiveWeeksSum > 0 ? Math.round(b.monthTotalMinutes / b.monthMemberActiveWeeksSum) : 0
        ),
        // Discipline & efficiency
        monthLateDays: b.monthLateDays,
        monthMissingPunches: b.monthMissingPunches,
        utilizationPct:
          b.expectedMonthHoursForWorkedDays > 0
            ? Math.min(200, Math.round((monthTotalHours / b.expectedMonthHoursForWorkedDays) * 100))
            : 0,
      };
    })
    .sort((a, b) => b.monthTotalHours - a.monthTotalHours || a.team.localeCompare(b.team));

  employeeAnalytics.sort((a, b) => b.monthTotalHours - a.monthTotalHours || a.employeeName.localeCompare(b.employeeName));

  // Company-wide rollup across all queried employees
  const totalHeadcount = teamAnalytics.reduce((acc, t) => acc + t.headcount, 0);
  const totalDayHours = roundHours(teamAnalytics.reduce((acc, t) => acc + t.dayTotalHours, 0));
  const totalDayPresent = teamAnalytics.reduce((acc, t) => acc + t.dayPresentCount, 0);
  const totalWeekHours = roundHours(teamAnalytics.reduce((acc, t) => acc + t.weekTotalHours, 0));
  const totalWeekEmpDays = teamAnalytics.reduce((acc, t) => acc + t.weekWorkedEmployeeDays, 0);
  const totalMonthHours = roundHours(teamAnalytics.reduce((acc, t) => acc + t.monthTotalHours, 0));
  const totalMonthMinutes = Array.from(teamBuckets.values()).reduce((acc, b) => acc + b.monthTotalMinutes, 0);
  const totalMonthEmpDays = teamAnalytics.reduce((acc, t) => acc + t.monthWorkedEmployeeDays, 0);
  const totalMonthEmpWeeks = Array.from(teamBuckets.values()).reduce((acc, b) => acc + b.monthMemberActiveWeeksSum, 0);

  return {
    period: {
      date: anchorDay,
      weekStart,
      weekEnd,
      month: targetMonth,
      year: targetYear,
      monthPrefix,
      monthStart,
      monthEnd,
      weekDays: weekDaysList,
    },
    companySummary: {
      headcount: totalHeadcount,
      teamCount: teamAnalytics.length,
      dayTotalHours: totalDayHours,
      dayPresentCount: totalDayPresent,
      dayAvgHoursPerPresent: totalDayPresent > 0 ? roundHours(totalDayHours / totalDayPresent) : 0,
      weekTotalHours: totalWeekHours,
      weekAvgMemberHoursPerDay: totalWeekEmpDays > 0 ? roundHours(totalWeekHours / totalWeekEmpDays) : 0,
      weekAvgHoursPerMember: totalHeadcount > 0 ? roundHours(totalWeekHours / totalHeadcount) : 0,
      monthTotalHours: totalMonthHours,
      monthTotalFormatted: formatDurationMinutes(totalMonthMinutes),
      monthWorkedEmployeeDays: totalMonthEmpDays,
      monthAvgMemberHoursPerDay: totalMonthEmpDays > 0 ? roundHours(totalMonthHours / totalMonthEmpDays) : 0,
      monthAvgMemberPerDayFormatted: formatDurationMinutes(
        totalMonthEmpDays > 0 ? Math.round(totalMonthMinutes / totalMonthEmpDays) : 0
      ),
      monthAvgMemberHoursPerWeek: totalMonthEmpWeeks > 0 ? roundHours(totalMonthHours / totalMonthEmpWeeks) : 0,
      monthAvgMemberPerWeekFormatted: formatDurationMinutes(
        totalMonthEmpWeeks > 0 ? Math.round(totalMonthMinutes / totalMonthEmpWeeks) : 0
      ),
      monthAvgHoursPerMember: totalHeadcount > 0 ? roundHours(totalMonthHours / totalHeadcount) : 0,
      topTeam: teamAnalytics[0]?.team || null,
      topTeamMonthHours: teamAnalytics[0]?.monthTotalHours || 0,
      topTeamMonthFormatted: teamAnalytics[0]?.monthTotalFormatted || '0h 0m',
    },
    teamAnalytics,
    employeeAnalytics,
  };
}
