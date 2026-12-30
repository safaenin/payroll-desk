import { activityExpiry } from '../src/team';
import { describe, it, expect } from 'vitest';
import { areas, noAccess, validAccess, type Permissions } from '../src/team';
import { emptyState, type State } from '../src/domain';
import { project, changes } from '../server/permissions';
import { emptyBusiness } from '../src/expenses';

function records() {
  const state: State = { ...emptyState(), revision: 5, business: emptyBusiness(), brandNotes: [] };
  state.employees = [
    {
      code: 'A01',
      name: 'Employee A',
      active: true,
      rates: [{ from: '2026-01-01', dailyMinor: 320050, bonusEligible: true, role: 'Sales' }],
      aadhaar: true,
      bank: true,
      offerSent: true,
      offerReceived: false,
    },
  ];
  state.business!.brands = [{ id: 'b1', name: 'Test shop' }];
  state.brandNotes = [
    {
      id: 'n1',
      brandId: 'b1',
      title: 'Test',
      body: 'Private test note',
      trashed: false,
      pinned: false,
      archived: false,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ];
  state.files = [
    {
      code: 'A01',
      id: 'doc1',
      name: 'Record',
      url: 'https://private.invalid/a',
      uploadedAt: '2026-01-01',
    },
  ];
  state.attendance = [
    {
      code: 'A01',
      name: 'Employee A',
      date: '2026-05-01',
      role: 'Sales',
      status: 'P',
      payable: 1,
      store: 'North',
      primaryStore: 'North',
    },
  ];
  return state;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
describe('role boundaries', () => {
  it('requires the two Payroll dependencies for either permission', () => {
    const p = noAccess();
    for (const access of [1, 2] as const) {
      p.Payroll = access;
      expect(validAccess({ ...p, Employees: 1 })).toBe(false);
      expect(validAccess({ ...p, Attendance: 2 })).toBe(false);
      expect(validAccess({ ...p, Employees: 1, Attendance: 1 })).toBe(true);
    }
  });
  it.each(areas)('limits %s to the granted area and protects read-only saves', (area) => {
    const state = records();
    const a: Permissions = { ...noAccess(), [area]: 1 };
    if (area === 'Payroll') Object.assign(a, { Attendance: 1, Employees: 1 });
    const filtered = clone(project(state, a));
    if (!a.Employees) expect(JSON.stringify(filtered)).not.toContain('320050');
    if (!a.Attendance) expect(filtered.attendance).toEqual([]);
    if (!a.Notes) expect(filtered.brandNotes).toEqual([]);
    if (!a.Documents) expect(filtered.files).toEqual([]);
    expect(JSON.stringify(filtered)).not.toContain('private.invalid');
    expect(() => changes(state, filtered, a, area)).toThrow();
    expect(changes(state, filtered, { ...a, [area]: 2 }, area)).toEqual([]);
  });
  it('allows corrections but denies writes in other areas and note deletion', () => {
    const state = records(),
      a = { ...noAccess(), Notes: 2 as const, Attendance: 1 as const };
    const projected = clone(project(state, a));
    const next = clone(projected);
    next.brandNotes![0].title = 'Updated note';
    expect(changes(state, next, a, 'Notes').map(([k]) => k)).toEqual(['brandNotes/n1']);
    next.attendance[0].status = 'A';
    expect(() => changes(state, next, a, 'Notes')).toThrow();
    expect(() => changes(state, { ...projected, brandNotes: [] }, a, 'Notes')).toThrow();
    const trashed = clone(projected);
    trashed.brandNotes![0].trashed = true;
    expect(() => changes(state, trashed, a, 'Notes')).toThrow();
  });
  it('prevents direct deletion, cross-area changes and file injection', () => {
    const state = records(),
      a: Permissions = { ...noAccess(), Employees: 2, Attendance: 2, Documents: 2 };
    const safe = clone(project(state, a));
    expect(() => changes(state, { ...safe, employees: [] }, a, 'Employees')).toThrow();
    expect(() => changes(state, { ...safe, files: [] }, a, 'Documents')).toThrow();
    expect(() =>
      changes(
        state,
        {
          ...safe,
          files: [...safe.files, { ...safe.files[0], id: 'x', url: 'https://other.invalid' }],
        },
        a,
        'Documents',
      ),
    ).toThrow();
    expect(() => changes(state, { ...safe, attendance: [] }, a, 'Attendance')).toThrow();
    expect(() =>
      changes(
        state,
        { ...safe, files: [...safe.files, { ...safe.files[0], id: '../employees/bob' }] },
        a,
        'Documents',
      ),
    ).toThrow();
  });
});

describe('role editor validation', () => {
  it('rejects write-only payroll, malformed roles and missing areas', () => {
    expect(validAccess({ ...noAccess(), Payroll: 2 })).toBe(false);
    expect(validAccess({ ...noAccess(), Payroll: 2, Attendance: 1, Employees: 1 })).toBe(true);
    expect(validAccess({ Attendance: 2 } as Permissions)).toBe(false);
  });
});

it('retains February 29 activity through the following February', () => {
  expect(activityExpiry(new Date('2024-02-29T11:00:00Z')).toISOString()).toBe(
    '2025-02-28T11:00:00.000Z',
  );
});
