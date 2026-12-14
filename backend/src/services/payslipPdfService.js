import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PDFDocument from 'pdfkit';
import { ensurePrivateSubdir } from '../middleware/upload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOGO_CANDIDATES = [
  path.resolve(__dirname, '../../../frontend/public/klubnika-logo.png'),
  path.resolve(__dirname, '../../../frontend/dist/klubnika-logo.png'),
];

const DEFAULT_OFFICE_ADDRESS =
  '11th Floor, West Tower, Mani Casadona, International Financial Hub (CBD),\nNew Town, Kolkata, West Bengal 700160';

const MONTH_NAMES = [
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

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

function threeDigitWords(n) {
  if (n === 0) return '';
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest > 0) parts.push(twoDigitWords(rest));
  return parts.join(' ');
}

function amountToIndianWords(amount) {
  const num = Math.max(0, Number(amount || 0));
  const whole = Math.floor(num);
  const paise = Math.round((num - whole) * 100);

  if (whole === 0 && paise === 0) {
    return 'Rupees Zero only';
  }

  const parts = [];
  const crore = Math.floor(whole / 10000000);
  const lakh = Math.floor((whole % 10000000) / 100000);
  const thousand = Math.floor((whole % 100000) / 1000);
  const hundredPart = whole % 1000;

  if (crore > 0) parts.push(`${threeDigitWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (hundredPart > 0) parts.push(threeDigitWords(hundredPart));

  let result = `Rupees ${parts.join(' ') || 'Zero'}`;
  if (paise > 0) {
    result += ` and ${twoDigitWords(paise)} Paise`;
  }
  return `${result} only`;
}

function formatAmount(amount) {
  const num = Number(amount || 0);
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
}

function formatJoiningDate(val) {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '-';
  const day = String(dt.getDate()).padStart(2, '0');
  const monShort = MONTH_NAMES[dt.getMonth()] ? MONTH_NAMES[dt.getMonth()].slice(0, 3) : '';
  const yrShort = String(dt.getFullYear()).slice(-2);
  return `${day}-${monShort}-${yrShort}`;
}

export function getMonthLabel(month, year) {
  const idx = Number(month) - 1;
  return `${MONTH_NAMES[idx] || month} ${year}`;
}

export function getCommaMonthLabel(month, year) {
  const idx = Number(month) - 1;
  return `${MONTH_NAMES[idx] || month}, ${year}`;
}

function resolveLogoPath() {
  for (const p of LOGO_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function resolveAddress(companySetting = {}) {
  const raw = String(companySetting.companyAddress || '').trim();
  if (!raw || raw.toLowerCase() === 'klubnika bytes hq' || raw.toLowerCase() === 'klubnika bytes') {
    return DEFAULT_OFFICE_ADDRESS;
  }
  return raw;
}

export async function generatePayslipPdfBuffer(payslip, companySetting = {}, salaryProfile = null) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 24 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageLeft = 24;
    const pageWidth = 547;
    const periodCommaLabel = getCommaMonthLabel(payslip.month, payslip.year);
    const joiningDateStr = formatJoiningDate(payslip.joiningDate);
    const logoPath = resolveLogoPath();
    const companyAddress = resolveAddress(companySetting);

    // 1. Top Cream Header Banner with Klubnika Logo + Centered Company Address + Period
    const headerTop = 24;
    const headerHeight = 90;
    doc
      .rect(pageLeft, headerTop, pageWidth, headerHeight)
      .fillAndStroke('#F7EFE7', '#D9C9BC');

    if (logoPath) {
      doc.image(logoPath, pageLeft + 14, headerTop + 13, { fit: [64, 64] });
    }

    doc
      .fillColor('#1A110E')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text('KLUBNIKA BYTES (KB)', pageLeft + 80, headerTop + 14, {
        width: pageWidth - 100,
        align: 'center',
      });

    doc
      .fillColor('#8C6F63')
      .font('Helvetica')
      .fontSize(9)
      .text(companyAddress, pageLeft + 80, headerTop + 34, {
        width: pageWidth - 100,
        align: 'center',
        lineGap: 2,
      });

    // Centered mixed-color subtitle: "Payslip for the month of [Month, Year]"
    const subPrefix = 'Payslip for the month of ';
    const subHighlight = periodCommaLabel;
    doc.font('Helvetica-Bold').fontSize(11);
    const prefixW = doc.widthOfString(subPrefix);
    const highlightW = doc.widthOfString(subHighlight);
    const totalSubW = prefixW + highlightW;
    const subStartX = pageLeft + 80 + Math.max(0, (pageWidth - 100 - totalSubW) / 2);
    const subY = headerTop + 67;
    doc.fillColor('#1A110E').text(subPrefix, subStartX, subY, { continued: true });
    doc.fillColor('#E23A48').text(subHighlight);

    // Bold strawberry divider line under header
    const ruleY = headerTop + headerHeight + 8;
    doc.rect(pageLeft, ruleY, pageWidth, 2.2).fill('#E23A48');

    // 2. Employee & Bank Details 4-Column Table (7 rows)
    const metaTop = ruleY + 11;
    const metaRowH = 22;
    const bankAccStr = payslip.accountNumber
      ? String(payslip.accountNumber)
      : payslip.accountNumberLast4
      ? String(payslip.accountNumberLast4).startsWith('*')
        ? String(payslip.accountNumberLast4)
        : `****${payslip.accountNumberLast4}`
      : 'N/A';

    const metaRows = [
      ['NAME', payslip.employeeName || '-', 'EMPLOYEE NO', payslip.employeeId || '-'],
      ['JOINING DATE', joiningDateStr, 'BANK NAME', payslip.bankName || 'N/A'],
      ['DESIGNATION', payslip.designation || '-', 'BANK ACCOUNT NO', bankAccStr],
      ['DEPARTMENT', payslip.department || '-', 'PAN NUMBER', payslip.panNumber || 'N/A'],
      ['LOCATION', payslip.workLocation || 'Kolkata', 'PF NO', payslip.pfNumber || 'N/A'],
      ['EFFECTIVE WORK DAYS', String(payslip.payableDays ?? 0), 'PF UAN', payslip.uanNumber || 'N/A'],
      ['LOP', String(payslip.lopDays ?? 0), '', ''],
    ];

    const colW = [132, 138, 128, 149]; // sums to 547
    const c1 = pageLeft;
    const c2 = c1 + colW[0];
    const c3 = c2 + colW[1];
    const c4 = c3 + colW[2];

    doc.moveTo(pageLeft, metaTop).lineTo(pageLeft + pageWidth, metaTop).strokeColor('#D9C9BC').lineWidth(0.75).stroke();

    metaRows.forEach((row, idx) => {
      const ry = metaTop + idx * metaRowH;
      doc.rect(pageLeft, ry, pageWidth, metaRowH).fill('#FCF9F6');
      doc
        .moveTo(pageLeft, ry + metaRowH)
        .lineTo(pageLeft + pageWidth, ry + metaRowH)
        .strokeColor('#E3D5C9')
        .lineWidth(0.6)
        .stroke();

      doc
        .fillColor('#D63442')
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .text(row[0], c1 + 6, ry + 7, { width: colW[0] - 10 });
      doc
        .fillColor('#4A3933')
        .font('Helvetica')
        .fontSize(9)
        .text(row[1], c2 + 4, ry + 6.5, { width: colW[1] - 8 });

      if (row[2]) {
        doc
          .fillColor('#D63442')
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .text(row[2], c3 + 6, ry + 7, { width: colW[2] - 10 });
        doc
          .fillColor('#4A3933')
          .font('Helvetica')
          .fontSize(9)
          .text(row[3], c4 + 4, ry + 6.5, { width: colW[3] - 8 });
      }
    });

    // 3. Earnings & Deductions Unified 5-Column Espresso Table
    const e = payslip.earnings || {};
    const d = payslip.deductions || {};
    const sp = salaryProfile || {};

    const actualBasic = Number(e.basicSalary || 0);
    const actualHra = Number(e.hra || 0);
    const actualOtherAllowances =
      Number(e.conveyanceAllowance || 0) +
      Number(e.specialAllowance || 0) +
      Number(e.otherEarnings || 0);
    const actualIncentives =
      Number(e.performanceIncentive || 0) + Number(e.overtimePay || 0);

    const profileBasic = Number(sp.basicSalary || 0);
    const profileHra = Number(sp.hra || 0);
    const profileOtherAllowances =
      Number(sp.conveyanceAllowance || 0) +
      Number(sp.specialAllowance || 0) +
      Number(sp.otherEarnings || 0);

    const fullBasic = profileBasic > 0 ? profileBasic : actualBasic;
    const fullHra = profileHra > 0 ? profileHra : actualHra;
    const fullOtherAllowances =
      profileOtherAllowances > 0 ? profileOtherAllowances : actualOtherAllowances;
    const totalFullEarnings = fullBasic + fullHra + fullOtherAllowances;

    const earningLines = [
      ['Basic', formatAmount(fullBasic), formatAmount(actualBasic)],
      ['HRA', formatAmount(fullHra), formatAmount(actualHra)],
      ['Other Allowances', formatAmount(fullOtherAllowances), formatAmount(actualOtherAllowances)],
      ['Incentives', '-', formatAmount(actualIncentives)],
    ];

    const deductionLines = [
      ['PF', formatAmount(d.providentFund || 0)],
      ['Professional Tax', formatAmount(d.professionalTax || 0)],
      ['Income Tax', formatAmount(d.tds || 0)],
      ...(Number(payslip.lopDeduction || 0) > 0
        ? [[`LOP Deduction (${payslip.lopDays || 0}d)`, formatAmount(payslip.lopDeduction)]]
        : []),
      ...(Number(d.otherDeductions || 0) > 0
        ? [['Other Deductions', formatAmount(d.otherDeductions)]]
        : []),
    ];

    const tableTop = metaTop + metaRows.length * metaRowH + 14;
    const tblHeaderH = 24;

    // Column geometry matching reference (5 columns spanning 547pt)
    const eLabelX = pageLeft + 8;
    const eLabelW = 122;
    const eFullX = pageLeft + 132;
    const eFullW = 62;
    const eActualX = pageLeft + 196;
    const eActualW = 68;
    const dLabelX = pageLeft + 278;
    const dLabelW = 160;
    const dActualX = pageLeft + 440;
    const dActualW = 99;

    // Dark Espresso Header Row
    doc.rect(pageLeft, tableTop, pageWidth, tblHeaderH).fill('#32201B');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
    doc.text('Earnings', eLabelX, tableTop + 7, { width: eLabelW });
    doc.text('Full', eFullX, tableTop + 7, { width: eFullW, align: 'right' });
    doc.text('Actual', eActualX, tableTop + 7, { width: eActualW, align: 'right' });
    doc.text('Deductions', dLabelX, tableTop + 7, { width: dLabelW });
    doc.text('Actual', dActualX, tableTop + 7, { width: dActualW, align: 'right' });

    const bodyStartY = tableTop + tblHeaderH;
    const bodyRowH = 24;
    const maxBodyRows = Math.max(earningLines.length, deductionLines.length);

    for (let i = 0; i < maxBodyRows; i++) {
      const ry = bodyStartY + i * bodyRowH;
      doc.rect(pageLeft, ry, pageWidth, bodyRowH).fill('#FFFFFF');
      doc
        .moveTo(pageLeft, ry + bodyRowH)
        .lineTo(pageLeft + pageWidth, ry + bodyRowH)
        .strokeColor('#E3D5C9')
        .lineWidth(0.6)
        .stroke();

      const er = earningLines[i];
      if (er) {
        doc.fillColor('#3D2B24').font('Helvetica').fontSize(9.2);
        doc.text(er[0], eLabelX, ry + 7, { width: eLabelW });
        doc.text(er[1], eFullX, ry + 7, { width: eFullW, align: 'right' });
        doc.text(er[2], eActualX, ry + 7, { width: eActualW, align: 'right' });
      }

      const dr = deductionLines[i];
      if (dr) {
        doc.fillColor('#3D2B24').font('Helvetica').fontSize(9.2);
        doc.text(dr[0], dLabelX, ry + 7, { width: dLabelW });
        doc.text(dr[1], dActualX, ry + 7, { width: dActualW, align: 'right' });
      }
    }

    // Totals Row
    const totY = bodyStartY + maxBodyRows * bodyRowH;
    const totRowH = 24;
    doc.rect(pageLeft, totY, pageWidth, totRowH).fill('#FFFFFF');
    doc.moveTo(pageLeft, totY).lineTo(pageLeft + pageWidth, totY).strokeColor('#B9A79B').lineWidth(0.7).stroke();
    doc.fillColor('#1A110E').font('Helvetica-Bold').fontSize(9.2);
    doc.text('Total Earnings: INR.', eLabelX, totY + 7, { width: eLabelW + 10 });
    doc.text(formatAmount(totalFullEarnings), eFullX, totY + 7, { width: eFullW, align: 'right' });
    doc.text(formatAmount(payslip.grossSalary || 0), eActualX, totY + 7, { width: eActualW, align: 'right' });
    doc.text('Total Deductions: INR.', dLabelX, totY + 7, { width: dLabelW });
    doc.text(formatAmount(payslip.totalDeductions || 0), dActualX, totY + 7, {
      width: dActualW,
      align: 'right',
    });

    let nextY = totY + totRowH;

    // Separate Approved Non-Salary Reimbursement line (only shown when > 0)
    const reimbTotal = Number(payslip.reimbursementTotal || 0);
    if (reimbTotal > 0) {
      doc
        .rect(pageLeft, nextY, pageWidth, 22)
        .fillAndStroke('#FBEFD5', '#E5C88B');
      doc
        .fillColor('#8A5A00')
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .text('Reimbursement (Separate Approved Expense Claims):', eLabelX, nextY + 6, { width: 350 });
      doc.text(`INR ${formatAmount(reimbTotal)}`, dActualX - 20, nextY + 6, {
        width: dActualW + 20,
        align: 'right',
      });
      nextY += 22;
    }

    // 4. Net Pay Solid Dark Espresso Summary Banner
    const netBannerH = 44;
    doc.rect(pageLeft, nextY, pageWidth, netBannerH).fill('#32201B');

    const netTitlePrefix =
      reimbTotal > 0
        ? 'Net Pay for the month (Earnings - Deductions + Reimbursement): '
        : 'Net Pay for the month (Total Earnings - Total Deductions): ';
    const netAmountStr = `INR ${formatAmount(payslip.netSalary || 0)}`;
    doc.font('Helvetica-Bold').fontSize(10.2);
    const npPrefixW = doc.widthOfString(netTitlePrefix);
    const npAmtW = doc.widthOfString(netAmountStr);
    const npStartX = pageLeft + Math.max(8, (pageWidth - (npPrefixW + npAmtW)) / 2);

    doc.fillColor('#FFFFFF').text(netTitlePrefix, npStartX, nextY + 9, { continued: true });
    doc.fillColor('#FF7B88').text(netAmountStr);

    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Oblique')
      .fontSize(9.2)
      .text(`(${amountToIndianWords(payslip.netSalary || 0)})`, pageLeft + 10, nextY + 26, {
        width: pageWidth - 20,
        align: 'center',
      });

    // 5. Optional Remarks (if any) & Centered Italic Confidentiality Footer
    let footerStartY = nextY + netBannerH + 14;
    if (payslip.notes && String(payslip.notes).trim()) {
      doc
        .fillColor('#6B5750')
        .font('Helvetica')
        .fontSize(8.2)
        .text(`Remarks: ${String(payslip.notes).trim().slice(0, 180)}`, pageLeft, footerStartY, {
          width: pageWidth,
          align: 'center',
        });
      footerStartY += 16;
    }

    doc
      .fillColor('#4A3933')
      .font('Helvetica-Oblique')
      .fontSize(8.3)
      .text(
        'This is a computer-generated payslip and does not require a signature and/or company seal.',
        pageLeft,
        footerStartY,
        { width: pageWidth, align: 'center' }
      )
      .text(
        'Strictly Confidential – for the employee and the company only.',
        pageLeft,
        footerStartY + 13,
        { width: pageWidth, align: 'center' }
      );

    doc.end();
  });
}

export async function savePayslipPdf(payslip, companySetting = {}, salaryProfile = null) {
  const dir = ensurePrivateSubdir('payslips');
  const fileName = `${payslip.payslipNumber}.pdf`;
  const fullPath = path.join(dir, fileName);
  const buffer = await generatePayslipPdfBuffer(payslip, companySetting, salaryProfile);
  fs.writeFileSync(fullPath, buffer);
  return {
    storageKey: path.join('payslips', fileName),
    buffer,
  };
}
