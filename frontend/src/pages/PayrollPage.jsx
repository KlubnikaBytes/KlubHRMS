import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Eye, FileDown, Loader2, Mail, MailCheck, Pencil, Plus, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';

const MONTH_OPTIONS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const EARNING_FIELDS = [
  { key: 'basicSalary', label: 'Basic Salary' },
  { key: 'hra', label: 'HRA' },
  { key: 'conveyanceAllowance', label: 'Conveyance Allowance' },
  { key: 'specialAllowance', label: 'Special Allowance' },
  { key: 'performanceIncentive', label: 'Performance Incentive' },
  { key: 'overtimePay', label: 'Overtime Pay' },
  { key: 'otherEarnings', label: 'Other Earnings' },
];

const DEDUCTION_FIELDS = [
  { key: 'professionalTax', label: 'Professional Tax' },
  { key: 'providentFund', label: 'Provident Fund (PF)' },
  { key: 'tds', label: 'TDS' },
  { key: 'otherDeductions', label: 'Other Deductions' },
];

function formatInr(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getMonthWeekdaysSummary(year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!y || !m || m < 1 || m > 12) return { daysInMonth: 30, weekendDays: 8, payableDays: 22 };
  const daysInMonth = new Date(y, m, 0).getDate();
  let weekendDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(y, m - 1, d).getDay();
    if (dow === 0 || dow === 6) weekendDays += 1;
  }
  return {
    daysInMonth,
    weekendDays,
    payableDays: Math.max(0, daysInMonth - weekendDays),
  };
}

