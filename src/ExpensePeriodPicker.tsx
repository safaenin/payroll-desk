import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { businessToday } from './expenses';
import { expenseMonthLabel, expenseMonthRange, selectedExpenseMonth } from './expensePeriod';
export default function ExpensePeriodPicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = selectedExpenseMonth(from, to);
  return (
    <div className="expense-period-control">
      <button
        type="button"
        className="expense-period-trigger"
        aria-label={`Choose expense period, ${selected ? expenseMonthLabel(selected) : !from && !to ? 'All dates' : 'Custom dates'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <CalendarDays size={17} />
        <span>
          {selected ? expenseMonthLabel(selected) : !from && !to ? 'All dates' : 'Custom dates'}
        </span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <MonthDialog
          from={from}
          to={to}
          onRange={onChange}
          selected={selected}
          seed={from.slice(0, 7) || businessToday().slice(0, 7)}
          choose={(month) => {
            const range = expenseMonthRange(month);
            onChange(range.from, range.to);
          }}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}
function MonthDialog({
  from,
  to,
  onRange,
  selected,
  seed,
  choose,
  close,
}: {
  from: string;
  to: string;
  onRange: (from: string, to: string) => void;
  selected: string;
  seed: string;
  choose: (month: string) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    focus = useRef<HTMLButtonElement>(null);
  const [year, setYear] = useState(seed.slice(0, 4));
  const [mode, setMode] = useState<'month' | 'custom'>(
    !selected && (from || to) ? 'custom' : 'month',
  );
  const [start, setStart] = useState(from || expenseMonthRange(businessToday().slice(0, 7)).from);
  const [end, setEnd] = useState(to || businessToday());
  const numeric = Number(year),
    valid = /^\d{4}$/.test(year) && numeric >= 1900 && numeric <= 9999;
  function dismiss() {
    ref.current?.close();
    close();
  }
  function pick(month: string) {
    choose(month);
    dismiss();
  }
  useEffect(() => {
    ref.current?.showModal();
    focus.current?.focus();
  }, []);
  const months = Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(2026, index, 1)).toLocaleDateString('en-IN', {
      month: 'short',
      timeZone: 'UTC',
    }),
  );
  return (
    <dialog
      ref={ref}
      className="expense-month-dialog"
      aria-labelledby="expense-month-title"
      aria-describedby="expense-month-help"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="expense-month-heading">
        <div>
          <h2 id="expense-month-title">Choose period</h2>
          <p id="expense-month-help">
            {mode === 'month'
              ? 'Choose a month to apply it immediately.'
              : 'Set the first and last day to include.'}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close period picker"
          onClick={dismiss}
        >
          <X size={18} />
        </button>
      </div>
      <div className="expense-period-tabs" role="tablist" aria-label="Period type">
        <button role="tab" aria-selected={mode === 'month'} onClick={() => setMode('month')}>
          Month
        </button>
        <button role="tab" aria-selected={mode === 'custom'} onClick={() => setMode('custom')}>
          Custom range
        </button>
      </div>
      {mode === 'month' ? (
        <>
          <div className="expense-year-control">
            <button
              type="button"
              aria-label="Previous year"
              disabled={!valid || numeric <= 1900}
              onClick={() => setYear(String(numeric - 1))}
            >
              <ChevronLeft size={18} />
            </button>
            <label>
              <input
                aria-label="Year"
                type="number"
                min="1900"
                max="9999"
                step="1"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
            <button
              type="button"
              aria-label="Next year"
              disabled={!valid || numeric >= 9999}
              onClick={() => setYear(String(numeric + 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          {!valid && (
            <p className="expense-year-error" role="alert">
              Enter a year from 1900 to 9999.
            </p>
          )}
          <div className="expense-month-grid">
            {months.map((name, index) => {
              const month = `${year}-${String(index + 1).padStart(2, '0')}`;
              return (
                <button
                  type="button"
                  key={name}
                  ref={index === Number((selected || seed).slice(5)) - 1 ? focus : undefined}
                  disabled={!valid}
                  aria-label={`${new Date(Date.UTC(2026, index, 1)).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' })} ${year}`}
                  aria-pressed={month === selected}
                  onClick={() => pick(month)}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <form
          className="expense-range-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (start && end && start <= end) {
              onRange(start, end);
              dismiss();
            }
          }}
        >
          <label>
            From
            <input
              type="date"
              required
              value={start}
              max={end || undefined}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              required
              value={end}
              min={start || undefined}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button className="primary" disabled={!start || !end || start > end}>
            Apply range
          </button>
        </form>
      )}
      <div className="expense-month-footer">
        <button type="button" onClick={() => pick(businessToday().slice(0, 7))}>
          Current month
        </button>
        <button
          type="button"
          onClick={() => {
            onRange('', '');
            dismiss();
          }}
        >
          All dates
        </button>
      </div>
    </dialog>
  );
}
