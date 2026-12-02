import { describe, expect, it } from 'vitest';
import { mergeEmployees } from './employeeMerge';
import { employeeCode } from './employeeIdentity';
import {
  addPayment,
  approve,
  calculate,
  emptyState,
  mergeAttendance,
  type Attendance,
  type Employee,
  type State,
} from './domain';
import { recoveriesFor, saveAdvance } from './advances';
import { requestDocumentDeletion } from './documents';
import { purgeEmployee } from './employeeDeletion';
const person = (code: string): Employee => ({
  code,
  name: 'Sagar Devi',
  active: true,
  rates: [],
  aadhaar: false,
  bank: false,
  offerSent: false,
  offerReceived: false,
});
const row = (code: string, date = '2026-09-01'): Attendance => ({
  code,
  name: 'Sagar Devi',
  date,
  role: 'FR_Associate',
  status: 'P',
  payable: 1,
  store: 'Store',
  primaryStore: 'Store',
});
function fixture(): State {
  const s = emptyState();
  s.employees = [
    {
      ...person('OLD'),
      manualPayroll: true,
      bankType: 'SBI',
      rates: [
        { from: '2026-01-01', role: 'FR_Associate', dailyMinor: 50000, bonusEligible: false },
      ],
    },
    person('NEW'),
  ];
  s.attendance = [row('OLD'), row('NEW', '2026-09-02')];
  s.coverage['2026-09'] = true;
  return s;
}
const merge = (s: State) => mergeEmployees(s, 'OLD', 'NEW', 'OLD', 'New attendance code');
describe('employee merge', () => {
  it('keeps the current code, previous identity and audit, preserves wages, and clears coverage', () => {
    const s = fixture(),
      before = structuredClone(s),
      next = merge(s);
    expect(s).toEqual(before);
    expect(next.employees).toHaveLength(1);
    expect(next.employees[0]).toMatchObject({ code: 'NEW', bankType: 'SBI', manualPayroll: false });
    expect(next.employees[0].rates).toEqual(s.employees[0].rates);
    expect(next.mergedEmployees?.[0]).toMatchObject({
      code: 'OLD',
      mergedInto: 'NEW',
      mergeReason: 'New attendance code',
      mergeTargetBefore: s.employees[1],
    });
    expect(employeeCode(next, 'OLD')).toBe('NEW');
    expect(next.coverage['2026-09']).toBe(false);
    expect(calculate(next, '2026-09')).toHaveLength(1);
    expect(calculate(next, '2026-09')[0].base).toBe(100000);
  });
  it('routes repeat imports from either code to the existing employee', () => {
    let next = merge(fixture());
    next = mergeAttendance(next, [row('OLD')], 'old.xlsx');
    next = mergeAttendance(next, [row('NEW')], 'new.xlsx');
    expect(next.employees).toHaveLength(1);
    expect(next.attendance).toHaveLength(2);
    expect(next.attendance.every((r) => r.code === 'NEW')).toBe(true);
  });
  it('deduplicates matching days and retains manual correction protection', () => {
    const s = fixture();
    s.attendance = [
      { ...row('OLD'), store: 'Manual', manualCorrection: { reason: 'Reviewed', at: 'now' } },
      row('NEW'),
    ];
    const next = merge(s);
    expect(next.attendance).toHaveLength(1);
    expect(next.attendance[0].manualCorrection?.reason).toBe('Reviewed');
    expect(
      mergeAttendance(next, [{ ...row('NEW'), payable: 0, status: 'A' }], 'report').attendance[0]
        .payable,
    ).toBe(1);
  });
  it.each(['payable', 'role', 'store'] as const)(
    'rejects conflicting attendance %s without mutation',
    (key) => {
      const s = fixture();
      s.attendance = [row('OLD'), { ...row('NEW'), [key]: key === 'payable' ? 0 : 'Different' }];
      const before = structuredClone(s);
      expect(() => merge(s)).toThrow(/Conflicting attendance/);
      expect(s).toEqual(before);
    },
  );
  it('rejects conflicting wages, adjustments and duplicate approved payroll', () => {
    const s = fixture();
    s.employees[1].rates = [{ ...s.employees[0].rates[0], dailyMinor: 90000 }];
    expect(() => merge(s)).toThrow('Conflicting wage');
    s.employees[1].rates = [];
    s.adjustments['2026-09'] = ['OLD', 'NEW'].map((code) => ({
      code,
      performance: 1,
      other: 0,
      deduction: 0,
      note: '',
    }));
    expect(() => merge(s)).toThrow('salary adjustments');
    s.adjustments = {};
    const line = calculate(
      { ...s, employees: s.employees.map((e) => ({ ...e, manualPayroll: false })) },
      '2026-09',
    )[0];
    s.runs = [
      {
        month: '2026-09',
        approvedAt: 'now',
        due: '2026-10-08',
        sourceRevision: 0,
        rules: '',
        lines: [
          { ...line, code: 'OLD' },
          { ...line, code: 'NEW' },
        ],
      },
    ];
    expect(() => merge(s)).toThrow('Both profiles have approved payroll');
  });
  it('preserves approved runs and payments while preventing double payment after revision', () => {
    const s = fixture();
    s.employees[0].manualPayroll = false;
    s.attendance = [row('OLD')];
    const approved = approve(s, '2026-09');
    const paid = addPayment(approved, {
      id: 'p',
      code: 'OLD',
      month: '2026-09',
      amount: 20000,
      date: '2026-10-08',
      reference: 'p1',
    });
    const next = merge(paid);
    expect(next.runs).toEqual(paid.runs);
    expect(next.payments).toEqual(paid.payments);
    const revised = approve(
      { ...next, coverage: { '2026-09': true } },
      '2026-09',
      'Employee code linked',
    );
    expect(revised.runs[0].lines).toHaveLength(1);
    expect(revised.runs[0].lines[0].code).toBe('NEW');
    expect(revised.runs[0].history?.[0].lines[0].code).toBe('OLD');
    expect(() =>
      addPayment(revised, {
        id: 'p2',
        code: 'NEW',
        month: '2026-09',
        amount: 40000,
        date: '2026-10-08',
        reference: 'p2',
      }),
    ).toThrow('outstanding');
    expect(
      addPayment(revised, {
        id: 'p2',
        code: 'NEW',
        month: '2026-09',
        amount: 30000,
        date: '2026-10-08',
        reference: 'p2',
      }).payments,
    ).toHaveLength(2);
  });
  it('preserves advances and links recovery and schedule edits through old codes', () => {
    const s = fixture();
    s.advances = [
      {
        id: 'a',
        code: 'OLD',
        amount: 40000,
        paidOn: '2026-08-01',
        reference: 'a1',
        note: '',
        createdAt: 'now',
        schedule: [{ month: '2026-09', amount: 20000 }],
      },
    ];
    const next = merge(s);
    expect(next.advances).toEqual(s.advances);
    expect(recoveriesFor(next, 'NEW', '2026-09')).toEqual([{ advanceId: 'a', amount: 20000 }]);
    expect(saveAdvance(next, { ...s.advances[0], schedule: [] }).advances?.[0].code).toBe('OLD');
  });
  it('preserves document IDs and updates the merged checklist when the last file is removed', () => {
    const s = fixture();
    s.employees[0].aadhaar = true;
    s.files = [
      {
        id: 'f',
        code: 'OLD',
        name: 'ID',
        url: 'drive',
        uploadedAt: 'now',
        documentType: 'aadhaar',
      },
    ];
    const next = merge(s);
    expect(next.files).toEqual(s.files);
    expect(requestDocumentDeletion(next, 'f').employees[0].aadhaar).toBe(false);
  });
  it('resolves chained merges and purges all linked identities', () => {
    let next = merge(fixture());
    next.employees.push(person('LATEST'));
    next = mergeEmployees(next, 'NEW', 'LATEST', 'NEW', 'Second change');
    expect(employeeCode(next, 'OLD')).toBe('LATEST');
    const deleted = purgeEmployee(next, 'LATEST');
    expect(deleted.employees).toHaveLength(0);
    expect(deleted.mergedEmployees).toHaveLength(0);
    expect(deleted.attendance).toHaveLength(0);
  });
  it('rejects invalid identity, missing reason and pending cleanup', () => {
    expect(() => mergeEmployees(fixture(), 'OLD', 'OLD', 'OLD', 'why')).toThrow('different');
    expect(() => mergeEmployees(fixture(), 'OLD', 'NEW', 'OLD', ' ')).toThrow('reason');
    const s = fixture();
    s.fileDeletions = [{ id: 'f', status: 'pending', requestedAt: 'now' }];
    expect(() => merge(s)).toThrow('deletions');
  });
});

