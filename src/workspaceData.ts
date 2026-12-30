import type { State } from './domain';
import { emptyBusiness } from './expenses.ts';
export function groupDocuments(state: State): Record<string, unknown> {
  const docs: Record<string, unknown> = {};
  const business = state.business ?? emptyBusiness();
  for (const [group, rows] of Object.entries({
    businessBrands: business.brands,
    businessRegistrations: business.registrations,
    businessExpenses: business.expenses,
    businessRecurrences: business.recurrences,
  }))
    for (const row of rows) docs[`${group}/${row.id}`] = row;
  for (const note of state.brandNotes ?? []) docs[`brandNotes/${note.id}`] = note;
  for (const d of state.fileDeletions ?? []) docs[`fileDeletions/${d.id}`] = d;
  for (const a of state.advances ?? []) docs[`advances/${a.id}`] = a;
  for (const e of [...state.employees, ...(state.mergedEmployees ?? [])])
    docs[`employees/${encodeURIComponent(e.code)}`] = e;
  for (const month of new Set(state.attendance.map((a) => a.date.slice(0, 7))))
    docs[`attendance/${month}`] = {
      rows: state.attendance.filter((a) => a.date.startsWith(month)),
    };
  for (const [month, rows] of Object.entries(state.adjustments))
    docs[`adjustments/${month}`] = { rows };
  for (const r of state.runs) docs[`runs/${r.month}`] = r;
  for (const p of state.payments) docs[`payments/${p.id}`] = p;
  for (const f of state.files) docs[`files/${f.id}`] = f;
  for (const i of state.imports) docs[`imports/${i.id}`] = i;
  docs['settings/coverage'] = state.coverage;
  if (state.attendanceBonusExclusions !== undefined)
    docs['settings/attendanceBonus'] = {
      excludedRoles: state.attendanceBonusExclusions,
      exactMatch: state.attendanceBonusExactMatch ?? false,
    };
  return docs;
}
export const workspaceGroups = [
  'employees',
  'attendance',
  'adjustments',
  'runs',
  'payments',
  'files',
  'imports',
  'settings',
  'advances',
  'fileDeletions',
  'businessBrands',
  'businessRegistrations',
  'businessExpenses',
  'businessRecurrences',
  'brandNotes',
];

export function workspaceState(
  data: Record<string, { id: string; data: any }[]>,
  after: number,
  metadata?: { employeeDeletion?: unknown },
) {
  return {
    business: {
      brands: data.businessBrands.map((d) => d.data),
      registrations: data.businessRegistrations.map((d) => d.data),
      expenses: data.businessExpenses.map((d) => d.data),
      recurrences: data.businessRecurrences.map((d) => d.data),
    },
    brandNotes: data.brandNotes.map((d) => d.data),
    revision: after,
    employeeDeletion: metadata?.employeeDeletion ?? null,
    fileDeletions: data.fileDeletions.map((d) => d.data),
    advances: data.advances.map((d) => d.data),
    employees: data.employees.map((d) => d.data).filter((e) => !e.mergedInto),
    mergedEmployees: data.employees.map((d) => d.data).filter((e) => e.mergedInto),
    attendance: data.attendance.flatMap((d) => d.data.rows),
    adjustments: Object.fromEntries(data.adjustments.map((d) => [d.id, d.data.rows])),
    runs: data.runs.map((d) => d.data),
    payments: data.payments.map((d) => d.data),
    files: data.files.map((d) => d.data),
    imports: data.imports.map((d) => d.data),
    ...(data.settings.find((d) => d.id === 'attendanceBonus')
      ? {
          attendanceBonusExactMatch:
            data.settings.find((d) => d.id === 'attendanceBonus')!.data.exactMatch === true,
          attendanceBonusExclusions: data.settings.find((d) => d.id === 'attendanceBonus')!.data
            .excludedRoles,
        }
      : {}),
    coverage: data.settings.find((d) => d.id === 'coverage')?.data ?? {},
  } as State;
}
