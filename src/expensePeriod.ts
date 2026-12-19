export function expenseMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Choose a valid month.');
  const end = new Date(`${month}-01T12:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { from: `${month}-01`, to: end.toISOString().slice(0, 10) };
}
export function selectedExpenseMonth(from: string, to: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(from)) return '';
  const month = from.slice(0, 7);
  return expenseMonthRange(month).to === to ? month : '';
}
export function expenseMonthLabel(month: string) {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