it('keeps a checklist complete until documents under both codes have been removed', () => {
  const s = fixture();
  s.files = ['OLD', 'NEW'].map((code) => ({
    id: code,
    code,
    name: 'ID',
    url: 'drive',
    uploadedAt: 'now',
    documentType: 'aadhaar',
  }));
  s.employees[0].aadhaar = true;
  const next = requestDocumentDeletion(merge(s), 'OLD');
  expect(next.employees[0].aadhaar).toBe(true);
  expect(requestDocumentDeletion(next, 'NEW').employees[0].aadhaar).toBe(false);
});
it('preserves independent advances sharing a reference and still permits schedule edits', () => {
  const s = fixture();
  s.advances = ['OLD', 'NEW'].map((code) => ({
    id: code,
    code,
    amount: 10000,
    paidOn: '2026-08-01',
    reference: 'cash',
    note: '',
    createdAt: 'now',
    schedule: [],
  }));
  const next = merge(s);
  const edited = saveAdvance(next, {
    ...s.advances[0],
    schedule: [{ month: '2026-09', amount: 10000 }],
  });
  expect(edited.advances).toHaveLength(2);
  expect(recoveriesFor(edited, 'NEW', '2026-09')).toEqual([{ advanceId: 'OLD', amount: 10000 }]);
});
it('records before/after attendance evidence and leaves other employees unchanged', () => {
  const s = fixture();
  s.employees.push(person('OTHER'));
  s.attendance.push(row('OTHER'));
  const next = merge(s);
  expect(next.imports.at(-1)?.revisions).toHaveLength(2);
  expect(next.imports.at(-1)?.revisions[0]).toMatchObject({
    before: { code: 'OLD' },
    after: { code: 'NEW' },
  });
  expect(next.employees.find((e) => e.code === 'OTHER')).toEqual(s.employees[2]);
  expect(next.attendance.find((e) => e.code === 'OTHER')).toEqual(s.attendance[2]);
});

it('protects earlier manually entered days when switching to attendance reports', () => {
  const s = fixture();
  s.attendance = [{ ...row('OLD'), store: 'Manual', primaryStore: 'Manual' }];
  const next = merge(s);
  expect(next.attendance[0].manualCorrection?.reason).toContain('preserved during merge');
  const imported = mergeAttendance(
    next,
    [{ ...row('NEW'), status: 'A', payable: 0 }],
    'new report',
  );
  expect(imported.attendance[0].payable).toBe(1);
});
