import TeamPanel from './TeamPanel';
import { SignIn, TeamContext } from './TeamLogin';
import { areas, type Area } from './team';
import { teamLogout, request, logAction, setArea } from './teamClient';
import { ShieldCheck, LogOut as TeamExit } from 'lucide-react';
import { useContext } from 'react';
import EmployeeMergeDialog from './EmployeeMergeDialog';
import { employeeCode, sameEmployee } from './employeeIdentity';
import EmployeeDetail from './EmployeeDetail';
import EmployeeStatusForm from './EmployeeStatusForm';
import BonusRoleSettings from './BonusRoleSettings';
import { correctWage } from './wages';
import PayrollRevision from './PayrollRevision';
import SalaryBrandEditor from './SalaryBrandEditor';
import type { SalaryBrandAssignment } from './brandPayroll';
import type { Brand } from './expenses';
import ExpensesPanel from './ExpensesPanel';
import NotesPanel from './NotesPanel';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  Wallet,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowDownToLine,
  Plus,
  Search,
  ChevronRight,
  Check,
  Cloud,
  FileUp,
  CircleHelp,
  X,
  LogOut,
  FileText,
  NotebookPen,
  RefreshCw,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addPayment,
  voidPayment,
  approve,
  bonusRole,
  promotionReviewKey,
  promotionReviewMatches,
  calculate,
  dueDate,
  emptyState,
  included,
  mergeAttendance,
  money,
  monthDates,
  rateLabel,
  type Attendance,
  type Employee,
  type Line,
  type State,
} from './domain';
import {
  auth,
  configured,
  firebaseConfigured,
  deleteExpense,
  loadCloud,
  loadWorkspace,
  login,
  logout,
  saveCloud,
  connectDrive,
  startEmployeeDeletion,
  finishEmployeeDeletion,
} from './storage';
import { parseAttendance } from './importer';
import AttendanceRegister from './AttendanceRegister';
import DocumentsPanel from './DocumentsPanel';
import Advances from './AdvancesPanel';
import { deletionSummary } from './employeeDeletion';
import { COMPANY } from './config/company';
import { watchWorkspace } from './session';

type Page =
  | 'Team'
  | 'Overview'
  | 'Employees'
  | 'Attendance'
  | 'Payroll'
  | 'Documents'
  | 'Advances'
  | 'Settings'
  | 'Expenses'
  | 'Notes';
