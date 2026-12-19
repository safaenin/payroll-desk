import { expect, it } from 'vitest';
import { expenseMonthLabel, expenseMonthRange, selectedExpenseMonth } from './expensePeriod';
import { emptyBusiness, expenseSummary, type Expense } from './expenses';
it('selects full calendar months including leap years and December boundaries', () => {
  expect(expenseMonthRange('2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  expect(expenseMonthRange('2026-02').to).toBe('2026-02-28');
  expect(expenseMonthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  expect(() => expenseMonthRange('2026-13')).toThrow();
});
it('distinguishes a whole month from a custom range and all dates', () => {
  expect(selectedExpenseMonth('2026-12-01', '2026-12-31')).toBe('2026-12');
  expect(selectedExpenseMonth('2026-12-01', '2026-12-19')).toBe('');
  expect(selectedExpenseMonth('', '')).toBe('');
  expect(expenseMonthLabel('2026-12')).toBe('December 2026');
});
it('includes last-day purchases and excludes neighboring months', () => {
  const b = emptyBusiness();
  b.expenses = ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01'].map(
    (date, i) =>
      ({
        id: String(i),
        description: 'Example expense',
        supplier: 'Example supplier',
        invoiceNumber: '',
        category: 'Other',
        registrationId: 'r',
        invoices: [],
        gstPeriod: '',
        employeeCode: '',
        notes: '',
        review: false,
        date,
        amount: 10000,
        gst: 0,
        allocations: [{ brandId: 'b', amount: 10000 }],
        payments: [],
        gstStatus: 'not-applicable',
        invoiceStatus: 'none',
      }) as Expense,
  );
  const range = expenseMonthRange('2026-12');
  expect(expenseSummary(b, '', range.from, range.to).purchased).toBe(20000);
  expect(expenseSummary(b, '', range.from, range.to).purchases.map((e) => e.date)).toEqual([
    '2026-12-01',
    '2026-12-31',
  ]);
});
