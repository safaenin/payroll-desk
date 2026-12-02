import { sameEmployee } from './employeeIdentity';
import type { State } from './domain';

export type EmployeeDeletion = {
  id: string;
  code: string;
  codes?: string[];
  requestedAt: string;
  fileIds: string[];
  completedFileIds: string[];
};
export function deletionSummary(state: State, code: string) {
  return {
    attendance: state.attendance.filter((a) => sameEmployee(state, a.code, code)).length,
    payrolls: state.runs.filter((r) => r.lines.some((l) => sameEmployee(state, l.code, code)))
      .length,
    payments: state.payments.filter((p) => sameEmployee(state, p.code, code)).length,
    advances: (state.advances ?? []).filter((a) => sameEmployee(state, a.code, code)).length,
    documents: state.files.filter((f) => sameEmployee(state, f.code, code)).length,
  };
}
/** Remove only the target's records, preserving other employees in shared months. */
export function purgeEmployee(state: State, code: string): State {
  const matches = (value: string) =>
    sameEmployee(state, value, code) || Boolean(state.employeeDeletion?.codes?.includes(value));
  const fileIds = new Set([
    ...state.files.filter((f) => sameEmployee(state, f.code, code)).map((f) => f.id),
    ...(state.employeeDeletion?.code === code ? state.employeeDeletion.fileIds : []),
  ]);
  return {
    ...state,
    mergedEmployees: (state.mergedEmployees ?? []).filter((e) => !matches(e.code)),
    employees: state.employees.filter((e) => !matches(e.code)),
    attendance: state.attendance.filter((a) => !matches(a.code)),
    adjustments: Object.fromEntries(
      Object.entries(state.adjustments).map(([month, rows]) => [
        month,
        rows.filter((a) => !matches(a.code)),
      ]),
    ),
    runs: state.runs.map((r) => ({
      ...r,
      lines: r.lines.filter((l) => !matches(l.code)),
      ...(r.history
        ? {
            history: r.history.map((v) => ({
              ...v,
              lines: v.lines.filter((l) => !matches(l.code)),
            })),
          }
        : {}),
    })),
    payments: state.payments.filter((p) => !matches(p.code)),
    advances: (state.advances ?? []).filter((a) => !matches(a.code)),
    files: state.files.filter((f) => !matches(f.code)),
    fileDeletions: (state.fileDeletions ?? []).filter((d) => !fileIds.has(d.id)),
    imports: state.imports.map((i) => ({
      ...i,
      revisions: i.revisions.filter((r) => !matches(r.before.code) && !matches(r.after.code)),
    })),
  };
}
