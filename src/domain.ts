import { employeeCode, sameEmployee } from './employeeIdentity.ts';
import {
  employedOn,
  employedInMonth,
  type EmployeeExit,
  type EmployeeExitCorrection,
} from './employment.ts';
import { roleEarnsBonus, DEFAULT_BONUS_EXCLUSIONS } from './bonusRoles.ts';
import type { WageCorrection } from './wages';
import { salaryShares, type SalaryBrandAssignment, type SalaryBrandShare } from './brandPayroll.ts';
import type { Business } from './expenses';
import { PAYROLL_ROLE_INCLUSIONS } from './config/payroll.ts';
import { recovered, recoveriesFor, type Advance, type Recovery } from './advances.ts';
import type { EmployeeDeletion } from './employeeDeletion';

export type Rate = {
  cappedMonthly?: boolean;
  fixedMonthlyMinor?: number;
  from: string;
  role: string;
  dailyMinor: number;
  bonusEligible: boolean;
  monthlyMinor?: number;
  divisor?: number;
};
export type Employee = {
  mergedInto?: string;
  mergedAt?: string;
  mergeReason?: string;
  mergeTargetBefore?: Employee;
  bankType?: 'SBI' | 'OTHER' | 'NONE';
  exits?: EmployeeExit[];
  exitCorrections?: EmployeeExitCorrection[];
  wageCorrections?: WageCorrection[];
  brandHistory?: SalaryBrandAssignment[];
  manualPayroll?: boolean;
  code: string;
  name: string;
  active: boolean;
  rates: Rate[];
  aadhaar: boolean;
  bank: boolean;
  offerSent: boolean;
  offerReceived: boolean;
};
export type Attendance = {
  manualCorrection?: { reason: string; at: string };
  code: string;
  name: string;
  date: string;
  role: string;
  status: string;
  payable: number;
  store: string;
  primaryStore: string;
};
export type Adjustment = {
  promotionReview?: string;
  code: string;
  performance: number;
  other: number;
  deduction: number;
  note: string;
};
export type Line = {
  brandAllocations?: SalaryBrandShare[];
  code: string;
  name: string;
  role: string;
  days: number;
  fullDays: number;
  base: number;
  attendanceBonus: number;
  performance: number;
  other: number;
  deduction: number;
  advanceRecovery?: number;
  advanceRecoveries?: Recovery[];
  net: number;
  issues: string[];
  segments: string[];
};
export type Run = {
  history?: PayrollVersion[];
  revisionReason?: string;
  month: string;
  approvedAt: string;
  due: string;
  lines: Line[];
  sourceRevision: number;
  rules: string;
};
export type PayrollVersion = Omit<Run, 'history'>;
export type Payment = {
  voidedAt?: string;
  voidReason?: string;
  id: string;
  month: string;
  code: string;
  amount: number;
  date: string;
  reference: string;
};
export type FileRecord = {
  id: string;
  name: string;
  url: string;
  code: string;
  uploadedAt: string;
  documentType?: string;
  effectiveDate?: string;
  note?: string;
};
export type FileDeletion = {
  id: string;
  requestedAt: string;
  status: 'pending' | 'trashed';
  completedAt?: string;
};
export type ImportLog = {
  id: string;
  name: string;
  at: string;
  added: number;
  updated: number;
  unchanged: number;
  revisions: { before: Attendance; after: Attendance }[];
};
export type BrandNote = {
  id: string;
  brandId: string;
  title: string;
  body: string;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  createdAt: string;
  updatedAt: string;
};
export type State = {
  mergedEmployees?: Employee[];
  attendanceBonusExclusions?: string[];
  attendanceBonusExactMatch?: boolean;
  revision: number;
  business?: Business;
  brandNotes?: BrandNote[];
  employees: Employee[];
  attendance: Attendance[];
  adjustments: Record<string, Adjustment[]>;
  runs: Run[];
  payments: Payment[];
  files: FileRecord[];
  imports: ImportLog[];
  coverage: Record<string, boolean>;
  advances?: Advance[];
  fileDeletions?: FileDeletion[];
  employeeDeletion?: EmployeeDeletion | null;
};
export const emptyState = (): State => ({
  revision: 0,
  employees: [],
  attendance: [],
  adjustments: {},
  runs: [],
  payments: [],
  files: [],
  imports: [],
  coverage: {},
  advances: [],
});
export const money = (minor: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(minor / 100);
export const included = (role: string) =>
  PAYROLL_ROLE_INCLUSIONS.prefixes.some((p) => role.trim().startsWith(p)) ||
  PAYROLL_ROLE_INCLUSIONS.exactRoles.includes(role.trim());
export const key = (r: Attendance) => `${r.code}|${r.date}`;
export const bonusRole = roleEarnsBonus;
export const rateValue = (rate: Rate, calendarDays?: number) =>
  rate.monthlyMinor !== undefined && rate.divisor
    ? rate.monthlyMinor / (calendarDays ? Math.min(rate.divisor, calendarDays) : rate.divisor)
    : rate.dailyMinor;
export const rateLabel = (rate: Rate) =>
  rate.fixedMonthlyMinor !== undefined
    ? `${money(rate.fixedMonthlyMinor)}/month fixed`
    : rate.monthlyMinor !== undefined && rate.divisor
      ? `${money(rate.monthlyMinor)}/month cap · ${rate.divisor}-day basis (short months adjusted)`
      : money(rate.dailyMinor);
export function dueDate(month: string) {
  const [y, m] = month.split('-').map(Number);
  return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-08`;
}
export function monthDates(month: string) {
  const [y, m] = month.split('-').map(Number);
  return Array.from(
    { length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );
}
// Firestore maps do not preserve object field order. Compare review content,
// including previously saved keys, independently of serialization order.
function canonicalReview(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
export function promotionReviewMatches(saved: string | undefined, current: string): boolean {
  if (!saved) return false;
  try {
    return canonicalReview(JSON.parse(saved)) === canonicalReview(JSON.parse(current));
  } catch {
    return false;
  }
}
export function promotionReviewKey(state: State, month: string, code: string): string {
  const employee = state.employees.find((e) => e.code === code);
  return JSON.stringify({
    month,
    code,
    attendanceBonusExactMatch: state.attendanceBonusExactMatch ?? false,
    attendanceBonusExclusions: state.attendanceBonusExclusions ?? DEFAULT_BONUS_EXCLUSIONS,
    exits: employee?.exits ?? [],
    manualPayroll: employee?.manualPayroll ?? false,
    rates: [...(employee?.rates ?? [])].sort((a, b) => a.from.localeCompare(b.from)),
    attendance: state.attendance
      .filter((a) => a.code === code && a.date.startsWith(month))
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((a) => [a.date, a.role, a.status, a.payable]),
  });
}
export function calculate(state: State, month: string): Line[] {
  const records = state.attendance.filter(
    (a) =>
      a.date.startsWith(month) &&
      !state.employees.some((e) => e.code === a.code && !employedOn(e, a.date)) &&
      (included(a.role) || state.employees.some((e) => e.code === a.code && e.manualPayroll)),
  );
  const fixedEmployees = state.employees.filter(
    (e) =>
      employedInMonth(e, month) &&
      [...e.rates]
        .sort((a, b) => b.from.localeCompare(a.from))
        .find((r) => r.from <= monthDates(month).at(-1)!)?.fixedMonthlyMinor !== undefined,
  );
  return [
    ...new Set([
      ...records.map((a) => a.code),
      ...fixedEmployees.map((e) => e.code),
      ...state.employees
        .filter(
          (e) =>
            employedInMonth(e, month) &&
            e.manualPayroll &&
            e.rates.some((r) => r.from <= monthDates(month).at(-1)!),
        )
        .map((e) => e.code),
    ]),
  ]
    .sort()
    .map((code) => {
      const rows = records.filter((a) => a.code === code);
      const employee = state.employees.find((e) => e.code === code);
      const rates = [...(employee?.rates ?? [])].sort((a, b) => b.from.localeCompare(a.from));
      const issues: string[] = [];
      if (!employee) issues.push('Employee wage profile missing');
      const monthRate = rates.find((r) => r.from <= month + '-01');
      const fixed = monthRate?.fixedMonthlyMinor;
      const monthChanges = rates.filter(
        (r) => r.from > month + '-01' && r.from <= monthDates(month).at(-1)!,
      );
      if (
        monthChanges.some((r) => r.fixedMonthlyMinor !== undefined) ||
        (fixed !== undefined && monthChanges.length)
      )
        issues.push('Fixed monthly wage changes must start on the first day of a month');
      if (
        fixed === undefined &&
        employee?.manualPayroll &&
        rows.length < monthDates(month).filter((date) => employedOn(employee, date)).length
      )
        issues.push('Complete manual attendance for every day of this month');
      let base = 0;
      let monthlyEarnings = 0;
      let monthlyUnits = 0;
      let eligible = true;
      const segments = new Set<string>();
      for (const row of fixed !== undefined ? [] : rows) {
        const rate = rates.find((r) => r.from <= row.date);
        if (!rate) issues.push(`Wage missing on ${row.date}`);
        else {
          const earnings = row.payable * rateValue(rate, monthDates(month).length);
          if (rate.monthlyMinor !== undefined && rate.divisor) {
            monthlyEarnings += earnings;
            monthlyUnits += row.payable / Math.min(rate.divisor, monthDates(month).length);
          } else base += earnings;
          eligible &&=
            rate.bonusEligible &&
            bonusRole(
              rate.role,
              state.attendanceBonusExclusions,
              state.attendanceBonusExactMatch,
            ) &&
            bonusRole(row.role, state.attendanceBonusExclusions, state.attendanceBonusExactMatch);
          segments.add(
            `${rate.from}: ${rateLabel(rate)}${rate.monthlyMinor !== undefined ? '' : '/day'} · ${rate.role}`,
          );
        }
        if (row.status === 'Pending') issues.push('Pending attendance');
        if (row.status === 'F' && row.payable !== 0)
          issues.push('Failed attendance must be unpaid');
        if (!['P', 'HD', 'A', 'WO', 'F', 'L', 'A-R', 'Pending'].includes(row.status))
          issues.push(`Unmapped status ${row.status}`);
      }
      if (monthlyUnits > 0) {
        // A total of one salary-month is payable at most. When dated monthly
        // rates differ, scale their earnings together, preserving their relative
        // contributions instead of granting a separate full cap per rate.
        const cappedEarnings = monthlyEarnings / Math.max(1, monthlyUnits);
        base += cappedEarnings;
        segments.add(
          `Monthly salary cap applied across dated wages; ${monthlyUnits.toFixed(4)} salary-month units, base ${money(Math.round(cappedEarnings))}. Attendance counts are unchanged.`,
        );
      }
      const roleKinds = new Set(
        rows.map((r) =>
          bonusRole(r.role, state.attendanceBonusExclusions, state.attendanceBonusExactMatch),
        ),
      );
      const adj = state.adjustments[month]?.find((a) => a.code === code);
      if (
        fixed === undefined &&
        roleKinds.size > 1 &&
        !(
          adj?.note.trim() &&
          promotionReviewMatches(adj.promotionReview, promotionReviewKey(state, month, code))
        )
      )
        issues.push('Review attendance-bonus eligibility across promotion');
      const fullDays = rows.filter((r) => r.status === 'P' && r.payable === 1).length;
      if (fixed !== undefined) {
        const exits = (employee?.exits ?? []).filter((exit) =>
          exit.lastWorkingDay.startsWith(month),
        );
        const finalExit = exits.at(-1);
        if (finalExit && finalExit.finalSalaryMinor === undefined)
          issues.push(
            'Enter a manual final salary in the employee exit record before approving fixed pay.',
          );
        base = finalExit?.finalSalaryMinor ?? fixed;
        eligible = false;
        if (finalExit)
          segments.add(`Manual final salary through ${finalExit.lastWorkingDay}: ${money(base)}`);
        if (!finalExit)
          segments.add(
            `${monthRate!.from}: ${money(fixed)}/month fixed — attendance does not reduce salary`,
          );
      }
      const attendanceBonus = eligible && fullDays >= 26 ? 100000 : 0;
      if (
        fixed === undefined &&
        roleKinds.size > 1 &&
        promotionReviewMatches(adj?.promotionReview, promotionReviewKey(state, month, code)) &&
        adj?.note.trim()
      )
        segments.add('Promotion reviewed: attendance bonus excluded. ' + adj.note.trim());
      const performance = adj?.performance ?? 0,
        other = adj?.other ?? 0,
        deduction = adj?.deduction ?? 0;
      base = Math.round(base);
      const advanceRecoveries = recoveriesFor(state, code, month);
      const advanceRecovery = advanceRecoveries.reduce((n, r) => n + r.amount, 0);
      for (const recovery of advanceRecoveries) {
        const advance = state.advances?.find((a) => a.id === recovery.advanceId);
        const alreadyInThisMonth =
          state.runs
            .find((r) => r.month === month)
            ?.lines.flatMap((l) => l.advanceRecoveries ?? [])
            .filter((r) => r.advanceId === recovery.advanceId)
            .reduce((n, r) => n + r.amount, 0) ?? 0;
        if (
          !advance ||
          recovered(state, recovery.advanceId) - alreadyInThisMonth + recovery.amount >
            advance.amount
        )
          issues.push('Advance recovery exceeds outstanding balance');
      }
      const net = base + attendanceBonus + performance + other - deduction - advanceRecovery;
      if (net < 0) issues.push('Deductions exceed earnings');
      return {
        code,
        name: employee?.name ?? rows[0].name,
        role: fixed !== undefined ? monthRate!.role : (rows.at(-1)?.role ?? rates[0]?.role ?? ''),
        days: rows.reduce((n, r) => n + r.payable, 0),
        fullDays,
        base,
        attendanceBonus,
        performance,
        other,
        deduction,
        advanceRecovery,
        advanceRecoveries,
        net,
        issues: [...new Set(issues)],
        segments: [...segments],
      };
    });
}
export function mergeAttendance(state: State, incoming: Attendance[], name: string): State {
  incoming = incoming.map((row) => ({ ...row, code: employeeCode(state, row.code) }));
  const seen = new Set<string>();
  for (const row of incoming) {
    if (
      state.employees.some((e) => e.code === row.code && e.manualPayroll) &&
      name !== 'Manual attendance'
    )
      throw new Error(
        `${row.code} uses manual payroll. Review its profile before importing attendance for this employee.`,
      );
    if (seen.has(key(row)))
      throw new Error(`Duplicate employee/date in report: ${key(row)}. Resolve before importing.`);
    seen.add(key(row));
  }
  const map = new Map(state.attendance.map((a) => [key(a), a]));
  let added = 0,
    updated = 0,
    unchanged = 0;
  const revisions: ImportLog['revisions'] = [];
  for (const row of incoming) {
    const old = map.get(key(row));
    if (old?.manualCorrection && name !== 'Manual attendance') {
      unchanged++;
      continue;
    }
    if (!old) added++;
    else if (JSON.stringify(old) === JSON.stringify(row)) {
      unchanged++;
      continue;
    } else {
      if (old.store !== row.store)
        throw new Error(
          `Conflicting store for ${row.code} on ${row.date}. Review the source before replacing attendance.`,
        );
      updated++;
      revisions.push({ before: old, after: row });
    }
    map.set(key(row), row);
  }
  const coverage = { ...state.coverage };
  for (const row of incoming)
    if (
      !state.attendance.some(
        (a) => key(a) === key(row) && JSON.stringify(a) === JSON.stringify(row),
      )
    )
      coverage[row.date.slice(0, 7)] = false;
  const employees = [...state.employees];
  for (const row of incoming)
    if (included(row.role) && !employees.some((e) => e.code === row.code))
      employees.push({
        code: row.code,
        name: row.name,
        active: true,
        rates: [],
        aadhaar: false,
        bank: false,
        offerSent: false,
        offerReceived: false,
      });
  return {
    ...state,
    employees,
    coverage,
    attendance: [...map.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code),
    ),
    imports: [
      ...state.imports,
      {
        id: crypto.randomUUID(),
        name,
        at: new Date().toISOString(),
        added,
        updated,
        unchanged,
        revisions,
      },
    ],
  };
}
export function approve(state: State, month: string, revisionReason?: string): State {
  const previous = state.runs.find((r) => r.month === month);
  if (revisionReason !== undefined && (!previous || !revisionReason.trim()))
    throw new Error('An approved payroll and revision reason are required.');
  if (previous && revisionReason === undefined)
    throw new Error('This month is already approved. Its snapshot is preserved.');
  const lines = calculate(state, month);
  if (previous)
    for (const old of previous.lines) {
      if (
        !lines.some((l) => sameEmployee(state, l.code, old.code)) &&
        state.payments.some(
          (p) => p.month === month && sameEmployee(state, p.code, old.code) && !p.voidedAt,
        )
      )
        lines.push({
          ...old,
          base: 0,
          attendanceBonus: 0,
          performance: 0,
          other: 0,
          deduction: 0,
          advanceRecovery: 0,
          advanceRecoveries: [],
          net: 0,
          days: 0,
          fullDays: 0,
          issues: [],
          segments: ['No earnings in revised inputs; payment history retained.'],
        });
    }
  const missingRecovery = (state.advances ?? []).find(
    (a) =>
      a.schedule.some((i) => i.month === month) &&
      !lines.some((l) => sameEmployee(state, l.code, a.code)),
  );
  if (missingRecovery)
    throw new Error(
      `Advance recovery scheduled for ${missingRecovery.code}, but no eligible payroll exists. Reschedule the installment before approval.`,
    );
  if (!lines.length || lines.some((l) => l.issues.length))
    throw new Error('Resolve payroll issues before approval.');
  if (!state.coverage[month]) throw new Error('Confirm month-end attendance coverage first.');
  if (new Date(`${monthDates(month).at(-1)}T23:59:59+05:30`).getTime() >= Date.now())
    throw new Error('The payroll month has not ended yet.');
  return {
    ...state,
    runs: [
      ...state.runs.filter((r) => r.month !== month),
      {
        ...(previous
          ? {
              history: [...(previous.history ?? []), payrollVersion(previous)],
              revisionReason: revisionReason!.trim(),
            }
          : {}),
        month,
        lines: lines.map((line) => ({
          ...line,
          brandAllocations: salaryShares(
            state.employees.find((e) => sameEmployee(state, e.code, line.code)),
            month,
          ),
        })),
        approvedAt: new Date().toISOString(),
        due: dueDate(month),
        sourceRevision: state.revision,
        rules:
          'v3: FR_ imports or explicit manual payroll; payable days × dated wage; all monthly attendance salaries capped at one salary-month with short-month divisors and proportional dated-rate contributions; fixed monthly wages independent of attendance with no attendance bonus; 26+ full P days = ₹1,000 for eligible attendance-based staff.',
      },
    ],
  };
}
export function payrollVersion(run: Run): PayrollVersion {
  const { history, ...snapshot } = run;
  return { ...snapshot, revisionReason: snapshot.revisionReason ?? '' };
}
export function addPayment(state: State, payment: Payment): State {
  if (payment.voidedAt || payment.voidReason)
    throw new Error('New payments cannot contain void details.');
  const line = state.runs
    .find((r) => r.month === payment.month)
    ?.lines.find((l) => sameEmployee(state, l.code, payment.code));
  if (!line) throw new Error('Approve payroll before recording payments.');
  if (!payment.reference.trim() || !payment.date)
    throw new Error('Payment date and reference are required.');
  const paymentDate = new Date(payment.date + 'T00:00:00Z');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(payment.date) ||
    !Number.isFinite(paymentDate.getTime()) ||
    paymentDate.toISOString().slice(0, 10) !== payment.date ||
    payment.date > today
  )
    throw new Error('Enter a valid completed payment date, not a future date.');
  if (
    state.payments.some(
      (p) =>
        p.id === payment.id ||
        (!p.voidedAt &&
          p.reference.trim() === payment.reference.trim() &&
          sameEmployee(state, p.code, payment.code) &&
          p.month === payment.month),
    )
  )
    throw new Error('This payment is already recorded.');
  const paid = state.payments
    .filter(
      (p) => !p.voidedAt && sameEmployee(state, p.code, payment.code) && p.month === payment.month,
    )
    .reduce((n, p) => n + p.amount, 0);
  if (
    !Number.isSafeInteger(payment.amount) ||
    payment.amount <= 0 ||
    payment.amount > line.net - paid
  )
    throw new Error('Enter a positive amount no greater than the outstanding balance.');
  return { ...state, payments: [...state.payments, payment] };
}

export function voidPayment(state: State, id: string, reason: string): State {
  const payment = state.payments.find((p) => p.id === id);
  if (!payment) throw new Error('Payment not found. Reload records.');
  if (payment.voidedAt) throw new Error('This payment is already voided.');
  if (!reason.trim()) throw new Error('Enter a reason for voiding this payment.');
  return {
    ...state,
    payments: state.payments.map((p) =>
      p.id === id ? { ...p, voidedAt: new Date().toISOString(), voidReason: reason.trim() } : p,
    ),
  };
}
