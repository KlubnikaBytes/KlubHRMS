import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '../services/api';

const REPORT_TYPES = [
  { id: 'team-hours-analytics', label: 'Team Working Hours Analytics' },
  { id: 'employee-hours-analytics', label: 'Employee Working Hours Analytics' },
  { id: 'employee-directory', label: 'Employee Directory' },
  { id: 'daily-attendance', label: 'Daily Attendance Report' },
  { id: 'monthly-attendance', label: 'Monthly Attendance Report' },
  { id: 'employee-attendance', label: 'Employee-wise Attendance Report' },
  { id: 'department-attendance', label: 'Department-wise Attendance Report' },
  { id: 'leave-summary', label: 'Leave Summary' },
  { id: 'leave-balance', label: 'Leave Balance Report' },
  { id: 'payroll-summary', label: 'Payroll Summary' },
  { id: 'payslip-history', label: 'Payslip History Report' },
  { id: 'it-ticket-summary', label: 'IT Ticket Summary' },
  { id: 'resignation-report', label: 'Resignation Report' },
  { id: 'document-report', label: 'Employee Document Report' },
];

const MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatHrs(val) {
  const num = Number(val || 0);
  return `${num.toFixed(2).replace(/\.00$/, '')}h`;
}

export default function ReportsPage() {
  const todayIST = useMemo(() => getTodayIST(), []);
  const [nowY, nowM] = useMemo(() => todayIST.split('-').map(Number), [todayIST]);

  const [activeView, setActiveView] = useState('analytics'); // 'analytics' | 'reports'

  // Monthly Analytics state (automatically resets every calendar month)
  const [monthFilter, setMonthFilter] = useState(nowM);
  const [yearFilter, setYearFilter] = useState(nowY);
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [exportingType, setExportingType] = useState('');
  const [expandedEmployees, setExpandedEmployees] = useState({});
  const [expandAllWeeks, setExpandAllWeeks] = useState(false);

  // Standard reports state
  const [reportType, setReportType] = useState('team-hours-analytics');
  const [dateFilter, setDateFilter] = useState(todayIST);
  const [rows, setRows] = useState([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  const selectedMonthName = useMemo(
    () => MONTHS.find((m) => m.value === monthFilter)?.label || String(monthFilter),
    [monthFilter]
  );

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError('');
    try {
      const params = {
        month: monthFilter,
        year: yearFilter,
        department: departmentFilter || undefined,
        search: searchFilter.trim() || undefined,
      };
      const res = await api.getHoursAnalytics(params);
      setAnalytics(res.data || null);
    } catch (err) {
      setAnalyticsError(err.message || 'Failed to load workforce hours analytics');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [monthFilter, yearFilter, departmentFilter, searchFilter]);

  useEffect(() => {
    if (activeView === 'analytics') {
      loadAnalytics();
    }
  }, [activeView, loadAnalytics]);

  const loadStandardReport = useCallback(async () => {
    setReportLoading(true);
    setReportError('');
    try {
      const res = await api.getReport(reportType, {
        month: monthFilter,
        year: yearFilter,
        date: reportType === 'daily-attendance' ? dateFilter : undefined,
        department: departmentFilter || undefined,
      });
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setReportError(err.message || 'Failed to load report');
      setRows([]);
    } finally {
      setReportLoading(false);
    }
  }, [reportType, monthFilter, yearFilter, dateFilter, departmentFilter]);

  useEffect(() => {
    if (activeView === 'reports') {
      loadStandardReport();
    }
  }, [activeView, loadStandardReport]);

  const handleDownloadCsv = async (targetType) => {
    setExportingType(targetType);
    try {
      const blob = await api.exportReportCsv(targetType, {
        month: monthFilter,
        year: yearFilter,
        date: targetType === 'daily-attendance' ? dateFilter : undefined,
        department: departmentFilter || undefined,
        search: searchFilter.trim() || undefined,
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${targetType}-${yearFilter}-${String(monthFilter).padStart(2, '0')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      if (activeView === 'analytics') {
        setAnalyticsError(err.message || 'CSV export failed');
      } else {
        setReportError(err.message || 'CSV export failed');
      }
    } finally {
      setExportingType('');
    }
  };

  const toggleEmployeeWeek = (employeeId) => {
    setExpandedEmployees((prev) => ({
      ...prev,
      [employeeId]: !(expandAllWeeks ? prev[employeeId] !== false : Boolean(prev[employeeId])),
    }));
  };

  const isEmployeeExpanded = (employeeId) =>
    expandAllWeeks ? expandedEmployees[employeeId] !== false : Boolean(expandedEmployees[employeeId]);

  const toggleExpandAllWeeks = () => {
    setExpandAllWeeks((prev) => !prev);
    setExpandedEmployees({});
  };

  const allTeamsList = useMemo(() => {
    if (!analytics?.teamAnalytics) return [];
    return analytics.teamAnalytics.map((t) => t.team);
  }, [analytics]);

  const maxTeamMonthHours = useMemo(() => {
    if (!analytics?.teamAnalytics?.length) return 1;
    return Math.max(1, ...analytics.teamAnalytics.map((t) => Number(t.monthTotalHours || 0)));
  }, [analytics]);

  const period = analytics?.period || {};
  const summary = analytics?.companySummary || {};
  const teams = analytics?.teamAnalytics || [];
  const employees = analytics?.employeeAnalytics || [];

  const standardHeaders = useMemo(() => {
    if (!rows.length) return [];
    return Object.keys(rows[0]);
  }, [rows]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Mode Switcher & Monthly Period Filters */}
      <div className="card">
        <div className="card-body" style={{ padding: '16px 20px' }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                onClick={() => setActiveView('analytics')}
                className={`tab-btn ${activeView === 'analytics' ? 'active' : ''}`}
              >
                <BarChart3 size={15} />
                Team &amp; Employee Timing Analytics
              </button>
              <button
                type="button"
                onClick={() => setActiveView('reports')}
                className={`tab-btn ${activeView === 'reports' ? 'active' : ''}`}
              >
                <FileSpreadsheet size={15} />
                All HR &amp; Payroll CSV Reports
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span className="pill pill-info" style={{ fontSize: 11.5 }}>
                Resets Monthly • {selectedMonthName} {yearFilter}
              </span>
              {activeView === 'analytics' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv('team-hours-analytics')}
                    disabled={Boolean(exportingType)}
                    className="btn btn-secondary btn-sm"
                  >
                    <Download size={14} />
                    {exportingType === 'team-hours-analytics' ? 'Exporting...' : 'Teams CSV'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCsv('employee-hours-analytics')}
                    disabled={Boolean(exportingType)}
                    className="btn btn-secondary btn-sm"
                  >
                    <Download size={14} />
                    {exportingType === 'employee-hours-analytics' ? 'Exporting...' : 'Employees CSV'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleDownloadCsv(reportType)}
                  disabled={Boolean(exportingType)}
                  className="btn btn-primary btn-sm"
                >
                  <Download size={14} />
                  {exportingType === reportType ? 'Exporting...' : 'Export CSV'}
                </button>
              )}
            </div>
          </div>

          <div className="analytics-filter-grid">
            {activeView === 'reports' && (
              <div>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                  Report Type
                </label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="select"
                  style={{ width: '100%' }}
                >
                  {REPORT_TYPES.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeView === 'reports' && reportType === 'daily-attendance' && (
              <div>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                  Report Date (IST)
                </label>
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="input"
                  style={{ width: '100%' }}
                />
              </div>
            )}

            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                Month
              </label>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(Number(e.target.value))}
                className="select"
                style={{ width: '100%' }}
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                Year
              </label>
              <input
                type="number"
                min="2020"
                max="2035"
                value={yearFilter}
                onChange={(e) => setYearFilter(Number(e.target.value) || nowY)}
                className="input"
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                Team / Department
              </label>
              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="select"
                style={{ width: '100%' }}
              >
                <option value="">All Teams</option>
                {allTeamsList.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {activeView === 'analytics' && (
              <div>
                <label style={{ display: 'block', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--kb-text-muted)' }}>
                  Search Employee
                </label>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={15}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--kb-umber)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Name, ID, role..."
                    className="input"
                    style={{ width: '100%', paddingLeft: 32 }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeView === 'analytics' ? (
        <>
          {analyticsError && (
            <div
              style={{
                borderRadius: 10,
                padding: '12px 16px',
                background: 'var(--kb-danger-soft)',
                color: 'var(--kb-danger)',
                border: '1px solid var(--kb-danger-border)',
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              {analyticsError}
            </div>
          )}

          {/* Monthly Timing KPI Strip (Resets Each Calendar Month) */}
          <div className="kpi-grid" style={{ marginBottom: 0 }}>
            <div className="kpi-card kpi-card-accent">
              <div className="kpi-top">
                <span>Top Team ({selectedMonthName})</span>
                <Award size={16} color="var(--kb-coral)" />
              </div>
              <div className="kpi-value" style={{ fontSize: 21 }} title={summary.topTeam || '--'}>
                {summary.topTeam || 'No Data'}
              </div>
              <div className="kpi-sub">
                {summary.topTeamMonthFormatted || '0h 0m'} ({formatHrs(summary.topTeamMonthHours)}) across {summary.teamCount || 0} team(s)
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span>Avg Day Timing</span>
                <Clock size={16} color="var(--kb-success)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--kb-success)' }}>
                {summary.monthAvgMemberPerDayFormatted || '0h 0m'}
              </div>
              <div className="kpi-sub">
                {formatHrs(summary.monthAvgMemberHoursPerDay)} / worked day per employee
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span>Avg Week Timing</span>
                <TrendingUp size={16} color="var(--kb-cocoa)" />
              </div>
              <div className="kpi-value" style={{ color: 'var(--kb-cocoa)' }}>
                {summary.monthAvgMemberPerWeekFormatted || '0h 0m'}
              </div>
              <div className="kpi-sub">
                {formatHrs(summary.monthAvgMemberHoursPerWeek)} / active week per employee
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span>Month Timing ({selectedMonthName})</span>
                <CalendarDays size={16} color="var(--kb-strawberry)" />
              </div>
              <div className="kpi-value">{summary.monthTotalFormatted || '0h 0m'}</div>
              <div className="kpi-sub">
                {formatHrs(summary.monthTotalHours)} total • {formatHrs(summary.monthAvgHoursPerMember)} / member
              </div>
            </div>
          </div>

          {/* Section 1: Team Working Hours & Monthly Timing Breakdown */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title card-title-ruled">
                  <Users size={16} color="var(--kb-strawberry)" />
                  Team-Wise Working Timing ({selectedMonthName} {yearFilter})
                </h2>
                <div style={{ marginTop: 6, fontSize: 12, color: 'var(--kb-text-muted)' }}>
                  Fresh monthly cycle ({period.monthStart || '--'} to {period.monthEnd || '--'}). Click any team to filter employees below.
                </div>
              </div>
              <button
                type="button"
                onClick={loadAnalytics}
                disabled={analyticsLoading}
                className="btn btn-secondary btn-sm"
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>

            <div className="card-body">
              {teams.length > 0 && (
                <div className="analytics-bar-grid">
                  {teams.map((t) => {
                    const pctWidth = Math.max(
                      4,
                      Math.round((Number(t.monthTotalHours || 0) / maxTeamMonthHours) * 100)
                    );
                    return (
                      <div key={t.team} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600 }}>
                          <span style={{ color: 'var(--kb-cocoa)' }}>
                            {t.team}{' '}
                            <span style={{ color: 'var(--kb-text-muted)', fontWeight: 500 }}>
                              ({t.headcount})
                            </span>
                          </span>
                          <span style={{ color: 'var(--kb-strawberry)', whiteSpace: 'nowrap' }}>
                            {t.monthTotalFormatted || formatHrs(t.monthTotalHours)}
                          </span>
                        </div>
                        <div style={{ height: 9, width: '100%', borderRadius: 999, background: 'var(--kb-cream-deep)', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${pctWidth}%`,
                              height: '100%',
                              borderRadius: 999,
                              background: 'var(--kb-strawberry)',
                            }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                          <span>Avg Day: {t.monthAvgMemberPerDayFormatted || formatHrs(t.monthAvgMemberHoursPerDay)}</span>
                          <span>Avg Week: {t.monthAvgMemberPerWeekFormatted || formatHrs(t.monthAvgMemberHoursPerWeek)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Desktop 5-Column Team Table */}
              <div className="analytics-desktop-only table-wrap">
                <table className="analytics-table">
                  <thead>
                    <tr>
                      <th>Team</th>
                      <th>Avg Day Timing</th>
                      <th>Avg Week Timing</th>
                      <th>Month Timing</th>
                      <th>Attendance Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analyticsLoading && !teams.length ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                          Calculating team timing...
                        </td>
                      </tr>
                    ) : teams.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                          No team timing data found for {selectedMonthName} {yearFilter}.
                        </td>
                      </tr>
                    ) : (
                      teams.map((t) => {
                        const isSelected = departmentFilter === t.team;
                        return (
                          <tr
                            key={t.team}
                            onClick={() => setDepartmentFilter(isSelected ? '' : t.team)}
                            className={isSelected ? 'row-selected' : ''}
                            style={{ cursor: 'pointer' }}
                          >
                            <td>
                              <div style={{ fontWeight: 700, color: 'var(--kb-cocoa)' }}>
                                {t.team}
                                {isSelected && (
                                  <span
                                    style={{
                                      marginLeft: 6,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      fontSize: 10,
                                      fontWeight: 700,
                                      background: 'var(--kb-strawberry)',
                                      color: '#fff',
                                    }}
                                  >
                                    Filtered
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                {t.headcount} member(s)
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 700 }}>
                                {t.monthAvgMemberPerDayFormatted || formatHrs(t.monthAvgMemberHoursPerDay)}{' '}
                                <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  ({formatHrs(t.monthAvgMemberHoursPerDay)} / emp)
                                </span>
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                Team {formatHrs(t.monthTeamAvgHoursPerDay)} / active day
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 700 }}>
                                {t.monthAvgMemberPerWeekFormatted || formatHrs(t.monthAvgMemberHoursPerWeek)}{' '}
                                <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  ({formatHrs(t.monthAvgMemberHoursPerWeek)} / emp)
                                </span>
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                Team {formatHrs(t.monthTeamAvgHoursPerWeek)} / week
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 800, color: 'var(--kb-strawberry)' }}>
                                {t.monthTotalFormatted || formatHrs(t.monthTotalHours)}{' '}
                                <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  ({formatHrs(t.monthTotalHours)})
                                </span>
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                Avg {formatHrs(t.monthAvgHoursPerMember)} / member
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--kb-cocoa)' }}>
                                {t.monthWorkedEmployeeDays} emp-day(s) worked
                              </div>
                              <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                {t.monthLateDays} late • {t.monthMissingPunches} missing punch
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Team Cards */}
              <div className="analytics-mobile-only">
                {teams.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 16, fontSize: 13, color: 'var(--kb-text-muted)' }}>
                    {analyticsLoading ? 'Calculating team timing...' : `No team timing data found for ${selectedMonthName} ${yearFilter}.`}
                  </div>
                ) : (
                  teams.map((t) => {
                    const isSelected = departmentFilter === t.team;
                    return (
                      <div
                        key={t.team}
                        onClick={() => setDepartmentFilter(isSelected ? '' : t.team)}
                        style={{
                          padding: 14,
                          borderRadius: 10,
                          border: isSelected ? '1.5px solid var(--kb-strawberry)' : '1px solid var(--kb-sand)',
                          background: isSelected ? 'var(--kb-strawberry-tint)' : 'var(--kb-cream)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--kb-cocoa)' }}>{t.team}</div>
                            <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                              {t.headcount} members • {t.monthWorkedEmployeeDays} worked emp-days
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Avg Day</div>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t.monthAvgMemberPerDayFormatted || formatHrs(t.monthAvgMemberHoursPerDay)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>{formatHrs(t.monthAvgMemberHoursPerDay)}/emp</div>
                          </div>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Avg Week</div>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t.monthAvgMemberPerWeekFormatted || formatHrs(t.monthAvgMemberHoursPerWeek)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>{formatHrs(t.monthAvgMemberHoursPerWeek)}/wk</div>
                          </div>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Month Total</div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--kb-strawberry)' }}>{t.monthTotalFormatted || formatHrs(t.monthTotalHours)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>{t.monthLateDays} late • {t.monthMissingPunches} miss</div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Employee-Wise Avg Day, Avg Week & Month Timing */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title card-title-ruled">
                  <Clock size={16} color="var(--kb-strawberry)" />
                  Employee-Wise Timing ({selectedMonthName} {yearFilter})
                </h2>
                <div style={{ marginTop: 6, fontSize: 12, color: 'var(--kb-text-muted)' }}>
                  Showing {employees.length} employee(s){departmentFilter ? ` in ${departmentFilter}` : ''}. Click any employee to view week-by-week totals for {selectedMonthName}.
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {departmentFilter && (
                  <button
                    type="button"
                    onClick={() => setDepartmentFilter('')}
                    className="btn btn-sm"
                    style={{
                      background: 'var(--kb-strawberry-tint)',
                      color: 'var(--kb-strawberry)',
                      border: '1px solid var(--kb-danger-border)',
                    }}
                  >
                    Clear Filter: {departmentFilter}
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleExpandAllWeeks}
                  className="btn btn-secondary btn-sm"
                >
                  {expandAllWeeks ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  {expandAllWeeks ? 'Hide Monthly Weeks' : 'Show Monthly Weeks'}
                </button>
              </div>
            </div>

            <div className="card-body">
              {/* Desktop 5-Column Employee Table + Expandable Month Week-by-Week Breakdown */}
              <div className="analytics-desktop-only table-wrap">
                <table className="analytics-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Team</th>
                      <th>Avg Day Timing</th>
                      <th>Avg Week Timing</th>
                      <th>Month Timing &amp; Discipline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analyticsLoading && !employees.length ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                          Loading employee timing...
                        </td>
                      </tr>
                    ) : employees.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                          No employee records match your filter for {selectedMonthName} {yearFilter}.
                        </td>
                      </tr>
                    ) : (
                      employees.map((emp) => {
                        const expanded = isEmployeeExpanded(emp.employeeId);
                        const weeks = emp.monthWeeklyBreakdown || [];
                        return (
                          <React.Fragment key={emp.employeeId}>
                            <tr
                              onClick={() => toggleEmployeeWeek(emp.employeeId)}
                              style={{ cursor: 'pointer' }}
                            >
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--kb-cocoa)' }}>
                                  {expanded ? <ChevronUp size={14} color="var(--kb-strawberry)" /> : <ChevronDown size={14} color="var(--kb-umber)" />}
                                  {emp.employeeName}
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)', paddingLeft: 20 }}>
                                  {emp.employeeId} {emp.designation ? `• ${emp.designation}` : ''}
                                </div>
                              </td>
                              <td>
                                <span className="pill">{emp.department}</span>
                              </td>
                              <td>
                                <div style={{ fontWeight: 700 }}>
                                  {emp.monthAvgDailyFormatted || formatHrs(emp.monthAvgHoursPerDay)}{' '}
                                  <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                    ({formatHrs(emp.monthAvgHoursPerDay)} / day)
                                  </span>
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  Avg IN {emp.avgFirstInDisplay || '--'} • OUT {emp.avgLastOutDisplay || '--'}
                                </div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 700 }}>
                                  {emp.monthAvgWeeklyFormatted || formatHrs(emp.monthAvgHoursPerWeek)}{' '}
                                  <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                    ({formatHrs(emp.monthAvgHoursPerWeek)} / wk)
                                  </span>
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  Across {emp.monthActiveWeeks} active week(s)
                                </div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 800, color: 'var(--kb-strawberry)' }}>
                                  {emp.monthTotalFormatted || formatHrs(emp.monthTotalHours)}{' '}
                                  <span style={{ fontWeight: 500, fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                    ({formatHrs(emp.monthTotalHours)} • {emp.monthWorkedDays}d)
                                  </span>
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                                  {emp.monthLateDays} late • {emp.monthMissingPunches} missing punch
                                </div>
                              </td>
                            </tr>
                            {expanded && (
                              <tr>
                                <td colSpan={5} style={{ background: 'var(--kb-cream)', padding: '10px 14px' }}>
                                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--kb-text-muted)', marginBottom: 8 }}>
                                    Weekly Breakdown in {selectedMonthName} {yearFilter}
                                  </div>
                                  {weeks.length === 0 ? (
                                    <div style={{ fontSize: 12, color: 'var(--kb-text-muted)' }}>
                                      No punches recorded in {selectedMonthName} {yearFilter}.
                                    </div>
                                  ) : (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                                      {weeks.map((w) => (
                                        <div
                                          key={w.weekStart}
                                          style={{
                                            padding: '8px 10px',
                                            borderRadius: 8,
                                            background: 'var(--kb-white)',
                                            border: '1px solid var(--kb-sand)',
                                          }}
                                        >
                                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--kb-cocoa)' }}>
                                            Week {w.weekNumber}: {w.label}
                                          </div>
                                          <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--kb-strawberry)', marginTop: 2 }}>
                                            {w.totalFormatted}{' '}
                                            <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--kb-text-muted)' }}>
                                              ({formatHrs(w.totalHours)})
                                            </span>
                                          </div>
                                          <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                                            {w.workedDays}d • Avg {w.avgDailyFormatted}/day
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Employee Cards */}
              <div className="analytics-mobile-only">
                {employees.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 16, fontSize: 13, color: 'var(--kb-text-muted)' }}>
                    {analyticsLoading ? 'Loading employee timing...' : `No employee records found for ${selectedMonthName} ${yearFilter}.`}
                  </div>
                ) : (
                  employees.map((emp) => {
                    const expanded = isEmployeeExpanded(emp.employeeId);
                    const weeks = emp.monthWeeklyBreakdown || [];
                    return (
                      <div
                        key={emp.employeeId}
                        style={{
                          padding: 14,
                          borderRadius: 10,
                          border: '1px solid var(--kb-sand)',
                          background: 'var(--kb-cream)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 10 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--kb-cocoa)' }}>
                              {emp.employeeName}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                              {emp.employeeId} • {emp.department} {emp.designation ? `• ${emp.designation}` : ''}
                            </div>
                          </div>
                          <span className="pill" style={{ fontSize: 11 }}>
                            {emp.monthWorkedDays}d worked
                          </span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginBottom: 10 }}>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Avg Day</div>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{emp.monthAvgDailyFormatted || formatHrs(emp.monthAvgHoursPerDay)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>IN {emp.avgFirstInDisplay || '--'}</div>
                          </div>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Avg Week</div>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{emp.monthAvgWeeklyFormatted || formatHrs(emp.monthAvgHoursPerWeek)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>{emp.monthActiveWeeks} wk(s)</div>
                          </div>
                          <div style={{ background: 'var(--kb-white)', padding: 8, borderRadius: 8, border: '1px solid var(--kb-sand)' }}>
                            <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>Month Total</div>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--kb-strawberry)' }}>{emp.monthTotalFormatted || formatHrs(emp.monthTotalHours)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>{emp.monthLateDays} late • {emp.monthMissingPunches} miss</div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleEmployeeWeek(emp.employeeId)}
                          className="btn btn-secondary btn-sm"
                          style={{ width: '100%', justifyContent: 'center' }}
                        >
                          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          {expanded ? `Hide ${selectedMonthName} Weeks` : `View ${selectedMonthName} Weeks`}
                        </button>

                        {expanded && (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 10 }}>
                            {weeks.length === 0 ? (
                              <div style={{ gridColumn: 'span 2', fontSize: 12, color: 'var(--kb-text-muted)', textAlign: 'center', padding: 8 }}>
                                No punches recorded in {selectedMonthName}.
                              </div>
                            ) : (
                              weeks.map((w) => (
                                <div
                                  key={w.weekStart}
                                  style={{
                                    padding: 8,
                                    borderRadius: 8,
                                    background: 'var(--kb-white)',
                                    border: '1px solid var(--kb-sand)',
                                  }}
                                >
                                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--kb-cocoa)' }}>
                                    Wk {w.weekNumber}: {w.label}
                                  </div>
                                  <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--kb-strawberry)' }}>
                                    {w.totalFormatted}
                                  </div>
                                  <div style={{ fontSize: 10.5, color: 'var(--kb-text-muted)' }}>
                                    {w.workedDays}d • Avg {w.avgDailyFormatted}/d
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Standard Tabular Reports View */
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title card-title-ruled">
                {REPORT_TYPES.find((r) => r.id === reportType)?.label || reportType}
              </h2>
              <div style={{ marginTop: 6, fontSize: 12, color: 'var(--kb-text-muted)' }}>
                {rows.length} record(s) found.
              </div>
            </div>
            <button
              type="button"
              onClick={loadStandardReport}
              disabled={reportLoading}
              className="btn btn-secondary btn-sm"
            >
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>

          <div className="card-body">
            {reportError && (
              <div
                style={{
                  marginBottom: 14,
                  borderRadius: 10,
                  padding: '12px 16px',
                  background: 'var(--kb-danger-soft)',
                  color: 'var(--kb-danger)',
                  border: '1px solid var(--kb-danger-border)',
                  fontSize: 13.5,
                  fontWeight: 600,
                }}
              >
                {reportError}
              </div>
            )}

            <div className="table-wrap">
              <table className="analytics-table">
                <thead>
                  <tr>
                    {standardHeaders.length ? (
                      standardHeaders.map((h) => <th key={h}>{h}</th>)
                    ) : (
                      <th>Report Data</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {reportLoading ? (
                    <tr>
                      <td colSpan={Math.max(1, standardHeaders.length)} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                        Loading report...
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={Math.max(1, standardHeaders.length)} style={{ textAlign: 'center', padding: 24, color: 'var(--kb-text-muted)' }}>
                        No rows returned for this report and filter selection.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row, idx) => (
                      <tr key={idx}>
                        {standardHeaders.map((h) => {
                          const val = row[h];
                          const display =
                            val === null || val === undefined
                              ? ''
                              : typeof val === 'object'
                              ? JSON.stringify(val)
                              : String(val);
                          return <td key={h}>{display}</td>;
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
