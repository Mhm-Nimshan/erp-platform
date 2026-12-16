import { formatMoney, monthName, type PayrollRunDetail } from './types';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ONES = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

function chunkToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n]!;
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r ? `${TENS[t]} ${ONES[r]}` : TENS[t]!;
  }
  const h = Math.floor(n / 100);
  const r = n % 100;
  return r ? `${ONES[h]} HUNDRED ${chunkToWords(r)}` : `${ONES[h]} HUNDRED`;
}

export function amountToWords(amount: string | number): string {
  const num = Math.round(Math.abs(Number(amount) || 0));
  if (num === 0) return 'ZERO ONLY';
  const scales = ['', 'THOUSAND', 'MILLION', 'BILLION'];
  let n = num;
  let idx = 0;
  const parts: string[] = [];
  while (n > 0 && idx < scales.length) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const label = scales[idx] ? `${chunkToWords(chunk)} ${scales[idx]}` : chunkToWords(chunk);
      parts.unshift(label);
    }
    n = Math.floor(n / 1000);
    idx++;
  }
  return `${parts.join(' ')} ONLY`;
}

export function printSalarySheet(run: PayrollRunDetail) {
  const win = window.open('', '_blank', 'width=1280,height=860');
  if (!win) return;

  const title = `${monthName(run.month).toUpperCase()} SALARY SHEET ${run.year}`;
  const rowsHtml = run.items
    .map((it, idx) => {
      const s = it.sheet;
      const empName = it.employee?.fullName ?? it.employeeId;
      const epfNo = s?.epfNo ?? '-';
      const payRate = s ? s.daySalary : it.basicSalary;
      const leaveRate = s ? s.leaveSalaryRate : '-';
      const daysWorked = s ? s.daysWorked : String(it.workingDays);
      const earned = s ? s.earnedSalary : it.basicSalary;
      const target = s ? s.targetBonus : '0.00';
      const advances = s ? s.totalAdvances : '0.00';
      const recovery = s ? String((Number(s.recovery) + Number(s.overpaid)).toFixed(2)) : '0.00';
      const apprLeaves = s ? s.approvedLeaveDays : '0.00';
      const leavePay = s ? s.payableLeaveAmount : '0.00';
      const otHrs = s ? s.otHours : (it.overtimeMinutes / 60).toFixed(2);
      const otAmt = it.overtimePay;
      const attndBonus = s ? s.attendanceBonus : '0.00';
      const empEpf = s ? s.employeeEpf : '0.00';
      const emplrEpf = s ? s.employerEpf : it.employerContrib;
      const loanDeduct = s ? s.loanDeduct : '0.00';
      const loanClose = s ? s.loanCloseBalance : '0.00';

      return `<tr>
        <td class="c">${idx + 1}</td>
        <td class="c">${escapeHtml(epfNo)}</td>
        <td>${escapeHtml(empName)}</td>
        <td class="r">${escapeHtml(formatMoney(payRate))}</td>
        <td class="r">${escapeHtml(leaveRate === '-' ? '-' : formatMoney(leaveRate))}</td>
        <td class="r">${escapeHtml(daysWorked)}</td>
        <td class="r">${escapeHtml(formatMoney(earned))}</td>
        <td class="r">${escapeHtml(formatMoney(target))}</td>
        <td class="r">${escapeHtml(formatMoney(advances))}</td>
        <td class="r">${escapeHtml(formatMoney(recovery))}</td>
        <td class="r">${escapeHtml(apprLeaves)}</td>
        <td class="r">${escapeHtml(formatMoney(leavePay))}</td>
        <td class="r">${escapeHtml(otHrs)}</td>
        <td class="r">${escapeHtml(formatMoney(otAmt))}</td>
        <td class="r">${escapeHtml(formatMoney(attndBonus))}</td>
        <td class="r">${escapeHtml(formatMoney(empEpf))}</td>
        <td class="r">${escapeHtml(formatMoney(emplrEpf))}</td>
        <td class="r">${escapeHtml(formatMoney(loanDeduct))}</td>
        <td class="r">${escapeHtml(formatMoney(loanClose))}</td>
        <td class="r b">${escapeHtml(formatMoney(it.netPay))}</td>
      </tr>`;
    })
    .join('');

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: landscape; margin: 8mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 12px; font-size: 10px; }
    h1 { text-align: center; font-size: 16px; margin: 0 0 4px; }
    .meta { text-align: center; font-size: 11px; color: #444; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #333; padding: 3px 5px; }
    th { background: #e5e7eb; font-weight: 700; text-transform: uppercase; font-size: 9px; }
    .c { text-align: center; }
    .r { text-align: right; font-variant-numeric: tabular-nums; }
    .b { font-weight: 700; }
    .tot td { background: #f3f4f6; font-weight: 700; border-top: 2px solid #111; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Run: ${escapeHtml(run.runNo)} &middot; Pay Date: ${escapeHtml(run.payDate)} &middot; Currency: ${escapeHtml(run.currency)}</div>
  <table>
    <thead>
      <tr>
        <th>No</th>
        <th>EPF No</th>
        <th style="text-align:left">Employee's Name</th>
        <th class="r">Day/Basic</th>
        <th class="r">Leave Rate</th>
        <th class="r">Days</th>
        <th class="r">Earned</th>
        <th class="r">Target</th>
        <th class="r">Advances</th>
        <th class="r">Recovery</th>
        <th class="r">Appr. Lvs</th>
        <th class="r">Leave Pay</th>
        <th class="r">OT Hrs</th>
        <th class="r">OT Amt</th>
        <th class="r">Attnd Bonus</th>
        <th class="r">Emp EPF</th>
        <th class="r">Emplr EPF</th>
        <th class="r">Loan Ded</th>
        <th class="r">Loan Bal</th>
        <th class="r">Net Salary</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="tot">
        <td colspan="6" class="r">TOTALS (${run.items.length} Employees)</td>
        <td colspan="13" class="r">Gross: ${escapeHtml(formatMoney(run.totalGross, run.currency))} &nbsp;|&nbsp; Deductions: ${escapeHtml(formatMoney(run.totalDeductions, run.currency))} &nbsp;|&nbsp; Employer Contrib: ${escapeHtml(formatMoney(run.totalEmployerContrib, run.currency))}</td>
        <td class="r">${escapeHtml(formatMoney(run.totalNet, run.currency))}</td>
      </tr>
    </tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export function printSalaryAcknowledgement(run: PayrollRunDetail) {
  const win = window.open('', '_blank', 'width=960,height=1000');
  if (!win) return;

  const title = `SALARY ACKNOWLEDGEMENT — ${monthName(run.month).toUpperCase()} ${run.year}`;
  const rowsHtml = run.items
    .map((it, idx) => {
      const empName = it.employee?.fullName ?? it.employeeId;
      const epfNo = it.sheet?.epfNo ?? '';
      return `<tr>
        <td class="c">${idx + 1}</td>
        <td class="c">${escapeHtml(epfNo)}</td>
        <td>${escapeHtml(empName.toUpperCase())}</td>
        <td class="words">${escapeHtml(amountToWords(it.netPay))}</td>
        <td class="r b">${escapeHtml(formatMoney(it.netPay))}</td>
        <td class="sig"></td>
      </tr>`;
    })
    .join('');

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 20px; font-size: 11px; }
    h1 { text-align: center; font-size: 16px; margin: 0 0 4px; text-transform: uppercase; }
    .meta { text-align: center; font-size: 11px; color: #555; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #333; padding: 7px 8px; }
    th { background: #f3f4f6; text-transform: uppercase; font-size: 10px; }
    .c { text-align: center; }
    .r { text-align: right; font-variant-numeric: tabular-nums; }
    .b { font-weight: 700; }
    .words { font-size: 10px; }
    .sig { width: 140px; }
    .tot td { font-weight: 700; background: #f9fafb; border-top: 2px solid #111; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Run: ${escapeHtml(run.runNo)} &middot; Pay Date: ${escapeHtml(run.payDate)} &middot; Currency: ${escapeHtml(run.currency)}</div>
  <table>
    <thead>
      <tr>
        <th style="width:36px">No</th>
        <th style="width:56px">EPF No</th>
        <th style="text-align:left">Employee's Name</th>
        <th style="text-align:left">Amount in Words</th>
        <th class="r" style="width:110px">Net Salary</th>
        <th class="sig">Signature</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="tot">
        <td colspan="4" class="r">TOTAL NET PAYABLE</td>
        <td class="r">${escapeHtml(formatMoney(run.totalNet, run.currency))}</td>
        <td></td>
      </tr>
    </tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}
