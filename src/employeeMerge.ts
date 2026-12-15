import type { Attendance, Employee, State } from './domain';
import { sameEmployee } from './employeeIdentity';

const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );

/** Pure, all-or-nothing merge. Financial facts and document links stay untouched. */
export function mergeEmployees(
  state: State,
  sourceCode: string,
  targetCode: string,
  profileCode: string,
  reason: string,
  manualPayroll = false,
): State {
  if (state.employeeDeletion || state.fileDeletions?.some((d) => d.status === 'pending'))
    throw new Error('Finish pending deletions before merging employees.');
  const source = state.employees.find((e) => e.code === sourceCode);
  const target = state.employees.find((e) => e.code === targetCode);
  if (!source || !target || sourceCode === targetCode)
    throw new Error('Select two different current employee profiles.');
  if (![sourceCode, targetCode].includes(profileCode))
    throw new Error('Choose the profile to keep.');
  if (source.active !== target.active)
    throw new Error(
      'The profiles have different employment statuses. Review active/inactive status before merging.',
    );
  if (!reason.trim()) throw new Error('Enter a reason for the merge.');
  const affected = (code: string) =>
    sameEmployee(state, code, sourceCode) || sameEmployee(state, code, targetCode);
  for (const run of state.runs)
    if (run.lines.filter((l) => affected(l.code)).length > 1)
      throw new Error(
        `Both profiles have approved payroll in ${run.month}. Resolve the duplicate payroll entries before merging.`,
      );
  const rates = new Map<string, Employee['rates'][number]>();
  for (const rate of [...source.rates, ...target.rates]) {
    const old = rates.get(rate.from);
    if (old && stable(old) !== stable(rate))
      throw new Error(
        `Conflicting wage records on ${rate.from}. Review and align the wage histories before merging.`,
      );
    rates.set(rate.from, rate);
  }
  const rows = new Map<string, Attendance>();
  for (const original of state.attendance) {
    const row = affected(original.code)
      ? {
          ...original,
          code: targetCode,
          ...(original.store === 'Manual' && !original.manualCorrection
            ? {
                manualCorrection: {
                  reason: `Manual attendance preserved during merge: ${reason.trim()}`,
                  at: new Date().toISOString(),
                },
              }
            : {}),
        }
      : original;
    const key = `${row.code}/${row.date}`;
    const old = rows.get(key);
    if (old) {
      const facts = (r: Attendance) => ({ role: r.role, status: r.status, payable: r.payable });
      if (stable(facts(old)) !== stable(facts(row)))
        throw new Error(
          `Conflicting attendance on ${row.date}. Correct that date in Attendance before merging.`,
        );
      if (old.store !== row.store && old.store !== 'Manual' && row.store !== 'Manual')
        throw new Error(`Conflicting attendance stores on ${row.date}. Review before merging.`);
      // Preserve a manual correction's protection against subsequent imports.
      rows.set(
        key,
        row.manualCorrection
          ? row
          : old.manualCorrection
            ? old
            : row.store === 'Manual'
              ? old
              : row,
      );
    } else rows.set(key, row);
  }
  const adjustments = Object.fromEntries(
    Object.entries(state.adjustments).map(([month, entries]) => {
      const matching = entries.filter((a) => affected(a.code));
      if (matching.length > 1)
        throw new Error(
          `Both profiles have salary adjustments in ${month}. Consolidate them before merging.`,
        );
      return [
        month,
        entries.map((a) =>
          affected(a.code) ? { ...a, code: targetCode, promotionReview: '' } : a,
        ),
      ];
    }),
  );
  const profile = profileCode === sourceCode ? source : target;
  const alternate = profileCode === sourceCode ? target : source;
  if (source.exits?.length && target.exits?.length && stable(source.exits) !== stable(target.exits))
    throw new Error(
      'Both profiles have different employment histories. Review their employment status before merging.',
    );
  if (
    source.brandHistory?.length &&
    target.brandHistory?.length &&
    stable(source.brandHistory) !== stable(target.brandHistory)
  )
    throw new Error(
      'Both profiles have different salary brand histories. Align them before merging.',
    );
  const merged: Employee = {
    ...profile,
    code: targetCode,
    manualPayroll,
    rates: [...rates.values()].sort((a, b) => a.from.localeCompare(b.from)),
    aadhaar: source.aadhaar || target.aadhaar,
    bank: source.bank || target.bank,
    offerSent: source.offerSent || target.offerSent,
    offerReceived: source.offerReceived || target.offerReceived,
    ...(profile.exits?.length || alternate.exits?.length
      ? { exits: profile.exits?.length ? profile.exits : alternate.exits }
      : {}),
    ...(source.exitCorrections?.length || target.exitCorrections?.length
      ? { exitCorrections: [...(source.exitCorrections ?? []), ...(target.exitCorrections ?? [])] }
      : {}),
    ...(profile.brandHistory?.length || alternate.brandHistory?.length
      ? {
          brandHistory: profile.brandHistory?.length
            ? profile.brandHistory
            : alternate.brandHistory,
        }
      : {}),
    wageCorrections: [...(source.wageCorrections ?? []), ...(target.wageCorrections ?? [])],
  };
  const coverage = { ...state.coverage };
  for (const row of state.attendance)
    if (affected(row.code)) coverage[row.date.slice(0, 7)] = false;
  return {
    ...state,
    coverage,
    adjustments,
    imports: [
      ...state.imports,
      {
        id: crypto.randomUUID(),
        name: 'Employee record merge',
        at: new Date().toISOString(),
        added: 0,
        updated: state.attendance.filter((r) => affected(r.code)).length,
        unchanged: state.attendance.filter((r) => !affected(r.code)).length,
        revisions: state.attendance
          .filter((r) => affected(r.code))
          .map((before) => ({ before, after: rows.get(`${targetCode}/${before.date}`)! })),
      },
    ],
    employees: state.employees
      .filter((e) => e.code !== sourceCode && e.code !== targetCode)
      .concat(merged),
    mergedEmployees: [
      ...(state.mergedEmployees ?? []),
      {
        ...source,
        mergedInto: targetCode,
        mergeReason: reason.trim(),
        mergedAt: new Date().toISOString(),
        mergeTargetBefore: target,
      },
    ],
    attendance: [...rows.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code),
    ),
  };
}
