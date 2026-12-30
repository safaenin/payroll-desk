import { approve, addPayment, voidPayment } from '../src/domain.ts';
import { saveAdvance } from '../src/advances.ts';
import { validateExpense } from '../src/expenses.ts';
import type { State } from '../src/domain.ts';
import type { Area, Permissions } from '../src/team.ts';
import { groupDocuments, workspaceGroups, workspaceState } from '../src/workspaceData.ts';
import { isDeepStrictEqual as equal } from 'node:util';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';

export class Problem extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(
  value: unknown,
  message = 'You do not have permission for this action.',
  status = 403,
): asserts value {
  if (!value) throw new Problem(message, status);
}
const owners: Record<string, Area> = {
  employees: 'Employees',
  attendance: 'Attendance',
  imports: 'Attendance',
  settings: 'Attendance',
  adjustments: 'Payroll',
  runs: 'Payroll',
  payments: 'Payroll',
  advances: 'Advances',
  files: 'Documents',
  businessBrands: 'Expenses',
  businessRegistrations: 'Expenses',
  businessExpenses: 'Expenses',
  businessRecurrences: 'Expenses',
  brandNotes: 'Notes',
};
export async function workspace(tx: Transaction, root: DocumentReference, access: Permissions) {
  const meta = (await tx.get(root.collection('meta').doc('revision'))).data();
  check(
    !meta?.employeeDeletion && !meta?.expenseDeletion,
    'An admin is completing a deletion. Try again shortly.',
    409,
  );
  const entries = await Promise.all(
    workspaceGroups.map(async (group) => {
      const needed =
        access[owners[group]] ||
        (group === 'employees' &&
          (access.Attendance || access.Documents || access.Advances || access.Expenses)) ||
        (group === 'businessBrands' && access.Notes) ||
        (group === 'fileDeletions' && access.Documents) ||
        (group === 'runs' && access.Advances);
      const docs = needed ? (await tx.get(root.collection(group))).docs : [];
      return [group, docs.map((d) => ({ id: d.id, data: d.data() }))];
    }),
  );
  return workspaceState(Object.fromEntries(entries), meta?.value ?? 0);
}
export function project(state: State, a: Permissions): State {
  const employees = a.Employees
    ? state.employees
    : !(a.Attendance || a.Advances || a.Expenses || a.Documents)
      ? []
      : state.employees.map(({ code, name }) => ({
          code,
          name,
          active: true,
          rates: [],
          aadhaar: false,
          bank: false,
          offerSent: false,
          offerReceived: false,
        }));
  const business = state.business!;
  const removed = new Set(state.fileDeletions?.map((f) => f.id));
  return {
    revision: state.revision,
    employees,
    mergedEmployees: a.Employees ? state.mergedEmployees : [],
    attendance: a.Attendance ? state.attendance : [],
    coverage: a.Attendance ? state.coverage : {},
    imports: a.Attendance ? state.imports : [],
    adjustments: a.Payroll ? state.adjustments : {},
    runs: a.Payroll
      ? state.runs
      : a.Advances
        ? (state.runs.map((r) => ({
            month: r.month,
            lines: r.lines.map((l) => ({ advanceRecoveries: l.advanceRecoveries ?? [] })),
          })) as State['runs'])
        : [],
    payments: a.Payroll ? state.payments : [],
    advances: a.Advances
      ? state.advances
      : a.Payroll
        ? (state.advances?.map(({ id, code, schedule }) => ({
            id,
            code,
            schedule,
          })) as State['advances'])
        : [],
    ...(a.Payroll
      ? {
          attendanceBonusExclusions: state.attendanceBonusExclusions,
          attendanceBonusExactMatch: state.attendanceBonusExactMatch,
        }
      : {}),
    files: a.Documents
      ? state.files.filter((f) => !removed.has(f.id)).map((f) => ({ ...f, url: '#company-file' }))
      : [],
    business: a.Expenses
      ? {
          ...business,
          expenses: business.expenses.map((e) => ({
            ...e,
            invoices: e.invoices.map((i) => ({ ...i, url: '#company-file' })),
          })),
        }
      : {
          brands: a.Notes ? business.brands.map(({ name, id }) => ({ name, id })) : [],
          registrations: [],
          expenses: [],
          recurrences: [],
        },
    brandNotes: a.Notes ? state.brandNotes : [],
  };
}
function preserves(rows: any[], next: any[], field: string) {
  check(
    Array.isArray(next) &&
      new Set(next.map((r) => r[field])).size === next.length &&
      rows.every((r) => next.some((n) => n[field] === r[field])),
    'Only admins can remove records.',
    403,
  );
}
export function changes(state: State, next: State, access: Permissions, area: Area) {
  check(access[area] === 2);
  check(!access.Payroll || (access.Employees && access.Attendance));
  check(
    next && Array.isArray(next.employees) && Array.isArray(next.attendance),
    'Invalid workspace update.',
    400,
  );
  check(
    next.revision === state.revision,
    'Another session made changes. Reload before saving.',
    409,
  );
  const visible = project(state, access);
  const before = groupDocuments(JSON.parse(JSON.stringify(visible))),
    after = groupDocuments(next);
  if (area === 'Employees') {
    for (const profile of next.employees) {
      const original = visible.employees.find((e) => e.code === profile.code);
      if (original) {
        for (const arr of Object.keys(original) as (keyof typeof original)[]) {
          const prior = original[arr],
            updated = profile[arr];
          if (Array.isArray(prior))
            check(
              Array.isArray(updated) && updated.length >= prior.length,
              'Only admins can remove employee history.',
            );
        }
      }
    }
  }
  check(
    Object.keys(before).every((k) => Object.hasOwn(after, k)),
    'Only admins can delete records.',
  );
  const edits = Object.entries(after).filter(([path, data]) => !equal(before[path], data));
  check(edits.length <= 450, 'Split this update into smaller batches.', 400);
  const employees = new Set(state.employees.map((e) => e.code));
  check(
    new Set(next.employees.map((e) => e.code)).size === next.employees.length,
    'Use distinct employee codes.',
    400,
  );
  for (const [path, value] of edits) {
    const [group, id, ...extra] = path.split('/'),
      old = before[path] as any,
      row = value as any;
    check(
      Object.hasOwn(owners, group) &&
        (owners[group] === area ||
          (area === 'Payroll' && group === 'settings' && id === 'coverage') ||
          (area === 'Attendance' && group === 'employees' && access.Employees === 2)) &&
        !!id &&
        !extra.length &&
        !['.', '..'].includes(id) &&
        !/^__.*__$/.test(id),
    );
    check(JSON.stringify(value).length < 900000, 'Record too large.', 400);
    if (group === 'employees' && area === 'Attendance')
      check(
        encodeURIComponent(row.code) === id &&
          access.Employees === 2 &&
          !old &&
          row.code &&
          row.name?.trim() &&
          Array.isArray(row.rates) &&
          !row.rates.length &&
          !row.mergedInto,
      );
    else if (group === 'employees')
      check(
        encodeURIComponent(row.code) === id &&
          !row.mergedInto &&
          !old?.mergedInto &&
          row.code?.trim() &&
          row.name?.trim() &&
          Array.isArray(row.rates) &&
          row.rates.every(
            (rate: any) =>
              typeof rate.role === 'string' &&
              rate.role.trim() &&
              typeof rate.from === 'string' &&
              Number.isSafeInteger(rate.dailyMinor),
          ),
      );
    else if (group === 'attendance') {
      check(/^\d{4}-\d{2}$/.test(id) && Array.isArray(row.rows) && row.rows.length > 0);
      const key = (r: any) => r.code + '|' + r.date;
      const keys = new Set(row.rows.map(key));
      if (state.coverage[id])
        check(
          next.coverage[id] === false,
          'Changing attendance must reopen attendance coverage.',
          409,
        );
      check(
        keys.size === row.rows.length && (old?.rows ?? []).every((r: any) => keys.has(key(r))),
        'Imports cannot remove attendance records.',
      );
      for (const r of row.rows) {
        check(
          typeof r.code === 'string' &&
            r.code &&
            /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
            r.date.startsWith(id + '-') &&
            typeof r.role === 'string' &&
            typeof r.name === 'string' &&
            Number.isFinite(r.payable) &&
            r.payable >= 0 &&
            r.payable <= 1,
        );
        if (!employees.has(r.code) && !old?.rows.some((v: any) => equal(v, r)))
          check(
            access.Employees === 2 && next.employees.some((e) => e.code === r.code),
            'Unknown employee code. Ask an admin to create the profile first.',
          );
      }
    } else if (group === 'settings')
      check(
        id === 'coverage' &&
          Object.keys(old ?? {}).every((k) => Object.hasOwn(row, k)) &&
          Object.keys(row).every(
            (k) =>
              /^\d{4}-\d{2}$/.test(k) &&
              typeof row[k] === 'boolean' &&
              (area === 'Payroll' || row[k] === old?.[k] || row[k] === false),
          ),
      );
    else if (group === 'imports') check(!old && row.id === id && Array.isArray(row.revisions));
    else if (group === 'adjustments') preserves(old?.rows ?? [], row.rows, 'code');
    else if (group === 'runs') {
      check(row.month === id && Array.isArray(row.lines) && /^\d{4}-\d{2}$/.test(id));
      check(
        state.coverage[id] && next.coverage[id],
        'Confirm attendance coverage before approval.',
        400,
      );
      const approved = approve(state, id, old ? row.revisionReason : undefined).runs.find(
        (r) => r.month === id,
      )!;
      if (old) preserves(old.lines, row.lines, 'code');
      check(
        equal({ ...approved, approvedAt: row.approvedAt }, row),
        'Payroll changed. Reload and review the calculated amounts.',
        409,
      );
      row.approvedAt = approved.approvedAt;
    } else if (group === 'payments') {
      check(id === row.id && row.amount > 0);
      if (old) {
        const voided = voidPayment(state, id, row.voidReason).payments.find((p) => p.id === id)!;
        check(equal({ ...voided, voidedAt: row.voidedAt }, row));
        row.voidedAt = voided.voidedAt;
      } else addPayment(state, row);
    } else if (group === 'advances') {
      check(row.id === id && employees.has(row.code));
      saveAdvance(state, row);
    } else if (group === 'files') {
      check(!old && employees.has(row.code) && row.id === id && row.url === '#company-file');
      row.url = 'https://drive.google.com/file/d/' + row.id + '/view';
    } else if (group === 'brandNotes')
      check(
        typeof row.title === 'string' &&
          typeof row.body === 'string' &&
          row.title.length <= 120 &&
          row.body.length <= 20000 &&
          (row.title.trim() || row.body.trim()) &&
          typeof row.trashed === 'boolean' &&
          (!old || old.createdAt === row.createdAt) &&
          row.id === id &&
          (!row.trashed || old?.trashed) &&
          state.business!.brands.some((b) => b.id === row.brandId),
      );
    else if (group === 'businessExpenses') {
      check(!row.deletion && !old?.deletion && row.id === id);
      validateExpense(row, state.business!);
      preserves(old?.payments ?? [], row.payments, 'id');
      for (const payment of old?.payments ?? [])
        check(row.payments.some((p: any) => equal(p, payment)));
      preserves(old?.invoices ?? [], row.invoices, 'id');
      for (const i of row.invoices) check(i.url === '#company-file');
      const original = state.business!.expenses.find((e) => e.id === id);
      for (const invoice of row.invoices) {
        const existing = original?.invoices.find((i) => i.id === invoice.id);
        if (existing) {
          check(equal({ ...existing, url: '#company-file' }, invoice));
          invoice.url = existing.url;
        } else invoice.url = 'https://drive.google.com/file/d/' + invoice.id + '/view';
      }
    } else {
      check(row.id === id);
      if (group === 'businessRecurrences') {
        check(
          !row.template?.deletion &&
            Array.isArray(row.template.invoices) &&
            row.template.invoices.length === 0,
        );
      }
      if (group === 'businessRecurrences' && old)
        check(
          !row.template?.deletion && !(old.status !== 'cancelled' && row.status === 'cancelled'),
        );
    }
  }
  return edits;
}