const pages: { name: Page; icon: typeof Users }[] = [
  { name: 'Overview', icon: LayoutDashboard },
  { name: 'Employees', icon: Users },
  { name: 'Attendance', icon: CalendarCheck },
  { name: 'Payroll', icon: Wallet },
  { name: 'Advances', icon: Wallet },
  { name: 'Documents', icon: FileText },
  { name: 'Expenses', icon: Wallet },
  { name: 'Notes', icon: NotebookPen },
  { name: 'Team', icon: ShieldCheck },
  { name: 'Settings', icon: SlidersHorizontal },
];
const monthLabel = (month: string) =>
  new Date(`${month}-02T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
function csvDownload(rows: (string | number)[][], name: string) {
  const csv = rows
    .map((r) =>
      r
        .map(
          (v) =>
            `"${String(v)
              .replace(/^[=+@-]/, "'$&")
              .replaceAll('"', '""')}"`,
        )
        .join(','),
    )
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function App() {
  const [voidId, setVoidId] = useState('');
  const [payrollName, setPayrollName] = useState('');
  const [payrollCode, setPayrollCode] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [payrollRole, setPayrollRole] = useState('');
  const [payrollPaymentStatus, setPayrollPaymentStatus] = useState('');
  const [statusEmployee, setStatusEmployee] = useState<Employee | null>(null);
  const [employeeStatus, setEmployeeStatus] = useState('active');
  const member = useContext(TeamContext);
  const allowed = (name: Page) =>
    !member ||
    name === 'Overview' ||
    (areas.includes(name as Area) &&
      member.access[name as Area] > 0 &&
      (name !== 'Payroll' || (member.access.Attendance > 0 && member.access.Employees > 0)));
  const writable = (name: Page) => !member || member.access[name as Area] === 2;
  const [page, setPage] = useState<Page>('Overview'),
    [state, setState] = useState<State>(emptyState),
    [mode, setMode] = useState<'signed-out' | 'cloud'>('signed-out');
  const showPayrollMonth = member
    ? ['Attendance', 'Payroll', 'Advances'].includes(page)
    : !['Expenses', 'Notes', 'Team'].includes(page);
  const [month, setMonth] = useState(
      () => localStorage.getItem('payroll-selected-month') || today().slice(0, 7),
    ),
    [search, setSearch] = useState(''),
    [employeeRole, setEmployeeRole] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [signedIn, setSignedIn] = useState(false);
  const [activityIssue, setActivityIssue] = useState<'visible' | 'dismissed' | null>(null);
  const [employee, setEmployee] = useState<Employee | null | undefined>(),
    [adjustCode, setAdjustCode] = useState(''),
    [payCode, setPayCode] = useState(''),
    [slip, setSlip] = useState<Line | null>(null);
  const [payrollDetailCode, setPayrollDetailCode] = useState('');
  const [detailCode, setDetailCode] = useState('');
  const [preview, setPreview] = useState<{ rows: Attendance[]; name: string } | null>(null),
    [driveReady, setDriveReady] = useState(false);
  const [deleteEmployee, setDeleteEmployee] = useState<Employee | null>(null),
    [deleteCode, setDeleteCode] = useState(''),
    [deleteProgress, setDeleteProgress] = useState('');
  const fileRef = useRef<HTMLInputElement>(null),
    saving = useRef(false);
  const [restoring, setRestoring] = useState(Boolean(auth)),
    [sessionError, setSessionError] = useState(''),
    [sessionRetry, setSessionRetry] = useState(0);
  useEffect(() => {
    localStorage.removeItem('payroll-demo-v1');
    if (member) {
      let alive = true;
      setRestoring(true);
      request<State>('load')
        .then((data) => {
          if (!alive) return;
          setState(data);
          setMode('cloud');
          setSignedIn(true);
          setDriveReady(member.drive);
          setRestoring(false);
        })
        .catch((err) => {
          if (alive) {
            setSessionError(err.message);
            setRestoring(false);
          }
        });
      return () => {
        alive = false;
      };
    }
    if (!auth) {
      setState(emptyState());
      setRestoring(false);
      return;
    }
    return watchWorkspace({
      subscribe: (next, failed) => onAuthStateChanged(auth!, next, failed),
      load: loadWorkspace,
      loading: () => {
        setRestoring(true);
        setSessionError('');
      },
      ready: (data) => {
        logAction('Signed in', '', 'Overview');
        setState(data);
        setMode('cloud');
        setSignedIn(true);
        setRestoring(false);
        setSessionError('');
      },
      signedOut: () => {
        setActivityIssue(null);
        setDriveReady(false);
        setState(emptyState());
        setMode('signed-out');
        setPage('Overview');
        setDetailCode('');
        setPayrollDetailCode('');
        setSignedIn(false);
        setRestoring(false);
        setSessionError('');
        setEmployee(undefined);
        setMergeOpen(false);
        setAdjustCode('');
        setPayCode('');
        setSlip(null);
        setPreview(null);
      },
      failed: (err) => {
        setSessionError(err.message);
        setRestoring(false);
      },
    });
  }, [sessionRetry, member?.token]);
  useEffect(() => {
    if (!signedIn || (member && !allowed(page))) return;
    setArea(page);
    if (page !== 'Team') logAction('Viewed', '', page);
  }, [page, signedIn]);
  useEffect(() => {
    const failure = () => setActivityIssue((previous) => previous ?? 'visible');
    const recorded = () => setActivityIssue(null);
    const showError = (event: Event) => setError((event as CustomEvent).detail);
    const print = () =>
      logAction('Print requested', page === 'Payroll' && slip ? month + ' · ' + slip.code : page);
    window.addEventListener('team-log-error', failure);
    window.addEventListener('team-log-ready', recorded);
    window.addEventListener('team-error', showError);
    window.addEventListener('beforeprint', print);
    return () => {
      window.removeEventListener('team-log-error', failure);
      window.removeEventListener('team-log-ready', recorded);
      window.removeEventListener('team-error', showError);
      window.removeEventListener('beforeprint', print);
    };
  }, [month, slip, page]);
  async function signOut() {
    if (member) {
      await teamLogout().catch(() => {});
      return;
    }
    await request('event', { action: 'Signed out', area: 'Overview' }).catch(() => {});
    await logout();
  }

  useEffect(() => {
    localStorage.setItem('payroll-selected-month', month);
  }, [month]);
  const draft = useMemo(
    () => (member && !member.access.Payroll ? [] : calculate(state, month)),
    [state, month, member?.access.Payroll],
  );
  const run = (member && !member.access.Payroll ? [] : state.runs).find((r) => r.month === month),
    lines = run?.lines ?? draft;
  const payrollRoles = [...new Set(lines.map((line) => line.role.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b),
  );
  const attendance = state.attendance.filter((a) => a.date.startsWith(month));
  const eligibleRecords = attendance.filter(
    (a) => included(a.role) || state.employees.some((e) => e.code === a.code && e.manualPayroll),
  );
  const total = lines.reduce((n, l) => n + l.net, 0),
    paid = state.payments
      .filter((p) => !p.voidedAt && p.month === month)
      .reduce((n, p) => n + p.amount, 0);
  const issues = lines.filter((l) => l.issues.length),
    pending = eligibleRecords.filter((a) => a.status === 'Pending').length;
  const bonusTotals = {
    attendance: lines.reduce((n, l) => n + l.attendanceBonus, 0),
    performance: lines.reduce((n, l) => n + l.performance, 0),
    other: lines.reduce((n, l) => n + l.other, 0),
  };
  const totalBonus = bonusTotals.attendance + bonusTotals.performance + bonusTotals.other;
  const balance = (code: string) =>
    (lines.find((l) => l.code === code)?.net ?? 0) -
    state.payments
      .filter((p) => !p.voidedAt && sameEmployee(state, p.code, code) && p.month === month)
      .reduce((n, p) => n + p.amount, 0);
  const paymentStatusFor = (line: (typeof lines)[number]) => {
    const due = balance(line.code);
    const received = line.net - due;
    if (!run) return 'Draft';
    if (due < 0) return 'Overpaid';
    if (due > 0) return received > 0 ? 'Partially paid' : 'Payment pending';
    return received > 0 ? 'Paid' : 'No payment due';
  };
  const payrollFiltered = Boolean(
    payrollName || payrollCode || payrollRole || payrollPaymentStatus,
  );
  const filteredPayroll = lines.filter(
    (line) =>
      line.name.toLowerCase().includes(payrollName.trim().toLowerCase()) &&
      line.code.toLowerCase().includes(payrollCode.trim().toLowerCase()) &&
      (!payrollRole || line.role.trim() === payrollRole) &&
      (!payrollPaymentStatus || paymentStatusFor(line) === payrollPaymentStatus),
  );
  async function task(fn: () => Promise<unknown>) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function commit(next: State, message: string, previous: State = state) {
    if (saving.current) throw new Error('A save is already in progress.');
    saving.current = true;
    try {
      if (mode !== 'cloud') throw new Error('Sign in before changing company records.');

      if (!writable(page)) throw Error('Your role has read-only access here.');
      if (member && page === 'Attendance' && !writable('Employees')) {
        const unknown = next.employees.filter(
          (e) => !previous.employees.some((v) => v.code === e.code),
        );
        if (unknown.length)
          throw Error(
            'Unknown employee codes: ' +
              unknown
                .slice(0, 8)
                .map((e) => e.code)
                .join(', ') +
              '. Ask an admin to create their profiles first.',
          );
      }
      const saved = member
        ? {
            ...next,
            ...(await request<{ revision: number }>('save', {
              area: page,
              next: { ...next, revision: previous.revision },
            })),
          }
        : await saveCloud(previous, next);

      setState(saved);
      setNotice(message);
      return saved;
    } finally {
      saving.current = false;
    }
  }
  async function connect() {
    if (auth?.currentUser && configured) {
      setSessionRetry((n) => n + 1);
      return;
    }
    await login();
  }
  async function authorizeDrive() {
    setDriveReady(false);
    if (member) throw Error('Ask an admin to connect company Drive on the Team page.');
    await connectDrive();
    setDriveReady(true);
    setNotice('Google Drive connected. You can upload employee files now.');
  }
  async function resumeEmployeeDeletion() {
    try {
      const updated = await finishEmployeeDeletion(setDeleteProgress);
      setState(updated);
      setNotice(
        'Employee and related company records deleted. Documents moved to Google Drive Trash.',
      );
    } catch (e) {
      try {
        setState(await loadCloud());
      } catch {}
      throw e;
    } finally {
      setDeleteProgress('');
    }
  }
  function exportPayroll() {
    logAction('Exported', month + ' payroll CSV', 'Payroll');
    csvDownload(
      [
        [
          'Firm',
          'Employee code',
          'Name',
          'Bank type',
          'Month',
          'Payable days',
          'Full present days',
          'Base INR',
          'Attendance bonus INR',
          'Performance bonus INR',
          'Other bonus INR',
          'Other deductions INR',
          'Advance recovery INR',
          'Net INR',
          'Outstanding INR',
          'Status',
        ],
        ...lines.map((l) => [
          COMPANY.name,
          l.code,
          l.name,
          state.employees.find((e) => sameEmployee(state, e.code, l.code))?.bankType ?? 'NONE',
          month,
          l.days,
          l.fullDays,
          l.base / 100,
          l.attendanceBonus / 100,
          l.performance / 100,
          l.other / 100,
          l.deduction / 100,
          (l.advanceRecovery ?? 0) / 100,
          l.net / 100,
          balance(l.code) / 100,
          run ? 'Approved' : 'Draft',
        ]),
      ],
      `${COMPANY.exportPrefix}-payroll-${month}.csv`,
    );
  }
  const latestEmployeeRate = (employee: Employee) =>
    [...employee.rates].sort((a, b) => b.from.localeCompare(a.from))[0];
  const roleKey = (employee: Employee) =>
    latestEmployeeRate(employee)?.role.trim() || '__not_set__';
  const employeeRoles = [...new Set(state.employees.map(roleKey))].sort((a, b) =>
    a.localeCompare(b),
  );
  const filteredEmployees = state.employees
    .filter(
      (e) =>
        `${e.name} ${e.code} ${(state.mergedEmployees ?? [])
          .filter((old) => sameEmployee(state, old.code, e.code))
          .map((old) => old.code)
          .join(' ')}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()) &&
        (!employeeRole || roleKey(e) === employeeRole) &&
        (employeeStatus === 'all' || e.active === (employeeStatus === 'active')),
    )
    .sort(
      (a, b) =>
        a.name.trim().localeCompare(b.name.trim(), 'en', { sensitivity: 'base' }) ||
        a.code.localeCompare(b.code),
    );
  if (restoring || sessionError)
    return (
      <div className="session-screen">
        <section className="panel">
          <Cloud size={30} />
          <h1>{sessionError ? 'Unable to load your workspace' : 'Restoring your workspace'}</h1>
          <p role={sessionError ? 'alert' : 'status'}>
            {sessionError ||
              'Checking your saved sign-in and loading employee records from Firestore…'}
          </p>
          {sessionError && (
            <div>
              <button className="primary" onClick={() => setSessionRetry((n) => n + 1)}>
                Retry connection
              </button>
              <button
                className="secondary"
                onClick={() => void signOut().catch((e) => setSessionError(String(e)))}
              >
                Sign out
              </button>
            </div>
          )}
        </section>
      </div>
    );
  if (!signedIn || mode !== 'cloud')
    return (
      <SignIn
        google={() => void task(connect)}
        busy={busy}
        error={error}
        enabled={firebaseConfigured}
      />
    );
  if (member && !allowed(page))
    return (
      <div className="session-screen">
        <section className="panel">
          <h1>Access unavailable</h1>
          <button className="primary" onClick={() => setPage('Overview')}>
            Back to Overview
          </button>
        </section>
      </div>
    );
  if (!member && state.employeeDeletion)
    return (
      <div className="session-screen">
        <section className="panel">
          <h1>Employee deletion in progress</h1>
          <p>
            Employee code: {state.employeeDeletion.code}. Normal changes are locked until cleanup
            finishes.
          </p>
          <p>
            {state.employeeDeletion.completedFileIds.length} of{' '}
            {state.employeeDeletion.fileIds.length} documents moved to Trash.
          </p>
          {deleteProgress && <p role="status">{deleteProgress}</p>}
          {error && <p role="alert">{error}</p>}
          <button className="secondary" disabled={busy} onClick={() => void task(authorizeDrive)}>
            Connect Google Drive
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void task(resumeEmployeeDeletion)}
          >
            Continue deletion
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              void task(async () => {
                setState(await loadCloud());
              })
            }
          >
            Reload progress
          </button>
          <button className="text-button" disabled={busy} onClick={() => void task(signOut)}>
            Sign out
          </button>
        </section>
      </div>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Wallet size={23} />
          </div>
          <span>
            payroll<span className="brand-light">desk</span>
            <small>PEOPLE. PAY. PEACE OF MIND.</small>
          </span>
        </div>
        <div className="workspace">
          <span className="workspace-avatar">DC</span>
          <div>
            Dharampur Chowk<small>Payroll workspace</small>
          </div>
          <ChevronRight size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {pages
            .filter(({ name }) => allowed(name))
            .map(({ name, icon: Icon }) => (
              <button
                key={name}
                className={page === name ? 'nav-item active' : 'nav-item'}
                aria-current={page === name ? 'page' : undefined}
                onClick={() => {
                  setPage(name);
                  setSearch('');
                }}
              >
                <Icon size={19} />
                {name}
                {name === 'Employees' && (
                  <span className="nav-count">{state.employees.length}</span>
                )}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-note">
            <Cloud size={18} />
            <div>
              Firestore connected
              <small>{member?.role ?? 'Admin workspace'}</small>
            </div>
          </div>
          <button
            className="profile"
            onClick={() => (member ? void signOut() : setPage('Settings'))}
          >
            <span className="avatar">{member ? member.name.slice(0, 2).toUpperCase() : 'PA'}</span>
            <span>
              {member?.name ?? 'Payroll administrator'}
              <small>
                {member ? 'Sign out' : mode === 'cloud' ? 'Connected account' : 'Local workspace'}
              </small>
            </span>
            {member ? <TeamExit size={16} /> : <SlidersHorizontal size={16} />}
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            Workspace <ChevronRight size={14} /> <strong>{page}</strong>
          </div>
          <div className="topbar-right">
            <span className="connection">
              <i />
              Cloud connected
            </span>
            <button
              className="icon-button"
              aria-label={member ? 'Sign out' : 'Open setup help'}
              onClick={() => (member ? void signOut() : setPage('Settings'))}
            >
              {member ? <TeamExit size={19} /> : <CircleHelp size={19} />}
            </button>
            <span className="avatar small">
              {member ? member.name.slice(0, 2).toUpperCase() : 'PA'}
            </span>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              {page !== 'Notes' && page !== 'Team' && (
                <div className="eyebrow">
                  {page === 'Expenses' ? 'YOUR BUSINESS, IN VIEW' : 'YOUR PEOPLE, TAKEN CARE OF'}
                </div>
              )}
              <h1>
                {page === 'Overview'
                  ? 'Payroll overview'
                  : page === 'Payroll'
                    ? 'Monthly payroll'
                    : page}
              </h1>
              <p>
                {
                  {
                    Overview: member
                      ? 'Choose a work area below.'
                      : 'A clear view of your team, attendance, and monthly payouts.',
                    Employees: 'One employee record. A complete history of roles and wages.',
                    Attendance: 'Turn daily attendance reports into accurate monthly pay.',
                    Payroll: 'Review earnings, add bonuses, and keep track of every payment.',
                    Advances: 'Track money paid early and recover it across monthly salaries.',
                    Documents: 'Employee documents and media, stored in Google Drive.',
                    Expenses: 'Track brand purchases, invoices, GST and payments.',
                    Notes: 'Keep plans, ideas, and reminders together for each brand.',
                    Team: 'Manage members, roles and activity for your company.',
                    Settings: 'Your payroll rules and connected accounts.',
                  }[page]
                }
              </p>
            </div>
            <div className="heading-actions">
              {member && page !== 'Overview' && !writable(page) && (
                <span className="team-badge">Read only</span>
              )}
              {showPayrollMonth && (
                <label className="month-picker">
                  <CalendarCheck size={17} />
                  <input
                    aria-label="Payroll month"
                    type="month"
                    value={month}
                    onChange={(e) => {
                      if (e.target.value) setMonth(e.target.value);
                    }}
                  />
                </label>
              )}
              {showPayrollMonth &&
                writable('Attendance') &&
                page !== 'Settings' &&
                page !== 'Documents' && (
                  <button
                    className="primary"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy}
                  >
                    <Plus size={17} /> Import attendance
                  </button>
                )}
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f)
                void task(async () => {
                  if (f.size > 10 * 1024 * 1024)
                    throw new Error('Attendance files must be under 10 MB.');
                  const rows = await parseAttendance(await f.arrayBuffer());
                  if (member && !writable('Employees')) {
                    const names = new Set(state.employees.map((e) => e.code));
                    const unknown = [
                      ...new Set(rows.filter((r) => !names.has(r.code)).map((r) => r.code)),
                    ];
                    if (unknown.length)
                      throw Error(
                        'Unknown employee codes: ' +
                          unknown.slice(0, 12).join(', ') +
                          '. Ask an admin to add these profiles before importing.',
                      );
                  }
                  setPreview({ rows, name: f.name });
                });
              e.target.value = '';
            }}
          />

          {activityIssue === 'visible' && page !== 'Team' && (
            <div className="team-log-notice" role="status">
              <span>
                Some activity could not be recorded.{' '}
                {!member && (
                  <button className="text-button" onClick={() => setPage('Team')}>
                    Check Team
                  </button>
                )}
              </span>
              <button
                type="button"
                aria-label="Dismiss activity notice"
                onClick={() => setActivityIssue('dismissed')}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {error && (
            <div className="message error" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError('')}>
                <X size={15} />
              </button>
            </div>
          )}
          {notice && (
            <div className="message success" role="status">
              <Check size={16} />
              {notice}
              <button aria-label="Dismiss notification" onClick={() => setNotice('')}>
                <X size={15} />
              </button>
            </div>
          )}
          {busy && (
            <div className="saving" role="status">
              Working… Please keep this window open.
            </div>
          )}
          {page === 'Team' && !member && <TeamPanel onRecorded={() => setActivityIssue(null)} />}
          {member && page === 'Overview' && (
            <section className="panel team-overview">
              <div className="section-heading">
                <h2>Your workspace</h2>
                <span>{member.role}</span>
              </div>
              {!areas.some((a) => member.access[a]) && (
                <p className="team-empty">Ask an admin to grant your role access to a work area.</p>
              )}
              {pages
                .filter(({ name }) => name !== 'Overview' && allowed(name))
                .map(({ name, icon: Icon }) => (
                  <button key={name} onClick={() => setPage(name)}>
                    <Icon size={18} />
                    {name}
                    <small>{writable(name) ? 'Read and write' : 'Read only'}</small>
                    <ChevronRight size={15} />
                  </button>
                ))}
            </section>
          )}
          {page === 'Overview' && !member && (
            <>
              <div className="stats-grid">
                <Stat
                  label="Employees in payroll"
                  value={String(lines.length)}
                  detail={`${state.employees.length} employee profiles`}
                  icon={<Users size={20} />}
                />
                <Stat
                  label="Net payroll"
                  value={money(total)}
                  detail={monthLabel(month)}
                  icon={<Wallet size={20} />}
                />
                <Stat
                  label="Bonuses this month"
                  value={money(totalBonus)}
                  detail="Attendance, performance & other"
                  icon={<ArrowUpRight size={20} />}
                />
                <Stat
                  label="Outstanding payment"
                  value={money(total - paid)}
                  detail={run ? 'Approved payroll balance' : 'Draft estimate · not yet approved'}
                  icon={<CalendarCheck size={20} />}
                />
              </div>
              <BonusBreakdown totals={bonusTotals} />
              <div className="overview-grid">
                <section className="panel cycle">
                  <div className="section-heading">
                    <div>
                      <h2>{monthLabel(month)} payroll</h2>
                      <p>Your monthly payroll, one step at a time.</p>
                    </div>
                    <Badge tone={run ? 'green' : 'amber'}>
                      {run ? 'Approved' : 'In preparation'}
                    </Badge>
                  </div>
                  <div className="steps">
                    {[
                      [
                        '01',
                        'Import attendance',
                        `${eligibleRecords.length} eligible records`,
                        eligibleRecords.length > 0,
                      ],
                      [
                        '02',
                        'Review wages & bonuses',
                        `${issues.length} employees need attention`,
                        lines.length > 0 && !issues.length,
                      ],
                      [
                        '03',
                        'Approve payroll',
                        run ? 'Snapshot saved' : 'Review before approval',
                        Boolean(run),
                      ],
                      [
                        '04',
                        'Record payments',
                        `Scheduled ${dueDate(month)}`,
                        Boolean(run) && paid >= total,
                      ],
                    ].map(([n, title, sub, done]) => (
                      <div className="step" key={String(n)}>
                        <span className={done ? 'step-number done' : 'step-number'}>
                          {done ? <Check size={15} /> : n}
                        </span>
                        <div>
                          <strong>{title}</strong>
                          <small>{sub}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="panel-footer">
                    <span>
                      Pay period: 1–{monthDates(month).length} {monthLabel(month)}
                    </span>
                    <button className="primary" onClick={() => setPage('Payroll')}>
                      Review payroll <ChevronRight size={16} />
                    </button>
                  </div>
                </section>
                <section className="payday-card">
                  <div className="payday-icon">
                    <CalendarCheck size={25} />
                  </div>
                  <span>NEXT PAYDAY FOR THIS PERIOD</span>
                  <h2>
                    08 <small>{monthLabel(dueDate(month).slice(0, 7))}</small>
                  </h2>
                  <p>
                    Good work deserves on-time pay.
                    <br />
                    Let’s make this month a smooth one.
                  </p>
                  <div>
                    <span>Payroll schedule</span>
                    <strong>8th of the following month</strong>
                  </div>
                </section>
              </div>
              <div className="overview-grid">
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <h2>Employee snapshot</h2>
                      <p>The people behind every payroll.</p>
                    </div>
                    <button className="text-button" onClick={() => setPage('Employees')}>
                      View all <ArrowUpRight size={16} />
                    </button>
                  </div>
                  {state.employees.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>EMPLOYEE</th>
                            <th>ROLE</th>
                            <th>WAGE</th>
                            <th>STATUS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {state.employees.slice(0, 5).map((e) => {
                            const r = [...e.rates].sort((a, b) => b.from.localeCompare(a.from))[0];
                            return (
                              <tr key={e.code}>
                                <td>
                                  <Person
                                    name={e.name}
                                    code={e.code}
                                    onOpen={() => {
                                      logAction('Opened', e.code);
                                      setDetailCode(e.code);
                                    }}
                                  />
                                </td>
                                <td>{r?.role ?? 'Not set'}</td>
                                <td className="numeric">{r ? rateLabel(r) : 'Missing wage'}</td>
                                <td>
                                  <Badge tone={e.active ? 'green' : 'gray'}>
                                    {e.active ? 'Active' : 'Inactive'}
                                  </Badge>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty
                      title="Your team starts here"
                      text="Add employee profiles or import your attendance report to begin."
                      action={
                        <button className="secondary" onClick={() => setEmployee(null)}>
                          Add employee
                        </button>
                      }
                    />
                  )}
                </section>
                <section className="panel attention">
                  <div className="section-heading">
                    <div>
                      <h2>Needs your attention</h2>
                      <p>A few checks before payday.</p>
                    </div>
                  </div>
                  <Attention
                    value={issues.length}
                    label="Employee records to review"
                    text="Missing wages or attendance exceptions"
                    onClick={() => setPage('Payroll')}
                  />
                  <Attention
                    value={pending}
                    label="Pending attendance"
                    text="Resolve before approving payroll"
                    onClick={() => setPage('Attendance')}
                  />
                  <Attention
                    value={state.employees.filter((e) => !e.bank).length}
                    label="Bank details incomplete"
                    text="Check your employee profiles"
                    onClick={() => setPage('Employees')}
                  />
                  <div className="quiet-note">
                    Imported payroll includes <strong>FR_ roles</strong>. Manual payroll and fixed
                    monthly wages are also supported.
                  </div>
                </section>
              </div>
            </>
          )}
          {page === 'Employees' && (
            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>
                    Employee directory <span className="count">{state.employees.length}</span>
                  </h2>
                  <p>Wage changes take effect from the date you choose.</p>
                </div>
                {writable('Employees') && (
                  <div className="merge-directory-actions">
                    <button
                      className="secondary"
                      disabled={!!member || busy || state.employees.length < 2}
                      title={member ? 'Only admins can merge records' : undefined}
                      hidden={!!member}
                      onClick={() => setMergeOpen(true)}
                    >
                      Merge records
                    </button>
                    <button className="primary" onClick={() => setEmployee(null)}>
                      <Plus size={16} /> Add employee
                    </button>
                  </div>
                )}
              </div>
              <div
                className="employee-directory-filters"
                role="search"
                aria-label="Employee directory filters"
              >
                <div className="employee-filter-fields">
                  <label className="employee-search-field">
                    <span>Search employees</span>
                    <div className="employee-search-control">
                      <Search size={17} aria-hidden="true" />
                      <input
                        aria-label="Search employees"
                        placeholder="Name or employee code"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      {search && (
                        <button
                          type="button"
                          aria-label="Clear employee search"
                          onClick={() => setSearch('')}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                  </label>
                  <label className="employee-role-field">
                    <span>Latest role</span>
                    <select
                      aria-label="Filter employees by role"
                      value={employeeRole}
                      onChange={(e) => setEmployeeRole(e.target.value)}
                    >
                      <option value="">All roles</option>
                      {employeeRoles.map((role) => (
                        <option key={role} value={role}>
                          {role === '__not_set__' ? 'Role not set' : role}
                        </option>
                      ))}
                      {employeeRole && !employeeRoles.includes(employeeRole) && (
                        <option value={employeeRole}>{employeeRole} (no employees)</option>
                      )}
                    </select>
                  </label>
                  <label className="employee-role-field">
                    <span>Status</span>
                    <select
                      aria-label="Filter employees by status"
                      value={employeeStatus}
                      onChange={(e) => setEmployeeStatus(e.target.value)}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                      <option value="all">All employees</option>
                    </select>
                  </label>
                </div>
                <div className="employee-filter-summary">
                  <p aria-live="polite">
                    <strong>{filteredEmployees.length}</strong>
                    {search || employeeRole
                      ? ` of ${state.employees.length} employees`
                      : ' employees'}
                    <span>
                      {search || employeeRole || employeeStatus !== 'all'
                        ? ' match your filters'
                        : ' in your directory'}
                    </span>
                  </p>
                  <button
                    type="button"
                    className="employee-reset-filters"
                    disabled={!search && !employeeRole && employeeStatus === 'active'}
                    onClick={() => {
                      setSearch('');
                      setEmployeeRole('');
                      setEmployeeStatus('active');
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                    Clear filters
                  </button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="employee-directory-table">
                  <thead>
                    <tr>
                      <th>EMPLOYEE</th>
                      <th>LATEST ROLE</th>
                      <th>WAGE</th>
                      <th>ATTENDANCE BONUS</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEmployees.map((e) => {
                      const r = latestEmployeeRate(e);
                      const documentCount = [
                        e.aadhaar,
                        e.bank,
                        e.offerSent,
                        e.offerReceived,
                      ].filter(Boolean).length;
                      return (
                        <tr
                          key={e.code}
                          className={`employee-document-row documents-${documentCount === 4 ? 'complete' : 'pending'}`}
                        >
                          <td>
                            <Person
                              name={e.name}
                              code={e.code}
                              onOpen={() => {
                                logAction('Opened', e.code);
                                setDetailCode(e.code);
                              }}
                            />
                            <span className="directory-sr">
                              {documentCount} of 4 document checks complete
                            </span>
                            {!e.active && (
                              <>
                                <Badge tone="gray">Inactive</Badge>
                                <small>
                                  {e.exits?.at(-1)?.lastWorkingDay
                                    ? `Left ${e.exits.at(-1)!.lastWorkingDay}`
                                    : 'Leaving date not recorded'}
                                </small>
                              </>
                            )}
                          </td>
                          <td>
                            {r?.role ?? 'Not set'}
                            <small>{r?.from && `From ${r.from}`}</small>
                          </td>
                          <td className="numeric">{r ? rateLabel(r) : 'Not set'}</td>
                          <td>
                            <Badge
                              tone={
                                r?.bonusEligible &&
                                bonusRole(
                                  r.role,
                                  state.attendanceBonusExclusions,
                                  state.attendanceBonusExactMatch,
                                )
                                  ? 'green'
                                  : 'gray'
                              }
                            >
                              {r?.bonusEligible &&
                              bonusRole(
                                r.role,
                                state.attendanceBonusExclusions,
                                state.attendanceBonusExactMatch,
                              )
                                ? 'Eligible'
                                : 'Not eligible'}
                            </Badge>
                          </td>
                          <td>
                            {writable('Employees') && (
                              <div className="employee-directory-actions">
                                <button className="text-button" onClick={() => setEmployee(e)}>
                                  Edit <ChevronRight size={14} />
                                </button>
                                <button
                                  className="text-button"
                                  disabled={busy}
                                  onClick={() => setStatusEmployee(e)}
                                >
                                  {e.active ? 'Mark inactive' : 'Reactivate'}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!filteredEmployees.length && (
                <Empty
                  title={
                    state.employees.length
                      ? 'No employees match these filters'
                      : 'No employee profiles yet'
                  }
                  text={
                    state.employees.length
                      ? 'Try another role or clear the search and filters.'
                      : 'Add a profile with the employee code used in your attendance report.'
                  }
                />
              )}
            </section>
          )}
          {page === 'Attendance' && (
            <>
              <div className="stats-grid">
                <Stat
                  label="Attendance records"
                  value={String(attendance.length)}
                  detail={monthLabel(month)}
                />
                <Stat
                  label="Included records"
                  value={String(eligibleRecords.length)}
                  detail="FR_ imports and manual payroll"
                />
                <Stat
                  label="Payable days"
                  value={String(eligibleRecords.reduce((n, a) => n + a.payable, 0))}
                  detail="Includes payable half-days"
                />
                <Stat
                  label="Pending records"
                  value={String(pending)}
                  detail="Review pending dates in the calendar"
                />
              </div>
              <AttendanceRegister
                key={month}
                state={state}
                month={month}
                busy={busy}
                save={(next) => commit(next, 'Attendance saved. Review payroll before approval.')}
              />
              <section className="panel history">
                <div className="section-heading">
                  <h2>Import history</h2>
                </div>
                {state.imports
                  .slice()
                  .reverse()
                  .map((i) => (
                    <div className="history-row" key={i.id}>
                      <FileText size={18} />
                      <div>
                        <strong>{i.name}</strong>
                        <small>
                          {new Date(i.at).toLocaleString('en-IN')} · {i.added} added · {i.updated}{' '}
                          updated · {i.unchanged} unchanged
                        </small>
                        {i.revisions.length > 0 && (
                          <details>
                            <summary>View {i.revisions.length} attendance corrections</summary>
                            {i.revisions.map((r, n) => (
                              <p key={n}>
                                {r.after.code} · {r.after.date}: {r.before.status}/
                                {r.before.payable} → {r.after.status}/{r.after.payable}
                              </p>
                            ))}
                          </details>
                        )}
                      </div>
                    </div>
                  ))}
                {!state.imports.length && <p className="empty-inline">No imports yet.</p>}
              </section>
            </>
          )}
          {page === 'Payroll' && (
            <>
              <div className="stats-grid">
                <Stat
                  label="Net salary"
                  value={money(total)}
                  detail={`${lines.length} employees`}
                />
                <Stat label="Paid" value={money(paid)} detail="Recorded payments only" />
                <Stat
                  label="Outstanding"
                  value={money(total - paid)}
                  detail={run ? 'Approved amount' : 'Draft estimate'}
                />
                <Stat
                  label="Scheduled payment"
                  value={`08 ${new Date(dueDate(month)).toLocaleDateString('en-IN', { month: 'short' })}`}
                  detail={monthLabel(month)}
                />
              </div>
              <BonusBreakdown totals={bonusTotals} />
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>
                      {monthLabel(month)}{' '}
                      <Badge tone={run ? 'green' : 'amber'}>
                        {run ? 'Approved snapshot' : 'Draft payroll'}
                      </Badge>
                    </h2>
                    <p>
                      {run
                        ? 'Approved earnings stay unchanged until you explicitly approve a revision. Previous versions are preserved.'
                        : 'Check wages, award manager-selected bonuses, and resolve exceptions.'}
                    </p>
                  </div>
                  <button className="secondary" onClick={exportPayroll} disabled={!lines.length}>
                    <ArrowDownToLine size={16} /> Export CSV
                  </button>
                </div>
                <div
                  className="employee-directory-filters payroll-directory-filters"
                  role="search"
                  aria-label="Payroll filters"
                >
                  <div className="employee-filter-fields payroll-filter-fields">
                    <label className="employee-search-field">
                      <span>Employee name</span>
                      <div className="employee-search-control">
                        <Search size={17} aria-hidden="true" />
                        <input
                          aria-label="Filter payroll by name"
                          placeholder="Search employee name"
                          value={payrollName}
                          onChange={(e) => setPayrollName(e.target.value)}
                        />
                        {payrollName && (
                          <button
                            type="button"
                            aria-label="Clear payroll name"
                            onClick={() => setPayrollName('')}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>
                    </label>
                    <label className="employee-search-field">
                      <span>Employee code</span>
                      <div className="employee-search-control">
                        <Search size={17} aria-hidden="true" />
                        <input
                          aria-label="Filter payroll by employee code"
                          placeholder="Search employee code"
                          value={payrollCode}
                          onChange={(e) => setPayrollCode(e.target.value)}
                        />
                        {payrollCode && (
                          <button
                            type="button"
                            aria-label="Clear payroll employee code"
                            onClick={() => setPayrollCode('')}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>
                    </label>
                    <label className="employee-role-field">
                      <span>Payroll role</span>
                      <select
                        aria-label="Filter payroll by role"
                        value={payrollRole}
                        onChange={(e) => setPayrollRole(e.target.value)}
                      >
                        <option value="">All roles</option>
                        {payrollRoles.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                        {payrollRole && !payrollRoles.includes(payrollRole) && (
                          <option value={payrollRole}>{payrollRole} (no entries)</option>
                        )}
                      </select>
                    </label>
                    <label className="employee-role-field">
                      <span>Payment status</span>
                      <select
                        aria-label="Filter payroll by payment status"
                        value={payrollPaymentStatus}
                        onChange={(e) => setPayrollPaymentStatus(e.target.value)}
                      >
                        <option value="">All payment statuses</option>
                        {[
                          'Payment pending',
                          'Partially paid',
                          'Paid',
                          'Overpaid',
                          'No payment due',
                          'Draft',
                        ].map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="employee-filter-summary">
                    <p aria-live="polite">
                      <strong>{filteredPayroll.length}</strong>
                      {payrollFiltered ? ` of ${lines.length} employees` : ' employees'}
                      <span>{payrollFiltered ? ' match your filters' : ' in this payroll'}</span>
                    </p>
                    <button
                      type="button"
                      className="employee-reset-filters"
                      disabled={!payrollFiltered}
                      onClick={() => {
                        setPayrollName('');
                        setPayrollCode('');
                        setPayrollRole('');
                        setPayrollPaymentStatus('');
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                      Clear filters
                    </button>
                  </div>
                  {payrollFiltered && (
                    <p className="payroll-filter-scope">
                      Totals, approval and CSV export include the full payroll.
                    </p>
                  )}
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>EMPLOYEE</th>
                        <th>BANK</th>
                        <th>NET SALARY</th>
                        <th>PAYMENT STATUS</th>
                        <th>ACTIONS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPayroll.map((l) => {
                        const due = balance(l.code);
                        const received = l.net - due;
                        const paymentStatus = paymentStatusFor(l);
                        const paymentTone =
                          !run || (due === 0 && received <= 0)
                            ? 'neutral'
                            : due === 0
                              ? 'paid'
                              : 'pending';
                        return (
                          <tr key={l.code} className={`payroll-payment-row payment-${paymentTone}`}>
                            <td>
                              <Person name={l.name} code={l.code} />
                              <small className="payroll-row-role">{l.role || 'Role not set'}</small>
                              {l.issues.map((i) => (
                                <small className="issue" key={i}>
                                  {i}
                                </small>
                              ))}
                            </td>
                            <td>
                              <span className="payroll-bank-chip">
                                {state.employees.find((e) => sameEmployee(state, e.code, l.code))
                                  ?.bankType ?? 'NONE'}
                              </span>
                            </td>
                            <td className="numeric strong">
                              {money(l.net)}
                              <small>{l.days} payable days</small>
                            </td>
                            <td className="payroll-status-cell">
                              <span className={`payroll-payment-status payment-${paymentTone}`}>
                                {paymentStatus}
                              </span>
                              {run && (
                                <small>
                                  {balance(l.code) < 0 ? 'Overpaid' : 'Due'}{' '}
                                  {money(Math.abs(balance(l.code)))}
                                </small>
                              )}
                            </td>
                            <td>
                              <div className="row-actions payroll-compact-actions">
                                <button
                                  className="text-button"
                                  onClick={() => {
                                    logAction('Opened', l.code + ' · ' + month);
                                    setPayrollDetailCode(l.code);
                                  }}
                                >
                                  Details
                                </button>
                                {!run ? (
                                  writable('Payroll') && (
                                    <button
                                      hidden={!writable('Payroll')}
                                      className="text-button"
                                      onClick={() => setAdjustCode(employeeCode(state, l.code))}
                                    >
                                      Adjust
                                    </button>
                                  )
                                ) : (
                                  <>
                                    <button
                                      hidden={!writable('Payroll')}
                                      className="text-button"
                                      onClick={() => setPayCode(l.code)}
                                      disabled={!writable('Payroll') || balance(l.code) <= 0}
                                    >
                                      Record payment
                                    </button>
                                    <button
                                      className="text-button"
                                      onClick={() => {
                                        logAction('Opened', 'Payslip · ' + l.code + ' · ' + month);
                                        setSlip(l);
                                      }}
                                    >
                                      Payslip
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!!lines.length && !filteredPayroll.length && (
                  <Empty
                    title="No employees match these filters"
                    text="Try another name, employee code or role, or clear the filters."
                  />
                )}
                {run && writable('Payroll') && (
                  <PayrollRevision
                    key={month}
                    state={state}
                    month={month}
                    busy={busy}
                    save={(next) =>
                      commit(next, 'Revised payroll approved; original and payments preserved.')
                    }
                    task={task}
                  />
                )}
                {!lines.length && (
                  <Empty
                    title="No payroll entries yet"
                    text="Import attendance, enter manual attendance, or add a fixed monthly wage effective for this month."
                  />
                )}
                {writable('Payroll') && !run && lines.length > 0 && (
                  <div className="approval">
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={Boolean(state.coverage[month])}
                        disabled={busy}
                        onChange={(e) =>
                          void task(() =>
                            commit(
                              {
                                ...state,
                                coverage: { ...state.coverage, [month]: e.target.checked },
                              },
                              'Attendance coverage confirmation saved.',
                            ),
                          )
                        }
                      />
                      <span>
                        I have reviewed the whole month, including missing dates and all attendance
                        corrections.
                      </span>
                    </label>
                    <button
                      className="primary"
                      disabled={busy || issues.length > 0 || !state.coverage[month]}
                      onClick={() =>
                        void task(() =>
                          commit(
                            approve(state, month),
                            'Payroll approved. Earnings are now locked.',
                          ),
                        )
                      }
                    >
                      <Check size={16} /> Approve payroll
                    </button>
                  </div>
                )}
              </section>
              {run && (
                <section className="panel history">
                  <div className="section-heading">
                    <h2>Payment ledger</h2>
                    <span>No bank transfers are initiated by this app.</span>
                  </div>
                  {state.payments
                    .filter((p) => p.month === month)
                    .map((p) => (
                      <div className="history-row" key={p.id}>
                        <Check size={18} />
                        <div>
                          <strong>
                            {p.code} · {money(p.amount)}
                          </strong>
                          <small>
                            {p.date} · {p.reference}
                          </small>
                          {p.voidedAt ? (
                            <small>
                              Voided {p.voidedAt.slice(0, 10)} · {p.voidReason}
                            </small>
                          ) : (
                            <button
                              className="text-button"
                              disabled={busy}
                              hidden={!writable('Payroll')}
                              onClick={() => setVoidId(p.id)}
                            >
                              Void incorrect payment
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  {!state.payments.some((p) => p.month === month) && (
                    <p className="empty-inline">No payments recorded.</p>
                  )}
                </section>
              )}
            </>
          )}
          {page === 'Advances' && (
            <Advances
              state={state}
              busy={busy}
              month={month}
              save={async (next, message) => {
                setBusy(true);
                try {
                  await commit(next, message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {page === 'Documents' && (
            <DocumentsPanel
              state={state}
              busy={busy}
              cloud={mode === 'cloud'}
              connected={member ? member.drive : driveReady}
              connect={authorizeDrive}
              save={commit}
              task={task}
            />
          )}
          {page === 'Expenses' && (
            <ExpensesPanel
              state={state}
              busy={busy}
              connected={member ? member.drive : driveReady}
              connect={authorizeDrive}
              save={commit}
              remove={async (id, progress) => {
                try {
                  if (member) throw Error('Only admins can delete expenses.');
                  setState(await deleteExpense(state, id, progress));
                } catch (error) {
                  try {
                    setState(await loadCloud());
                  } catch {}
                  throw error;
                }
              }}
              task={task}
            />
          )}
          {page === 'Notes' && <NotesPanel state={state} busy={busy} save={commit} />}
          {page === 'Settings' && !member && (
            <div className="settings-grid">
              <BonusRoleSettings
                roles={state.attendanceBonusExclusions}
                exact={state.attendanceBonusExactMatch}
                knownRoles={[
                  ...state.employees.flatMap((e) => e.rates.map((r) => r.role)),
                  ...state.attendance.map((a) => a.role),
                ]}
                busy={busy}
                save={(roles) =>
                  commit(
                    { ...state, attendanceBonusExclusions: roles, attendanceBonusExactMatch: true },
                    'Attendance bonus roles saved.',
                  )
                }
              />
              <section className="panel">
                <div className="section-heading">
                  <div>
                    <h2>Connected accounts</h2>
                    <p>Your app runs locally. Your company records live in Firestore.</p>
                  </div>
                </div>
                <div className="settings-body">
                  <div className="integration">
                    <span className="integration-icon">F</span>
                    <div>
                      <strong>Firebase Firestore</strong>
                      <small>
                        {configured
                          ? 'Configuration available'
                          : firebaseConfigured
                            ? 'Owner setup required'
                            : 'Configuration required'}
                      </small>
                    </div>
                    <Badge tone={mode === 'cloud' ? 'green' : 'amber'}>
                      {mode === 'cloud' ? 'Connected' : 'Not connected'}
                    </Badge>
                  </div>
                  <p>
                    Copy <code>.env.example</code> to <code>.env.local</code>, add your Firebase web
                    app configuration and owner UID, then restart the local server. Follow the setup
                    steps in README.md and deploy the owner-only Firestore rules.
                  </p>
                  <button
                    className="primary"
                    disabled={!firebaseConfigured || busy}
                    onClick={() => void task(connect)}
                  >
                    <Cloud size={16} />
                    {signedIn ? 'Load Firestore workspace' : 'Sign in with Google'}
                  </button>
                  {mode === 'cloud' && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        void task(async () => {
                          await signOut();
                          setMode('signed-out');
                          setState(emptyState());
                        })
                      }
                    >
                      <LogOut size={16} /> Sign out
                    </button>
                  )}
                  <div className="integration">
                    <span className="integration-icon drive">G</span>
                    <div>
                      <strong>Google Drive</strong>
                      <small>
                        {driveReady
                          ? 'Connected for this browser session'
                          : 'Connect to authorize employee file uploads'}
                      </small>
                    </div>
                  </div>
                  <p>
                    Enable the Google Drive API in the same Google Cloud project. Files remain
                    private in your Google Drive; this app uses the limited drive.file scope.
                  </p>
                  <a
                    href="https://console.cloud.google.com/apis/library/drive.googleapis.com?project=payroll-desk"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open Google Drive API setup
                  </a>
                  <div>
                    <button
                      className="primary"
                      disabled={mode !== 'cloud' || busy}
                      onClick={() => void task(authorizeDrive)}
                    >
                      {driveReady ? 'Reconnect Google Drive' : 'Connect Google Drive'}
                    </button>
                  </div>
                </div>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <h2>Payroll rules</h2>
                </div>
                <dl className="rules">
                  <dt>Country & currency</dt>
                  <dd>India · INR (₹)</dd>
                  <dt>Pay period</dt>
                  <dd>1st to last day of month</dd>
                  <dt>Payment date</dt>
                  <dd>8th of following month</dd>
                  <dt>Included roles</dt>
                  <dd>FR_ imports; explicit manual payroll and fixed monthly wages</dd>
                  <dt>Base earnings</dt>
                  <dd>muster_payable × dated daily wage</dd>
                  <dt>Attendance bonus</dt>
                  <dd>₹1,000 at 26+ full present days</dd>
                  <dt>Half-days</dt>
                  <dd>Paid at 0.5; do not count toward bonus</dd>
                  <dt>Bonus exclusions</dt>
                  <dd>Configured in Attendance bonus roles, plus employee-specific exceptions</dd>
                  <dt>Performance awards</dt>
                  <dd>Variable amount for manager-selected employees</dd>
                </dl>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <h2>Company workspace</h2>
                </div>
                <div className="settings-body">
                  <p>Reload records if another session has made changes.</p>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void task(async () => {
                        setState(await loadWorkspace());
                        setNotice('Loaded latest Firestore records.');
                      })
                    }
                  >
                    <RefreshCw size={16} /> Reload Firestore
                  </button>
                </div>
              </section>
            </div>
          )}
          <footer>
            Payroll Desk <span>Built for your team. Kept in your control.</span>
            <span>India · INR · Asia/Kolkata</span>
          </footer>
        </main>
      </div>
      {statusEmployee && (
        <Modal
          title={statusEmployee.active ? 'Mark employee inactive' : 'Restore active employment'}
          onClose={() => setStatusEmployee(null)}
        >
          <EmployeeStatusForm
            employee={statusEmployee}
            state={state}
            busy={busy}
            onSave={async (updated, undo) => {
              await commit(
                {
                  ...state,
                  employees: state.employees.map((e) => (e.code === updated.code ? updated : e)),
                },
                undo
                  ? 'Inactive status undone. Employee is active.'
                  : updated.active
                    ? 'Employee reactivated.'
                    : 'Employee marked inactive. All records retained.',
              );
              setStatusEmployee(null);
            }}
          />
        </Modal>
      )}
      {deleteEmployee && (
        <Modal
          title="Delete employee and all records?"
          onClose={() => {
            if (!busy) setDeleteEmployee(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void task(async () => {
                if (deleteCode !== deleteEmployee.code)
                  throw new Error('Enter the exact employee code to confirm.');
                const started = await startEmployeeDeletion(state, deleteEmployee.code);
                setState(started);
                setDeleteEmployee(null);
                await resumeEmployeeDeletion();
              });
            }}
          >
            <p>
              <strong>
                {deleteEmployee.name} · {deleteEmployee.code}
              </strong>
            </p>
            <p>
              This permanently removes their profile, wages, attendance, bonuses, deductions,
              approved payroll entries, payments, advances, and document links. Documents move to
              Google Drive Trash. Other employees are preserved.
            </p>
            <ul>
              {Object.entries(deletionSummary(state, deleteEmployee.code)).map(([label, count]) => (
                <li key={label}>
                  {count} {label}
                </li>
              ))}
            </ul>
            <p>
              Outstanding salary and advance balances will also be removed. This cannot be undone in
              the app. Reimporting an old attendance file can recreate the employee.
            </p>
            <label>
              Type {deleteEmployee.code} to confirm
              <input
                value={deleteCode}
                onChange={(e) => setDeleteCode(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <button
              className="secondary"
              type="button"
              onClick={() => void task(authorizeDrive)}
              disabled={busy}
            >
              Connect Google Drive
            </button>
            <button
              className="primary danger"
              disabled={busy || deleteCode !== deleteEmployee.code}
            >
              Delete employee and all records
            </button>
          </form>
        </Modal>
      )}
      {payrollDetailCode && lines.find((l) => l.code === payrollDetailCode) && (
        <Modal title="Salary breakdown" onClose={() => setPayrollDetailCode('')}>
          {(() => {
            const line = lines.find((l) => l.code === payrollDetailCode)!;
            return (
              <div className="payroll-detail-view">
                <Person name={line.name} code={line.code} />
                <p>
                  {monthLabel(month)} · {line.role}
                </p>
                <dl>
                  {[
                    ['Payable days', String(line.days)],
                    ['Full present days', String(line.fullDays)],
                    ['Base pay', money(line.base)],
                    ['Attendance bonus', money(line.attendanceBonus)],
                    ['Performance bonus', money(line.performance)],
                    ['Other bonus', money(line.other)],
                    ['Deductions', money(line.deduction)],
                    ['Advance recovery', money(line.advanceRecovery ?? 0)],
                    ['Net salary', money(line.net)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <details>
                  <summary>Wage calculation details</summary>
                  {line.segments.map((segment, i) => (
                    <p key={i}>{segment}</p>
                  ))}
                </details>
                <button
                  hidden={!writable('Payroll')}
                  className="secondary"
                  onClick={() => {
                    setAdjustCode(employeeCode(state, line.code));
                    setPayrollDetailCode('');
                  }}
                >
                  {run ? 'Edit revision inputs' : 'Adjust bonuses & deductions'}
                </button>
              </div>
            );
          })()}
        </Modal>
      )}
      {mergeOpen && (
        <EmployeeMergeDialog
          state={state}
          busy={busy}
          onClose={() => setMergeOpen(false)}
          save={(next) =>
            commit(
              next,
              'Employee records merged. Review attendance coverage and payroll before approval.',
            )
          }
        />
      )}
      {detailCode && state.employees.find((e) => e.code === detailCode) && (
        <Modal title="Employee details" onClose={() => setDetailCode('')}>
          <EmployeeDetail
            employee={state.employees.find((e) => e.code === detailCode)!}
            state={state}
          />
        </Modal>
      )}
      {employee !== undefined && (
        <Modal
          title={employee ? 'Edit employee & wage history' : 'Add employee'}
          onClose={() => setEmployee(undefined)}
        >
          <EmployeeForm
            employee={employee}
            onDelete={
              employee && !member
                ? () => {
                    setDeleteCode('');
                    setDeleteEmployee(employee);
                    setEmployee(undefined);
                    setMergeOpen(false);
                  }
                : undefined
            }
            bonusExclusions={state.attendanceBonusExclusions}
            bonusExact={state.attendanceBonusExactMatch}
            brands={state.business?.brands ?? []}
            busy={busy}
            onSave={(e) =>
              void task(async () => {
                if (
                  !employee &&
                  [...state.employees, ...(state.mergedEmployees ?? [])].some(
                    (x) => x.code === e.code,
                  )
                )
                  throw new Error('This employee code already exists.');
                await commit(
                  { ...state, employees: [...state.employees.filter((x) => x.code !== e.code), e] },
                  'Employee profile saved.',
                );
                setEmployee(undefined);
                setMergeOpen(false);
              })
            }
          />
        </Modal>
      )}
      {adjustCode && (
        <Modal
          title={
            run ? 'Revision inputs — approve revision to apply changes' : 'Bonuses & deductions'
          }
          onClose={() => setAdjustCode('')}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void task(async () => {
                const adjustment = {
                  code: adjustCode,
                  performance: Math.round(Number(f.get('performance')) * 100),
                  other: Math.round(Number(f.get('other')) * 100),
                  deduction: Math.round(Number(f.get('deduction')) * 100),
                  note: String(f.get('note')),
                  ...(f.get('promotionReview') === 'on'
                    ? { promotionReview: promotionReviewKey(state, month, adjustCode) }
                    : {}),
                };
                if (
                  Object.values(adjustment).some(
                    (v) => typeof v === 'number' && (!Number.isSafeInteger(v) || v < 0),
                  )
                )
                  throw new Error('Enter valid nonnegative amounts.');
                await commit(
                  {
                    ...state,
                    adjustments: {
                      ...state.adjustments,
                      [month]: [
                        ...(state.adjustments[month] ?? []).filter((a) => a.code !== adjustCode),
                        adjustment,
                      ],
                    },
                  },
                  'Monthly adjustments saved.',
                );
                setAdjustCode('');
              });
            }}
          >
            <p>
              {lines.find((l) => sameEmployee(state, l.code, adjustCode))?.name} ·{' '}
              {monthLabel(month)}
            </p>
            {(lines
              .find((l) => sameEmployee(state, l.code, adjustCode))
              ?.issues.includes('Review attendance-bonus eligibility across promotion') ||
              state.adjustments[month]?.find((a) => a.code === adjustCode)?.promotionReview) && (
              <label className="checkbox">
                <input
                  type="checkbox"
                  name="promotionReview"
                  defaultChecked={promotionReviewMatches(
                    state.adjustments[month]?.find((a) => a.code === adjustCode)?.promotionReview,
                    promotionReviewKey(state, month, adjustCode),
                  )}
                />
                I reviewed this promotion and confirm no attendance bonus for this month because it
                includes a bonus-excluded role. Enter the review reason below.
              </label>
            )}
            {(['performance', 'other', 'deduction'] as const).map((k) => (
              <label key={k}>
                {k === 'performance'
                  ? 'Manager-selected performance bonus'
                  : k === 'other'
                    ? 'Other bonus'
                    : 'Other deduction (excluding advances)'}{' '}
                (₹)
                <input
                  name={k}
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={
                    (state.adjustments[month]?.find((a) => a.code === adjustCode)?.[k] ?? 0) / 100
                  }
                />
              </label>
            ))}
            <label>
              Reason / manager reference
              <textarea
                name="note"
                required
                defaultValue={state.adjustments[month]?.find((a) => a.code === adjustCode)?.note}
              />
            </label>
            <button className="primary" disabled={busy}>
              Save adjustments
            </button>
          </form>
        </Modal>
      )}
      {voidId && (
        <Modal
          title="Void incorrect payment record?"
          onClose={() => {
            if (!busy) setVoidId('');
          }}
        >
          <p>
            {state.payments.find((p) => p.id === voidId)?.code} ·{' '}
            {money(state.payments.find((p) => p.id === voidId)?.amount ?? 0)}
          </p>
          <p>
            This preserves the original record and restores the outstanding salary balance. It does
            not reverse a bank transfer. Only use this for an incorrectly recorded payment.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
              void task(async () => {
                await commit(
                  voidPayment(state, voidId, reason),
                  'Payment voided. Outstanding salary updated.',
                );
                setVoidId('');
              });
            }}
          >
            <label>
              Correction reason
              <textarea name="reason" required disabled={busy} />
            </label>
            <button className="primary" disabled={busy}>
              Confirm void payment
            </button>
          </form>
        </Modal>
      )}
      {payCode && (
        <Modal title="Record a completed payment" onClose={() => setPayCode('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void task(async () => {
                await commit(
                  addPayment(state, {
                    id: crypto.randomUUID(),
                    month,
                    code: payCode,
                    amount: Math.round(Number(f.get('amount')) * 100),
                    date: String(f.get('date')),
                    reference: String(f.get('reference')).trim(),
                  }),
                  'Payment recorded.',
                );
                setPayCode('');
              });
            }}
          >
            <p>
              {lines.find((l) => l.code === payCode)?.name} · Outstanding {money(balance(payCode))}
            </p>
            <label>
              Amount paid (₹)
              <input
                name="amount"
                type="number"
                min="0.01"
                max={balance(payCode) / 100}
                step="0.01"
                required
                defaultValue={balance(payCode) / 100}
              />
            </label>
            <label>
              Payment date
              <input name="date" type="date" required max={today()} defaultValue={today()} />
            </label>
            <label>
              Bank reference / receipt number
              <input name="reference" required />
            </label>
            <p className="muted">
              This records a transfer you have already made. It does not send money.
            </p>
            <button className="primary" disabled={busy}>
              Record payment
            </button>
          </form>
        </Modal>
      )}
      {preview && (
        <Modal title="Review attendance import" onClose={() => setPreview(null)}>
          <p>{preview.name}</p>
          <div className="import-summary">
            <strong>{preview.rows.length} records</strong>
            <span>
              {[...new Set(preview.rows.map((a) => a.date.slice(0, 7)))].sort().join(', ')}
            </span>
            <span>{preview.rows.filter((a) => included(a.role)).length} FR_ records included</span>
            <span>
              {preview.rows.filter((a) => !included(a.role)).length} records excluded from payroll
            </span>
          </div>
          <p>
            Existing employee/date records will be updated, not added twice. Approved payroll
            snapshots stay unchanged.
          </p>
          <div className="role-list">
            {[...new Set(preview.rows.map((a) => a.role))].sort().map((role) => (
              <div key={role}>
                <span>{role}</span>
                <Badge tone={included(role) ? 'green' : 'gray'}>
                  {included(role) ? 'Included' : 'Excluded'}
                </Badge>
              </div>
            ))}
          </div>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void task(async () => {
                if (!writable('Employees')) {
                  const known = new Set(state.employees.map((e) => e.code));
                  const unknown = [
                    ...new Set(preview.rows.filter((r) => !known.has(r.code)).map((r) => r.code)),
                  ];
                  if (unknown.length)
                    throw Error(
                      'Ask an admin to create profiles for these codes before importing: ' +
                        unknown.slice(0, 15).join(', '),
                    );
                }
                const next = mergeAttendance(state, preview.rows, preview.name);
                await commit(
                  next,
                  'Attendance imported. Add wages for any new employees before approval.',
                );
                setMonth(
                  preview.rows
                    .map((a) => a.date.slice(0, 7))
                    .sort()
                    .at(-1)!,
                );
                setPreview(null);
                setPage('Attendance');
              })
            }
          >
            Confirm import
          </button>
        </Modal>
      )}
      {slip && (
        <Modal title="Payslip" onClose={() => setSlip(null)}>
          <div className="payslip">
            <header className="payslip-company">
              <img src={COMPANY.logo} alt={`${COMPANY.name} logo`} />
              <div>
                <strong>{COMPANY.name}</strong>
                <span>Salary payslip</span>
              </div>
            </header>
            <div className="eyebrow">PAY PERIOD · {monthLabel(month)}</div>
            <h2>{slip.name}</h2>
            <p>
              {slip.code} · {slip.role}
            </p>
            <dl className="rules">
              <dt>Payable days / full present days</dt>
              <dd>
                {slip.days} / {slip.fullDays}
              </dd>
              {[
                ['Base earnings', slip.base],
                ['Attendance bonus', slip.attendanceBonus],
                ['Performance bonus', slip.performance],
                ['Other bonus', slip.other],
                ['Other deductions', slip.deduction],
                ['Advance recovery', slip.advanceRecovery ?? 0],
                ['Net salary', slip.net],
                ['Outstanding', balance(slip.code)],
              ].map(([label, value]) => (
                <div className="dl-row" key={label}>
                  <dt>{label}</dt>
                  <dd>{money(Number(value))}</dd>
                </div>
              ))}
            </dl>
            <p>
              Scheduled payment: {dueDate(month)}
              <br />
              Approved: {run?.approvedAt.slice(0, 10)} · Version {(run?.history?.length ?? 0) + 1}
            </p>
          </div>
          <button className="primary no-print" onClick={() => window.print()}>
            Print / save as PDF
          </button>
        </Modal>
      )}
    </div>
  );
}
function Stat({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon?: React.ReactNode;
}) {
  return (
    <section className="stat">
      <div className="stat-label">
        {label}
        <span>{icon}</span>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </section>
  );
}
function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: 'green' | 'amber' | 'gray';
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
function Person({ name, code, onOpen }: { name: string; code: string; onOpen?: () => void }) {
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((s) => s[0])
    .join('');
  return (
    <div className="person">
      {onOpen ? (
        <button
          type="button"
          className="person-avatar employee-avatar-button"
          aria-label={`View details for ${name}`}
          title="View employee details"
          onClick={onOpen}
        >
          {initials}
        </button>
      ) : (
        <span className="person-avatar">{initials}</span>
      )}
      <span>
        <strong>{name}</strong>
        <small>{code}</small>
      </span>
    </div>
  );
}
function Empty({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <Users size={30} />
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
function Attention({
  value,
  label,
  text,
  onClick,
}: {
  value: number;
  label: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button className="attention-row" onClick={onClick}>
      <span className={value ? 'attention-value' : 'attention-value zero'}>{value}</span>
      <span>
        <strong>{label}</strong>
        <small>{text}</small>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal" onCancel={onClose}>
      <div className="modal-heading">
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function EmployeeForm({
  employee,
  onDelete,
  bonusExclusions,
  bonusExact,
  brands,
  busy,
  onSave,
}: {
  employee: Employee | null;
  onDelete?: () => void;
  bonusExclusions?: string[];
  bonusExact?: boolean;
  brands: Brand[];
  busy: boolean;
  onSave: (e: Employee) => void;
}) {
  const [rates, setRates] = useState(employee?.rates ?? []),
    [role, setRole] = useState('FR_Associate'),
    [eligible, setEligible] = useState(true),
    [rateError, setRateError] = useState(''),
    [rateMode, setRateMode] = useState('daily');
  const [editingRate, setEditingRate] = useState(''),
    [correctionReason, setCorrectionReason] = useState('');
  const [wageCorrections, setWageCorrections] = useState(employee?.wageCorrections ?? []);
  const [rateDate, setRateDate] = useState(''),
    [rateAmount, setRateAmount] = useState(''),
    [rateDivisor, setRateDivisor] = useState('26');
  const [assignment, setAssignment] = useState<SalaryBrandAssignment | null>(null);
  const [salaryBrandError, setSalaryBrandError] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editingRate) {
      setRateError('Apply the wage correction or cancel it before saving the employee.');
      return;
    }
    const f = new FormData(e.currentTarget);
    if (salaryBrandError) {
      setRateError(salaryBrandError);
      return;
    }
    if (!rates.length) {
      setRateError('Add at least one dated wage before saving.');
      return;
    }
    onSave({
      code: String(f.get('code')).trim(),
      name: String(f.get('name')).trim(),
      active: employee?.active ?? true,
      ...(employee?.exits ? { exits: employee.exits } : {}),
      ...(employee?.exitCorrections ? { exitCorrections: employee.exitCorrections } : {}),
      manualPayroll: f.get('manualPayroll') === 'on',
      aadhaar: f.get('aadhaar') === 'on',
      bank: f.get('bank') === 'on',
      bankType:
        f.get('bankType') === 'SBI' ? 'SBI' : f.get('bankType') === 'OTHER' ? 'OTHER' : 'NONE',
      offerSent: f.get('offerSent') === 'on',
      offerReceived: f.get('offerReceived') === 'on',
      rates,
      wageCorrections,
      brandHistory: assignment
        ? [...(employee?.brandHistory ?? []).filter((a) => a.from !== assignment.from), assignment]
        : (employee?.brandHistory ?? []),
    });
  }
  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <label>
          Employee code
          <input
            name="code"
            required
            readOnly={Boolean(employee)}
            pattern="[A-Za-z0-9_-]+"
            defaultValue={employee?.code ?? 'SE-' + crypto.randomUUID().slice(0, 8).toUpperCase()}
          />
        </label>
        <label>
          Full name
          <input name="name" required defaultValue={employee?.name} />
        </label>
        <label>
          Bank type (optional)
          <select name="bankType" defaultValue={employee?.bankType ?? 'NONE'}>
            <option value="NONE">NONE</option>
            <option value="SBI">SBI</option>
            <option value="OTHER">OTHER</option>
          </select>
        </label>
      </div>
      {employee && (
        <div className="employee-status-note">
          Status: <strong>{employee.active ? 'Active' : 'Inactive'}</strong>. Use the directory’s
          Mark inactive or Reactivate action to record employment changes.
        </div>
      )}
      {!!employee?.exits?.length && (
        <details className="employee-exit-history">
          <summary>Employment history ({employee.exits.length})</summary>
          {employee.exits.map((exit, i) => (
            <div key={i}>
              <strong>Last working day: {exit.lastWorkingDay || 'Not recorded'}</strong>
              <p>{exit.reason}</p>
              {exit.finalSalaryMinor !== undefined && (
                <p>Manual final month salary: {money(exit.finalSalaryMinor)}</p>
              )}
              <small>Recorded {exit.recordedAt.slice(0, 10)}</small>
              {exit.rejoinedOn && (
                <p>
                  Rejoined {exit.rejoinedOn} · {exit.reactivationReason}
                </p>
              )}
            </div>
          ))}
        </details>
      )}
      {!!employee?.exitCorrections?.length && (
        <details className="employee-exit-history">
          <summary>Employment corrections ({employee.exitCorrections.length})</summary>
          {employee.exitCorrections.map(({ exit, reason, correctedAt }, i) => (
            <div key={i}>
              <strong>Inactive status undone for {exit.lastWorkingDay}</strong>
              <p>{reason}</p>
              <small>
                Corrected {correctedAt.slice(0, 10)} · Original exit reason: {exit.reason}
              </small>
            </div>
          ))}
        </details>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          name="manualPayroll"
          defaultChecked={employee?.manualPayroll ?? false}
        />
        Manual payroll — employee is missing from imported attendance (allows non-FR roles)
      </label>
      <p>Use the generated internal code if no official employee code exists.</p>
      <SalaryBrandEditor
        employee={employee}
        brands={brands}
        onChange={setAssignment}
        onError={setSalaryBrandError}
      />
      <h3>Wage history</h3>
      {rates.map((r) => (
        <div className="wage-row" key={r.from}>
          <span>
            <strong>
              {rateLabel(r)}
              {r.fixedMonthlyMinor === undefined && r.monthlyMinor === undefined
                ? '/day'
                : ''} · {r.role}
            </strong>
            <small>
              Effective {r.from} · Bonus{' '}
              {r.bonusEligible && bonusRole(r.role, bonusExclusions, bonusExact)
                ? 'eligible'
                : 'excluded'}
            </small>
          </span>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              setEditingRate(r.from);
              setRateDate(r.from);
              setRateAmount(String((r.fixedMonthlyMinor ?? r.monthlyMinor ?? r.dailyMinor) / 100));
              setRateDivisor(String(r.divisor ?? 26));
              setRole(r.role);
              setEligible(r.bonusEligible);
              setRateMode(
                r.fixedMonthlyMinor !== undefined
                  ? 'fixed'
                  : r.monthlyMinor !== undefined
                    ? 'monthly'
                    : 'daily',
              );
              setCorrectionReason('');
              setRateError('');
            }}
          >
            Correct entry
          </button>
        </div>
      ))}
      {wageCorrections.length > 0 && (
        <details>
          <summary>Wage correction history ({wageCorrections.length})</summary>
          {wageCorrections.map((c, i) => (
            <p key={i}>
              {c.at.slice(0, 10)} · Effective {c.before.from}: {rateLabel(c.before)} →{' '}
              {rateLabel(c.after)} · {c.reason}
            </p>
          ))}
        </details>
      )}
      <div className="rate-entry">
        {editingRate && (
          <>
            <p>
              Correcting the entry effective {editingRate}. Approved payroll stays unchanged until a
              revision is approved.
            </p>
            <label>
              Wage correction reason
              <input
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setEditingRate('');
                setRateDate('');
                setRateAmount('');
                setCorrectionReason('');
              }}
            >
              Cancel correction
            </button>
          </>
        )}
        <div className="form-grid">
          <label>
            Effective from
            <input
              type="date"
              id="rate-date"
              value={rateDate}
              onChange={(e) => setRateDate(e.target.value)}
              readOnly={Boolean(editingRate)}
            />
          </label>
          <label>
            {rateMode === 'daily' ? 'Daily wage (₹)' : 'Monthly base (₹)'}
            <input
              type="number"
              id="rate-amount"
              min="0.01"
              step="0.01"
              value={rateAmount}
              onChange={(e) => setRateAmount(e.target.value)}
            />
          </label>
        </div>
        <div className="form-grid">
          <label>
            Rate calculation
            <select value={rateMode} onChange={(e) => setRateMode(e.target.value)}>
              <option value="daily">Daily wage</option>
              <option value="monthly">Monthly salary — attendance based, capped</option>
              <option value="fixed">Fixed monthly — regardless of attendance</option>
            </select>
          </label>
          {(rateMode === 'monthly' || rateMode === 'capped') && (
            <label>
              Divisor (days)
              <input
                id="rate-divisor"
                type="number"
                min="1"
                max="31"
                value={rateDivisor}
                onChange={(e) => setRateDivisor(e.target.value)}
              />
            </label>
          )}
        </div>
        {(rateMode === 'monthly' || rateMode === 'capped') && (
          <p className="employee-status-note">
            Base pay = monthly amount × payable days ÷ the smaller of the divisor or calendar days,
            capped at the monthly amount. A 30-day basis pays the full amount for 30+ payable days
            in a 31-day month and full attendance in February. Bonuses and deductions apply
            separately.
          </p>
        )}
        <label>
          Role
          <input
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setEligible(bonusRole(e.target.value, bonusExclusions, bonusExact));
            }}
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={
              rateMode !== 'fixed' && eligible && bonusRole(role, bonusExclusions, bonusExact)
            }
            disabled={rateMode === 'fixed' || !bonusRole(role, bonusExclusions, bonusExact)}
            onChange={(e) => setEligible(e.target.checked)}
          />
          Eligible for attendance bonus
        </label>
        <button
          className="secondary"
          type="button"
          onClick={() => {
            const date = (document.getElementById('rate-date') as HTMLInputElement).value;
            const amount = Math.round(
              Number((document.getElementById('rate-amount') as HTMLInputElement).value) * 100,
            );
            if (!date || !Number.isSafeInteger(amount) || amount <= 0 || !role.trim()) {
              setRateError('Enter an effective date, role, and positive daily wage.');
              return;
            }
            if (
              (rateMode === 'fixed' || rates.some((r) => r.fixedMonthlyMinor !== undefined)) &&
              !date.endsWith('-01')
            ) {
              setRateError('Fixed monthly salary changes must start on the first day of a month.');
              return;
            }
            if (!editingRate && rates.some((r) => r.from === date)) {
              setRateError('A wage already starts on this date. Choose a new effective date.');
              return;
            }
            const divisor =
              rateMode === 'monthly' || rateMode === 'capped'
                ? Number((document.getElementById('rate-divisor') as HTMLInputElement).value)
                : 1;
            if (!Number.isInteger(divisor) || divisor < 1 || divisor > 31) {
              setRateError('Use a divisor between 1 and 31.');
              return;
            }
            const next = {
              from: date,
              role: role.trim(),
              dailyMinor: amount,
              bonusEligible:
                rateMode !== 'fixed' && eligible && bonusRole(role, bonusExclusions, bonusExact),
              ...(rateMode === 'fixed' ? { fixedMonthlyMinor: amount } : {}),
              ...(rateMode === 'monthly' || rateMode === 'capped'
                ? { monthlyMinor: amount, divisor }
                : {}),
              ...(rateMode === 'monthly' || rateMode === 'capped' ? { cappedMonthly: true } : {}),
            };
            if (editingRate) {
              try {
                const corrected = correctWage(rates, editingRate, next, correctionReason);
                setRates(corrected.rates);
                setWageCorrections([...wageCorrections, corrected.correction]);
                setEditingRate('');
                setCorrectionReason('');
              } catch (e) {
                setRateError(e instanceof Error ? e.message : String(e));
                return;
              }
            } else setRates([...rates, next]);
            setRateDate('');
            setRateAmount('');
            setRateError('');
          }}
        >
          {editingRate ? 'Apply wage correction' : 'Add dated wage'}
        </button>
        {rateError && (
          <p className="issue" role="alert">
            {rateError}
          </p>
        )}
      </div>
      <h3>Document checklist</h3>
      <div className="checklist">
        {(
          [
            ['aadhaar', 'Aadhaar added'],
            ['bank', 'Bank details added'],
            ['offerSent', 'Offer letter sent'],
            ['offerReceived', 'Offer letter received'],
          ] as const
        ).map(([k, label]) => (
          <label className="checkbox" key={k}>
            <input type="checkbox" name={k} defaultChecked={employee?.[k] ?? false} />
            {label}
          </label>
        ))}
      </div>
      <button className="primary" disabled={busy}>
        Save employee
      </button>
      {onDelete && (
        <div className="employee-delete-zone">
          <p>Need to retain this employee’s history? Use Mark inactive in the directory.</p>
          <button type="button" className="text-button danger" disabled={busy} onClick={onDelete}>
            Delete employee and all records…
          </button>
        </div>
      )}
    </form>
  );
}

function BonusBreakdown({
  totals,
}: {
  totals: { attendance: number; performance: number; other: number };
}) {
  return (
    <section className="panel bonus-breakdown" aria-label="Monthly bonus breakdown">
      <div>
        <h2>Bonus breakdown</h2>
        <p>Full payroll · selected month</p>
      </div>
      <dl>
        {(
          [
            ['Attendance bonus', totals.attendance],
            ['Performance bonus', totals.performance],
            ['Other bonus', totals.other],
          ] as const
        ).map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
