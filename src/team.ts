export const areas = [
  'Employees',
  'Attendance',
  'Payroll',
  'Advances',
  'Documents',
  'Expenses',
  'Notes',
] as const;
export type Area = (typeof areas)[number];
export const levels = ['No access', 'Read only', 'Read and write'] as const;
export type Permissions = Record<Area, 0 | 1 | 2>;
export const noAccess = (): Permissions => ({
  Employees: 0,
  Attendance: 0,
  Payroll: 0,
  Advances: 0,
  Documents: 0,
  Expenses: 0,
  Notes: 0,
});
export type Role = { id: string; name: string; access: Permissions; version: number };
export type Member = {
  id: string;
  username: string;
  name: string;
  roleId: string;
  active: boolean;
  temporary: boolean;
  version: number;
};
export type Team = { account: string; roles: Role[]; members: Member[]; drive: boolean };
export type Activity = {
  id: string;
  actor: string;
  actorId: string;
  area: string;
  action: string;
  target: string;
  at: string;
};
export type Session = {
  name: string;
  role: string;
  access: Permissions;
  temporary: boolean;
  drive: boolean;
  token: string;
};
export function validAccess(access: Permissions) {
  return (
    access &&
    areas.every((a) => [0, 1, 2].includes(access[a])) &&
    (!access.Payroll || (access.Employees > 0 && access.Attendance > 0))
  );
}

/** The anniversary of February 29 falls on the last day of February. */
export function activityExpiry(created: Date) {
  const expiry = new Date(created);
  const month = created.getUTCMonth();
  expiry.setUTCFullYear(created.getUTCFullYear() + 1);
  if (expiry.getUTCMonth() !== month) expiry.setUTCDate(0);
  return expiry;
}