export default function PayrollPage() {
  const { role, isHrOrManagement } = useAuth();
  const canEditPayroll = isHrOrManagement;
  const isHrOnly = role === 'hr';
  const { addToast } = useToast();

  const [tab, setTab] = useState('payslips');
  const [payslips, setPayslips] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [genOpen, setGenOpen] = useState(false);
  const [editingSlip, setEditingSlip] = useState(null);
  const [savingGen, setSavingGen] = useState(false);
  const [salOpen, setSalOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [previewPdf, setPreviewPdf] = useState(null);
  const [emailingSlipId, setEmailingSlipId] = useState(null);
  const [sentEmailSlips, setSentEmailSlips] = useState({});
  const [deletingSlipId, setDeletingSlipId] = useState(null);
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const [yearInput, setYearInput] = useState(() => String(new Date().getFullYear()));
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [slipSearch, setSlipSearch] = useState('');

  const updateCalendarYear = (nextYear) => {
    const clamped = Math.min(2100, Math.max(2000, Number(nextYear) || new Date().getFullYear()));
    setCalendarYear(clamped);
    setYearInput(String(clamped));
  };

  const [genForm, setGenForm] = useState(() => {
    const now = new Date();
    const m = now.getMonth() + 1;
    const y = now.getFullYear();
    const wd = getMonthWeekdaysSummary(y, m);
    return {
      employeeId: '',
      month: m,
      year: y,
      payableDays: wd.payableDays,
      leavesTaken: 0,
      lopDays: 0,
      paymentDate: now.toISOString().slice(0, 10),
      notes: '',
      workLocation: 'Office',
      bankName: '',
      accountNumber: '',
      panNumber: '',
      pfNumber: '',
      uanNumber: '',
      saveProfileDefaults: true,
      basicSalary: 0,
      hra: 0,
      conveyanceAllowance: 0,
      specialAllowance: 0,
      performanceIncentive: 0,
      overtimePay: 0,
      otherEarnings: 0,
      professionalTax: 0,
      providentFund: 0,
      tds: 0,
      otherDeductions: 0,
      allowRevision: false,
      autoDownloadPdf: true,
    };
  });
  const [attMetricsInfo, setAttMetricsInfo] = useState(null);
  const [loadingAttMetrics, setLoadingAttMetrics] = useState(false);

  const [salForm, setSalForm] = useState({});

  const loadData = useCallback(async () => {
    try {
      const slipRes = await api.listPayslips();
      setPayslips(slipRes.data || []);
      if (isHrOrManagement) {
        const profRes = await api.listSalaryProfiles();
        setProfiles(profRes.data || []);
      }
    } catch (err) {
      addToast({ variant: 'error', title: 'Payroll Load Error', message: err.message });
    }
  }, [isHrOrManagement, addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return () => {
      if (previewPdf?.url) {
        URL.revokeObjectURL(previewPdf.url);
      }
    };
  }, [previewPdf]);

  useEffect(() => {
    if (!genOpen || !genForm.employeeId || !genForm.month || !genForm.year) return;
    let cancelled = false;
    if (!editingSlip) {
      const wd = getMonthWeekdaysSummary(genForm.year, genForm.month);
      setGenForm((prev) => ({
        ...prev,
        payableDays: wd.payableDays,
      }));
    }
    setLoadingAttMetrics(true);
    api
      .getPayrollAttendanceMetrics({
        employeeId: genForm.employeeId,
        month: genForm.month,
        year: genForm.year,
      })
      .then((res) => {
        if (cancelled || !res?.data) return;
        const m = res.data;
        setAttMetricsInfo(m);
        if (!editingSlip) {
          setGenForm((prev) => ({
            ...prev,
            payableDays: m.payableDays,
            leavesTaken: m.leavesTaken,
          }));
        }
      })
      .catch(() => {
        if (!cancelled) setAttMetricsInfo(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingAttMetrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [genOpen, editingSlip, genForm.employeeId, genForm.month, genForm.year]);

  const manageableProfiles = useMemo(
    () => profiles.filter((p) => p.canManagePayroll !== false),
    [profiles]
  );

  const monthStats = useMemo(() => {
    return MONTH_OPTIONS.map((fullLabel, idx) => {
      const mNum = idx + 1;
      const monthSlips = payslips.filter(
        (s) => Number(s.year) === Number(calendarYear) && Number(s.month) === mNum
      );
      const totalNet = monthSlips.reduce((acc, s) => acc + Number(s.netSalary || 0), 0);
      const emailedCount = monthSlips.filter((s) => s.emailStatus === 'SENT').length;
      const wd = getMonthWeekdaysSummary(calendarYear, mNum);
      return {
        monthNum: mNum,
        shortLabel: fullLabel.slice(0, 3),
        fullLabel,
        count: monthSlips.length,
        totalNet,
        emailedCount,
        payableWeekdays: wd.payableDays,
      };
    });
  }, [payslips, calendarYear]);

  const filteredPayslips = useMemo(() => {
    const q = slipSearch.trim().toLowerCase();
    return payslips.filter((s) => {
      if (Number(s.year) !== Number(calendarYear)) return false;
      if (selectedMonth !== 'ALL' && Number(s.month) !== Number(selectedMonth)) return false;
      if (q) {
        const hay = `${s.employeeName || ''} ${s.employeeId || ''} ${s.payslipNumber || ''} ${s.designation || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payslips, calendarYear, selectedMonth, slipSearch]);

  const periodSummary = useMemo(() => {
    return filteredPayslips.reduce(
      (acc, s) => {
        acc.count += 1;
        acc.gross += Number(s.grossSalary || 0);
        acc.reimb += Number(s.reimbursementTotal || 0);
        acc.ded += Number(s.totalDeductions || 0);
        acc.net += Number(s.netSalary || 0);
        if (s.emailStatus === 'SENT') acc.emailed += 1;
        return acc;
      },
      { count: 0, gross: 0, reimb: 0, ded: 0, net: 0, emailed: 0 }
    );
  }, [filteredPayslips]);

  const liveTotals = useMemo(() => {
    const gross = EARNING_FIELDS.reduce((acc, f) => acc + Math.max(0, Number(genForm[f.key] || 0)), 0);
    const ded = DEDUCTION_FIELDS.reduce((acc, f) => acc + Math.max(0, Number(genForm[f.key] || 0)), 0);
    return { gross, ded, net: Math.max(0, gross - ded) };
  }, [genForm]);

  const handleSelectEmployeeForPayslip = (empId) => {
    const emp = manageableProfiles.find((p) => p.employeeId === empId);
    const s = emp?.salaryProfile || {};
    setGenForm((p) => ({
      ...p,
      employeeId: empId,
      workLocation: emp?.workLocation || 'Office',
      bankName: s.bankName || '',
      accountNumber: s.accountNumber || s.accountNumberLast4 || '',
      panNumber: s.panNumber || '',
      pfNumber: s.pfNumber || '',
      uanNumber: s.uanNumber || '',
      basicSalary: s.basicSalary || 0,
      hra: s.hra || 0,
      conveyanceAllowance: s.conveyanceAllowance || 0,
      specialAllowance: s.specialAllowance || 0,
      performanceIncentive: s.performanceIncentive || 0,
      overtimePay: s.overtimePay || 0,
      otherEarnings: s.otherEarnings || 0,
      professionalTax: s.professionalTax || 0,
      providentFund: s.providentFund || 0,
      tds: s.tds || 0,
      otherDeductions: s.otherDeductions || 0,
    }));
  };

  const triggerPdfDownload = async (payslipNumber) => {
    const rawBlob = await api.getPayslipPdfBlob(payslipNumber, true);
    const pdfBlob = new Blob([rawBlob], { type: 'application/pdf' });
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payslipNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadPdf = async (slip) => {
    try {
      await triggerPdfDownload(slip.payslipNumber);
    } catch (err) {
      addToast({ variant: 'error', title: 'Download Failed', message: err.message });
    }
  };

  const handlePreviewPdf = async (slip) => {
    try {
      const rawBlob = await api.getPayslipPdfBlob(slip.payslipNumber, false);
      const pdfBlob = new Blob([rawBlob], { type: 'application/pdf' });
      const url = URL.createObjectURL(pdfBlob);
      setPreviewPdf((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { slip, url };
      });
    } catch (err) {
      addToast({ variant: 'error', title: 'PDF Preview Error', message: err.message });
    }
  };

  const handleGeneratePayslip = async (e) => {
    e.preventDefault();
    if (!genForm.employeeId) return;
    setSavingGen(true);
    try {
      const payload = {
        employeeId: genForm.employeeId,
        month: Number(genForm.month),
        year: Number(genForm.year),
        payableDays: Number(genForm.payableDays),
        leavesTaken: Number(genForm.leavesTaken),
        lopDays: Number(genForm.lopDays),
        paymentDate: genForm.paymentDate || new Date().toISOString(),
        notes: genForm.notes,
        allowRevision: genForm.allowRevision,
        saveProfileDefaults: genForm.saveProfileDefaults,
        employeeDetails: {
          workLocation: genForm.workLocation,
          bankName: genForm.bankName,
          accountNumber: genForm.accountNumber,
          panNumber: genForm.panNumber,
          pfNumber: genForm.pfNumber,
          uanNumber: genForm.uanNumber,
        },
        earnings: {
          basicSalary: Number(genForm.basicSalary),
          hra: Number(genForm.hra),
          conveyanceAllowance: Number(genForm.conveyanceAllowance),
          specialAllowance: Number(genForm.specialAllowance),
          performanceIncentive: Number(genForm.performanceIncentive),
          overtimePay: Number(genForm.overtimePay),
          otherEarnings: Number(genForm.otherEarnings),
        },
        deductions: {
          professionalTax: Number(genForm.professionalTax),
          providentFund: Number(genForm.providentFund),
          tds: Number(genForm.tds),
          otherDeductions: Number(genForm.otherDeductions),
        },
      };

      const res = editingSlip
        ? await api.updatePayslip(editingSlip.payslipNumber, payload)
        : await api.generatePayslip(payload);
      const savedSlip = res?.data;
      addToast({
        variant: 'live',
        title: editingSlip ? 'Payslip Updated' : 'Payslip Saved',
        message: `${savedSlip?.payslipNumber || 'Payslip'} ${editingSlip ? 'updated and PDF regenerated.' : 'generated as PDF.'}`,
      });
      setGenOpen(false);
      setEditingSlip(null);
      await loadData();
      if (genForm.autoDownloadPdf && savedSlip?.payslipNumber) {
        await triggerPdfDownload(savedSlip.payslipNumber);
      }
    } catch (err) {
      addToast({ variant: 'error', title: editingSlip ? 'Update Failed' : 'Generation Failed', message: err.message });
    } finally {
      setSavingGen(false);
    }
  };

  const openEditPayslip = (slip) => {
    const emp = profiles.find((p) => p.employeeId === slip.employeeId);
    const sp = emp?.salaryProfile || {};
    const er = slip.earnings || {};
    const ded = slip.deductions || {};
    setEditingSlip(slip);
    setGenForm((p) => ({
      ...p,
      employeeId: slip.employeeId,
      month: Number(slip.month),
      year: Number(slip.year),
      payableDays: slip.payableDays ?? 23,
      leavesTaken: slip.leavesTaken ?? 0,
      lopDays: slip.lopDays ?? 0,
      paymentDate: slip.paymentDate
        ? new Date(slip.paymentDate).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      notes: slip.notes || '',
      workLocation: slip.workLocation || emp?.workLocation || 'Office',
      bankName: slip.bankName || sp.bankName || '',
      accountNumber: slip.accountNumber || sp.accountNumber || slip.accountNumberLast4 || sp.accountNumberLast4 || '',
      panNumber: slip.panNumber || sp.panNumber || '',
      pfNumber: slip.pfNumber || sp.pfNumber || '',
      uanNumber: slip.uanNumber || sp.uanNumber || '',
      basicSalary: er.basicSalary ?? 0,
      hra: er.hra ?? 0,
      conveyanceAllowance: er.conveyanceAllowance ?? 0,
      specialAllowance: er.specialAllowance ?? 0,
      performanceIncentive: er.performanceIncentive ?? 0,
      overtimePay: er.overtimePay ?? 0,
      otherEarnings: er.otherEarnings ?? 0,
      professionalTax: ded.professionalTax ?? 0,
      providentFund: ded.providentFund ?? 0,
      tds: ded.tds ?? 0,
      otherDeductions: ded.otherDeductions ?? 0,
      allowRevision: false,
      saveProfileDefaults: true,
      autoDownloadPdf: false,
    }));
    setGenOpen(true);
  };

  const handleEmailPayslip = async (slip) => {
    const key = slip.payslipNumber;
    setEmailingSlipId(key);
    try {
      const res = await api.emailPayslip(key);
      const emailRes = res.data?.emailResult;
      if (emailRes?.sent) {
        setSentEmailSlips((prev) => ({ ...prev, [key]: true }));
        addToast({ variant: 'live', title: 'Payslip Emailed', message: `Sent to ${slip.officialEmail || 'employee'}.` });
      } else {
        setSentEmailSlips((prev) => ({ ...prev, [key]: false }));
        addToast({ variant: 'error', title: 'Email Not Sent', message: emailRes?.error || 'SMTP error' });
      }
      await loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Email Error', message: err.message });
    } finally {
      setEmailingSlipId((prev) => (prev === key ? null : prev));
    }
  };

  const handleDeletePayslip = async (slip) => {
    const key = slip.payslipNumber;
    if (!window.confirm(`Delete payslip ${key} for ${slip.employeeName}? This will remove the saved PDF and payroll entry.`)) {
      return;
    }
    setDeletingSlipId(key);
    try {
      await api.deletePayslip(key);
      if (previewPdf?.slip?.payslipNumber === key) {
        if (previewPdf.url) URL.revokeObjectURL(previewPdf.url);
        setPreviewPdf(null);
      }
      addToast({ variant: 'info', title: 'Payslip Deleted', message: `${key} was permanently removed.` });
      await loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Delete Failed', message: err.message });
    } finally {
      setDeletingSlipId((prev) => (prev === key ? null : prev));
    }
  };

  const openSalaryEditor = (emp) => {
    const s = emp.salaryProfile || {};
    setSelectedEmp(emp);
    setSalForm({
      ...s,
      workLocation: emp.workLocation || 'Office',
      accountNumber: s.accountNumber || s.accountNumberLast4 || '',
      pfNumber: s.pfNumber || '',
    });
    setSalOpen(true);
  };

  const handleSaveSalaryProfile = async (e) => {
    e.preventDefault();
    try {
      await api.updateSalaryProfile(selectedEmp.employeeId, salForm);
      addToast({ variant: 'live', title: 'Salary Updated', message: `Saved structure for ${selectedEmp.employeeName}.` });
      setSalOpen(false);
      loadData();
    } catch (err) {
      addToast({ variant: 'error', title: 'Error', message: err.message });
    }
  };

  return (
    <div>
      {isHrOnly && (
        <div className="banner banner-info" style={{ marginBottom: 14 }}>
          <ShieldCheck size={16} />
          <span>HR Payroll Access: You can create, view, email, and download payslips for yourself and staff members (CEO and Manager payslips are restricted to management).</span>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div className="tabs-bar" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
          <button type="button" className={`tab-btn ${tab === 'payslips' ? 'active' : ''}`} onClick={() => setTab('payslips')}>
            {isHrOrManagement ? 'Generated Payslips' : 'My Payslips'}
          </button>
          {isHrOrManagement && (
            <button type="button" className={`tab-btn ${tab === 'profiles' ? 'active' : ''}`} onClick={() => setTab('profiles')}>
              Salary Profiles
            </button>
          )}
        </div>
        {canEditPayroll && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={manageableProfiles.length === 0}
            onClick={() => {
              setEditingSlip(null);
              if (manageableProfiles[0]) handleSelectEmployeeForPayslip(manageableProfiles[0].employeeId);
              if (selectedMonth !== 'ALL') {
                setGenForm((p) => ({ ...p, month: Number(selectedMonth), year: Number(calendarYear) }));
              } else {
                setGenForm((p) => ({ ...p, year: Number(calendarYear) }));
              }
              setGenOpen(true);
            }}
          >
            <Plus size={14} /> Generate Payslip
          </button>
        )}
      </div>

      {tab === 'payslips' && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Calendar size={16} color="var(--kb-strawberry)" />
                <h3 className="card-title" style={{ margin: 0 }}>
                  Month-Wise Payroll Calendar ({calendarYear})
                </h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => updateCalendarYear(calendarYear - 1)}
                  title="Previous Year"
                  aria-label="Previous Year"
                  style={{ width: 30, height: 30, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <ChevronLeft size={15} />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  aria-label="Calendar Year"
                  title="Type year (e.g. 2026)"
                  className="input"
                  value={yearInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                    setYearInput(digits);
                    if (digits.length === 4) {
                      const num = Number(digits);
                      if (num >= 2000 && num <= 2100) {
                        setCalendarYear(num);
                      }
                    }
                  }}
                  onBlur={() => {
                    const num = Number(yearInput);
                    if (num >= 2000 && num <= 2100) {
                      updateCalendarYear(num);
                    } else {
                      setYearInput(String(calendarYear));
                    }
                  }}
                  style={{
                    width: 68,
                    height: 30,
                    padding: '2px 8px',
                    fontWeight: 700,
                    fontSize: 14,
                    color: 'var(--kb-cocoa)',
                    textAlign: 'center',
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => updateCalendarYear(calendarYear + 1)}
                  title="Next Year"
                  aria-label="Next Year"
                  style={{ width: 30, height: 30, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${selectedMonth === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setSelectedMonth('ALL')}
                >
                  All {calendarYear}
                </button>
              </div>
            </div>

            <div className="card-body">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(142px, 1fr))',
                  gap: 10,
                }}
              >
                {monthStats.map((ms) => {
                  const isSelected = Number(selectedMonth) === ms.monthNum;
                  const now = new Date();
                  const isCurrentMonth =
                    calendarYear === now.getFullYear() && ms.monthNum === now.getMonth() + 1;
                  return (
                    <button
                      key={ms.monthNum}
                      type="button"
                      onClick={() =>
                        setSelectedMonth((prev) => (Number(prev) === ms.monthNum ? 'ALL' : ms.monthNum))
                      }
                      style={{
                        textAlign: 'left',
                        cursor: 'pointer',
                        borderRadius: 10,
                        padding: '10px 12px',
                        border: isSelected
                          ? '1.5px solid var(--kb-strawberry)'
                          : isCurrentMonth
                          ? '1px solid var(--kb-umber)'
                          : '1px solid var(--kb-sand)',
                        background: isSelected
                          ? 'var(--kb-strawberry-tint)'
                          : ms.count > 0
                          ? 'var(--kb-white)'
                          : 'var(--kb-cream)',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                        <span
                          style={{
                            fontWeight: 700,
                            fontSize: 13.5,
                            color: isSelected ? 'var(--kb-strawberry)' : 'var(--kb-cocoa)',
                          }}
                        >
                          {ms.shortLabel} {isCurrentMonth && !isSelected ? '•' : ''}
                        </span>
                        <span
                          className={`pill ${
                            ms.count > 0
                              ? ms.emailedCount === ms.count
                                ? 'pill-success'
                                : 'pill-info'
                              : 'pill-warning'
                          }`}
                          style={{ fontSize: 10.5, padding: '1px 6px' }}
                        >
                          {ms.count} {ms.count === 1 ? 'slip' : 'slips'}
                        </span>
                      </div>

                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 13.5,
                          color: ms.count > 0 ? 'var(--kb-cocoa)' : 'var(--kb-text-muted)',
                        }}
                      >
                        {ms.count > 0 ? formatInr(ms.totalNet) : 'No slips yet'}
                      </div>

                      <div style={{ fontSize: 11, color: 'var(--kb-text-muted)' }}>
                        {ms.count > 0
                          ? `${ms.emailedCount}/${ms.count} emailed • ${ms.payableWeekdays}d`
                          : `Workdays: ${ms.payableWeekdays}d`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 className="card-title" style={{ margin: 0 }}>
                  {selectedMonth === 'ALL'
                    ? `All Payslips (${calendarYear})`
                    : `${MONTH_OPTIONS[Number(selectedMonth) - 1]} ${calendarYear} Payslips`}
                </h3>
                <div style={{ fontSize: 12, color: 'var(--kb-text-muted)', marginTop: 3 }}>
                  {periodSummary.count} slip(s) • Gross: <strong>{formatInr(periodSummary.gross)}</strong> • Reimb:{' '}
                  <strong>{formatInr(periodSummary.reimb)}</strong> • Net Payout:{' '}
                  <strong style={{ color: 'var(--kb-cocoa)' }}>{formatInr(periodSummary.net)}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ width: 220, padding: '6px 10px', fontSize: 13 }}
                  placeholder="Search employee, ID, or slip #"
                  value={slipSearch}
                  onChange={(e) => setSlipSearch(e.target.value)}
                />
                {selectedMonth !== 'ALL' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedMonth('ALL')}
                  >
                    Show All {calendarYear}
                  </button>
                )}
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Payslip #</th><th>Employee</th><th>Period</th><th>Days / Leaves</th><th>Gross</th><th>Reimbursement</th><th>Deductions</th><th>Net Payable</th><th>Email Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {filteredPayslips.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="empty-state">
                        {selectedMonth === 'ALL'
                          ? `No payslips found for ${calendarYear}.`
                          : `No payslips generated for ${MONTH_OPTIONS[Number(selectedMonth) - 1]} ${calendarYear} yet.`}
                      </td>
                    </tr>
                  ) : (
                    filteredPayslips.map((s) => (
                    <tr key={s._id}>
                      <td><code>{s.payslipNumber}</code></td>
                      <td>
                        <strong>{s.employeeName}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>
                          {s.employeeId} {s.designation ? `• ${s.designation}` : ''}
                        </div>
                      </td>
                      <td>{MONTH_OPTIONS[(Number(s.month) || 1) - 1] || s.month} {s.year} (R{s.revision})</td>
                      <td style={{ fontSize: 12 }}>
                        <strong>{s.payableDays ?? 23}</strong> Payable
                        <div style={{ color: 'var(--kb-text-muted)' }}>
                          {s.leavesTaken ?? 0} Leaves • {s.lopDays ?? 0} LOP
                        </div>
                      </td>
                      <td>{formatInr(s.grossSalary)}</td>
                      <td>{Number(s.reimbursementTotal || 0) > 0 ? <strong style={{ color: 'var(--kb-warning)' }}>{formatInr(s.reimbursementTotal)}</strong> : '—'}</td>
                      <td>{formatInr(s.totalDeductions)}</td>
                      <td><strong>{formatInr(s.netSalary)}</strong></td>
                      <td><span className={`pill ${s.emailStatus === 'SENT' ? 'pill-success' : s.emailStatus === 'FAILED' ? 'pill-danger' : 'pill-warning'}`}>{s.emailStatus}</span></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handlePreviewPdf(s)}
                            title="Preview PDF"
                            aria-label="Preview PDF"
                            style={{ width: 32, height: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7 }}
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleDownloadPdf(s)}
                            title="Download PDF"
                            aria-label="Download PDF"
                            style={{ width: 32, height: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7 }}
                          >
                            <FileDown size={15} />
                          </button>
                          {canEditPayroll && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEditPayslip(s)}
                              title="Edit Payslip"
                              aria-label="Edit Payslip"
                              style={{ width: 32, height: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7 }}
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                          {canEditPayroll && (() => {
                            const isSending = emailingSlipId === s.payslipNumber;
                            const isSent = Boolean(sentEmailSlips[s.payslipNumber] || s.emailStatus === 'SENT');
                            return (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isSending}
                                onClick={() => handleEmailPayslip(s)}
                                title={isSent ? 'Email Sent (click to resend)' : 'Email Payslip PDF'}
                                aria-label={isSent ? 'Email Sent' : 'Email Payslip'}
                                style={{
                                  width: 32,
                                  height: 32,
                                  padding: 0,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderRadius: 7,
                                  ...(isSent && !isSending
                                    ? {
                                        background: 'var(--kb-success-soft)',
                                        borderColor: 'var(--kb-success-border)',
                                        color: 'var(--kb-success)',
                                      }
                                    : {}),
                                }}
                              >
                                {isSending ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : isSent ? (
                                  <MailCheck size={15} />
                                ) : (
                                  <Mail size={15} />
                                )}
                              </button>
                            );
                          })()}
                          {canEditPayroll && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={deletingSlipId === s.payslipNumber}
                              onClick={() => handleDeletePayslip(s)}
                              title="Delete Payslip"
                              aria-label="Delete Payslip"
                              style={{ width: 32, height: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7 }}
                            >
                              {deletingSlipId === s.payslipNumber ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Trash2 size={15} />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'profiles' && isHrOrManagement && (
        <div className="card">
          <div className="card-header"><h3 className="card-title">Employee Salary Profiles</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Department / Role</th><th>Basic</th><th>HRA</th><th>Allowances</th><th>Deductions</th>{canEditPayroll && <th>Action</th>}</tr></thead>
              <tbody>
                {manageableProfiles.map((emp) => {
                  const sp = emp.salaryProfile || {};
                  const allow =
                    Number(sp.conveyanceAllowance || 0) +
                    Number(sp.specialAllowance || 0) +
                    Number(sp.performanceIncentive || 0) +
                    Number(sp.overtimePay || 0) +
                    Number(sp.otherEarnings || 0);
                  const ded =
                    Number(sp.professionalTax || 0) +
                    Number(sp.providentFund || 0) +
                    Number(sp.tds || 0) +
                    Number(sp.otherDeductions || 0);
                  return (
                    <tr key={emp.employeeId}>
                      <td><strong>{emp.employeeName}</strong><div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{emp.employeeId}</div></td>
                      <td>
                        {emp.department}
                        <div style={{ fontSize: 11.5, color: 'var(--kb-text-muted)' }}>{emp.designation} ({emp.effectiveRole})</div>
                      </td>
                      <td>{formatInr(sp.basicSalary || 0)}</td>
                      <td>{formatInr(sp.hra || 0)}</td>
                      <td>{formatInr(allow)}</td>
                      <td>{formatInr(ded)}</td>
                      {canEditPayroll && (
                        <td>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openSalaryEditor(emp)}>
                            <Settings2 size={13} /> Configure
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={genOpen}
        onClose={() => {
          setGenOpen(false);
          setEditingSlip(null);
        }}
        title={editingSlip ? `Edit Payslip: ${editingSlip.payslipNumber}` : 'Generate Employee Payslip (PDF)'}
      >
        <form onSubmit={handleGeneratePayslip} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Employee *</label>
              <select
                className="select"
                required
                disabled={Boolean(editingSlip)}
                value={genForm.employeeId}
                onChange={(e) => handleSelectEmployeeForPayslip(e.target.value)}
              >
                {manageableProfiles.map((p) => (
                  <option key={p.employeeId} value={p.employeeId}>
                    {p.employeeName} ({p.employeeId} - {p.designation})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Salary Month &amp; Year *</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select className="select" disabled={Boolean(editingSlip)} value={genForm.month} onChange={(e) => setGenForm((p) => ({ ...p, month: Number(e.target.value) }))}>
                  {MONTH_OPTIONS.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>{mName}</option>
                  ))}
                </select>
                <input className="input" disabled={Boolean(editingSlip)} style={{ width: 92 }} type="number" min={2020} max={2100} value={genForm.year} onChange={(e) => setGenForm((p) => ({ ...p, year: Number(e.target.value) }))} />
              </div>
            </div>
            <div className="form-field">
              <label>Payable Days (Month − Sat/Sun)</label>
              <input className="input" type="number" min={0} max={31} step="0.5" value={genForm.payableDays} onChange={(e) => setGenForm((p) => ({ ...p, payableDays: e.target.value }))} />
              <div style={{ fontSize: 11, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                {(() => {
                  const s = getMonthWeekdaysSummary(genForm.year, genForm.month);
                  return `Auto: ${s.daysInMonth} days − ${s.weekendDays} Sat/Sun = ${s.payableDays} (editable)`;
                })()}
              </div>
            </div>
            <div className="form-field">
              <label>Leaves Taken (From Z900 Machine)</label>
              <input className="input" type="number" min={0} max={31} step="0.5" value={genForm.leavesTaken} onChange={(e) => setGenForm((p) => ({ ...p, leavesTaken: e.target.value }))} />
              <div style={{ fontSize: 11, color: 'var(--kb-text-muted)', marginTop: 2 }}>
                {loadingAttMetrics
                  ? 'Fetching from Z900 attendance...'
                  : attMetricsInfo
                  ? `Z900: ${attMetricsInfo.presentDays} present days • ${attMetricsInfo.leavesTaken} absent/LWP weekdays${attMetricsInfo.compOffUsedDays ? ` (${attMetricsInfo.compOffUsedDays}d Comp-Off offset)` : ''} (editable)`
                  : 'Auto-fetched from Z900 machine (editable)'}
              </div>
            </div>
            <div className="form-field">
              <label>LOP Days (Unpaid)</label>
              <input className="input" type="number" min={0} max={31} step="0.5" value={genForm.lopDays} onChange={(e) => setGenForm((p) => ({ ...p, lopDays: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Payment Date</label>
              <input className="input" type="date" value={genForm.paymentDate} onChange={(e) => setGenForm((p) => ({ ...p, paymentDate: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Remarks / Notes</label>
              <input className="input" placeholder="Optional note on payslip" value={genForm.notes} onChange={(e) => setGenForm((p) => ({ ...p, notes: e.target.value }))} />
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--kb-cocoa)', textTransform: 'uppercase', marginTop: 4 }}>
            Employee Location, Bank &amp; Statutory Details (Auto-Saved for Future Payslips)
          </div>
          <div className="form-grid">
            <div className="form-field">
              <label>Location</label>
              <input className="input" placeholder="e.g. New Town, Kolkata" value={genForm.workLocation} onChange={(e) => setGenForm((p) => ({ ...p, workLocation: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Bank Name</label>
              <input className="input" placeholder="e.g. HDFC Bank" value={genForm.bankName} onChange={(e) => setGenForm((p) => ({ ...p, bankName: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Bank Account No</label>
              <input className="input" placeholder="e.g. 50100456789123" value={genForm.accountNumber} onChange={(e) => setGenForm((p) => ({ ...p, accountNumber: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>PAN Number</label>
              <input className="input" placeholder="e.g. ABCDE1234F" value={genForm.panNumber} onChange={(e) => setGenForm((p) => ({ ...p, panNumber: e.target.value.toUpperCase() }))} />
            </div>
            <div className="form-field">
              <label>PF No</label>
              <input className="input" placeholder="e.g. WB/CAL/1234567/001" value={genForm.pfNumber} onChange={(e) => setGenForm((p) => ({ ...p, pfNumber: e.target.value.toUpperCase() }))} />
            </div>
            <div className="form-field">
              <label>PF UAN</label>
              <input className="input" placeholder="e.g. 100900112233" value={genForm.uanNumber} onChange={(e) => setGenForm((p) => ({ ...p, uanNumber: e.target.value }))} />
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--kb-cocoa)', textTransform: 'uppercase', marginTop: 4 }}>
            Earnings (INR)
          </div>
          <div className="form-grid">
            {EARNING_FIELDS.map((f) => (
              <div key={f.key} className="form-field">
                <label>{f.label}</label>
                <input className="input" type="number" min={0} step="any" value={genForm[f.key]} onChange={(e) => setGenForm((p) => ({ ...p, [f.key]: e.target.value }))} />
              </div>
            ))}
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--kb-danger)', textTransform: 'uppercase', marginTop: 4 }}>
            Deductions (INR)
          </div>
          <div className="form-grid">
            {DEDUCTION_FIELDS.map((f) => (
              <div key={f.key} className="form-field">
                <label>{f.label}</label>
                <input className="input" type="number" min={0} step="any" value={genForm[f.key]} onChange={(e) => setGenForm((p) => ({ ...p, [f.key]: e.target.value }))} />
              </div>
            ))}
          </div>

          <div style={{ background: 'var(--kb-success-soft)', border: '1px solid var(--kb-success-border)', borderRadius: 8, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 13 }}>
            <div>Gross Earnings: <strong>{formatInr(liveTotals.gross)}</strong></div>
            <div>Reimbursements (Separate Line): <strong>{formatInr(attMetricsInfo?.reimbursementTotal || 0)}</strong></div>
            <div>Total Deductions: <strong>{formatInr(liveTotals.ded)}</strong></div>
            <div style={{ color: 'var(--kb-success)', fontSize: 14 }}>Net Payable: <strong>{formatInr(liveTotals.net + Number(attMetricsInfo?.reimbursementTotal || 0))}</strong></div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={genForm.saveProfileDefaults} onChange={(e) => setGenForm((p) => ({ ...p, saveProfileDefaults: e.target.checked }))} />
              Remember Location, Bank, PAN/PF/UAN &amp; Salary figures for future payslips of this employee
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={genForm.autoDownloadPdf} onChange={(e) => setGenForm((p) => ({ ...p, autoDownloadPdf: e.target.checked }))} />
              Automatically download payslip PDF when saved
            </label>
            {!editingSlip && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={genForm.allowRevision} onChange={(e) => setGenForm((p) => ({ ...p, allowRevision: e.target.checked }))} />
                Allow authorized revision if payslip already exists for this month
              </label>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => { setGenOpen(false); setEditingSlip(null); }}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={savingGen}>
              {editingSlip
                ? savingGen
                  ? 'Updating PDF...'
                  : 'Update Payslip & Regenerate PDF'
                : savingGen
                ? 'Generating PDF...'
                : 'Save & Download PDF'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={salOpen} onClose={() => setSalOpen(false)} title={`Salary Structure & Bank Details: ${selectedEmp?.employeeName || ''}`}>
        <form onSubmit={handleSaveSalaryProfile} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-grid">
            {[...EARNING_FIELDS, ...DEDUCTION_FIELDS].map((f) => (
              <div key={f.key} className="form-field">
                <label>{f.label}</label>
                <input className="input" type="number" min={0} step="any" value={salForm[f.key] || 0} onChange={(e) => setSalForm((p) => ({ ...p, [f.key]: Number(e.target.value) }))} />
              </div>
            ))}
            <div className="form-field">
              <label>Location</label>
              <input className="input" placeholder="e.g. New Town, Kolkata" value={salForm.workLocation || ''} onChange={(e) => setSalForm((p) => ({ ...p, workLocation: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Bank Name</label>
              <input className="input" placeholder="e.g. HDFC Bank" value={salForm.bankName || ''} onChange={(e) => setSalForm((p) => ({ ...p, bankName: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Bank Account No</label>
              <input className="input" placeholder="e.g. 50100456789123" value={salForm.accountNumber || ''} onChange={(e) => setSalForm((p) => ({ ...p, accountNumber: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>PAN Number</label>
              <input className="input" placeholder="e.g. ABCDE1234F" value={salForm.panNumber || ''} onChange={(e) => setSalForm((p) => ({ ...p, panNumber: e.target.value.toUpperCase() }))} />
            </div>
            <div className="form-field">
              <label>PF No</label>
              <input className="input" placeholder="e.g. WB/CAL/1234567/001" value={salForm.pfNumber || ''} onChange={(e) => setSalForm((p) => ({ ...p, pfNumber: e.target.value.toUpperCase() }))} />
            </div>
            <div className="form-field">
              <label>PF UAN</label>
              <input className="input" placeholder="e.g. 100900112233" value={salForm.uanNumber || ''} onChange={(e) => setSalForm((p) => ({ ...p, uanNumber: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Structure</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(previewPdf)}
        onClose={() => {
          if (previewPdf?.url) URL.revokeObjectURL(previewPdf.url);
          setPreviewPdf(null);
        }}
        title={`Payslip Preview: ${previewPdf?.slip?.payslipNumber || ''}`}
      >
        {previewPdf && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <iframe
              title="Payslip PDF Preview"
              src={previewPdf.url}
              style={{ width: '100%', height: '65vh', border: '1px solid var(--kb-sand)', borderRadius: 8 }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => window.open(previewPdf.url, '_blank', 'noopener')}
              >
                Open in New Tab
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleDownloadPdf(previewPdf.slip)}
              >
                <FileDown size={14} /> Download PDF
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
