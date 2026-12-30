import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ServerOff,
  UserPlus,
  Users,
  ShieldCheck,
  History,
  Plus,
  Copy,
  Check,
  Search,
  X,
  RefreshCw,
  HardDrive,
  ArrowRight,
  KeyRound,
  Pencil,
  Trash2,
  UserRoundCog,
} from 'lucide-react';
import {
  areas,
  levels,
  noAccess,
  validAccess,
  type Team,
  type Member,
  type Role,
  type Area,
  type Activity,
} from './team';
import { request, TeamRequestError } from './teamClient';

const tabs = [
  { name: 'Members', icon: Users },
  { name: 'Roles', icon: ShieldCheck },
  { name: 'Activity', icon: History },
] as const;
type Tab = (typeof tabs)[number]['name'];
type Dialog =
  | { kind: 'role'; role?: Role }
  | { kind: 'create' }
  | { kind: 'assign' | 'reset' | 'revoke' | 'restore' | 'delete'; member: Member }
  | { kind: 'credentials'; username: string; password: string };
const headings = {
  role: 'Create role',
  create: 'Add member',
  assign: 'Change role',
  reset: 'Reset password',
  revoke: 'Revoke access',
  restore: 'Restore access',
  delete: 'Delete account',
  credentials: 'Share sign-in details',
};
function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, set] = useState(false);
  return (
    <button
      type="button"
      className="team-copy"
      aria-label={'Copy ' + label}
      title={copied ? 'Copied' : 'Copy ' + label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 2000);
        } catch {
          window.prompt('Copy ' + label, value);
        }
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />} {copied && 'Copied'}
    </button>
  );
}
function AccessForm({ role, members }: { role?: Role; members: Member[] }) {
  const [access, set] = useState(role?.access ?? noAccess);
  const eligible = access.Employees > 0 && access.Attendance > 0;
  function change(area: Area, level: number) {
    const updated = { ...access, [area]: level };
    if (!validAccess(updated)) updated.Payroll = 0;
    set(updated);
  }
  return (
    <>
      <label>
        Role name
        <input
          name="name"
          required
          autoFocus
          defaultValue={role?.name}
          maxLength={60}
          placeholder="e.g. Attendance clerk"
        />
      </label>
      <input type="hidden" name="access" value={JSON.stringify(access)} />
      <div className="team-matrix">
        {areas.map((area) => (
          <div key={area}>
            <span>
              {area}
              {area === 'Payroll' && !eligible && <small>Requires Employees and Attendance</small>}
            </span>
            <select
              aria-label={area + ' access'}
              value={access[area]}
              disabled={area === 'Payroll' && !eligible}
              onChange={(e) => change(area, Number(e.target.value))}
            >
              {levels.map((l, i) => (
                <option value={i} key={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {role && (
        <p className="team-warning">
          Saving will sign out {members.length} {members.length === 1 ? 'member' : 'members'} on all
          devices.
        </p>
      )}
    </>
  );
}
function TeamDialog({
  dialog,
  team,
  close,
  save,
}: {
  dialog: Dialog;
  team: Team;
  close: () => void;
  save: (payload: Record<string, unknown>, username: string) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const member = 'member' in dialog ? dialog.member : undefined;
  const role = dialog.kind === 'role' ? dialog.role : undefined;
  const affected = team.members.filter((m) => m.active && m.roleId === role?.id);
  const title = role ? 'Edit role' : headings[dialog.kind];
  const credentials =
    dialog.kind === 'credentials'
      ? [
          ['Account ID', team.account],
          ['Username', dialog.username],
          ['Temporary password', dialog.password],
        ]
      : [];

  async function copyDetails() {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    const site = local ? 'your company’s Payroll Desk sign-in page' : window.location.origin;
    const message = [
      'Payroll Desk sign-in details',
      '',
      ...credentials.map(([label, value]) => label + ': ' + value),
      '',
      'How to sign in',
      `1. Open ${site} and select “Team member”.`,
      '2. Enter your account ID, username and temporary password, then select “Sign in”.',
      '3. Choose a new password with at least 12 characters, confirm it and select “Save password”.',
      '',
      'Your temporary password expires in 24 hours. Keep these details private.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(message);
      setManualCopy('');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setManualCopy(message);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (dialog.kind === 'credentials') {
      close();
      return;
    }
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const username =
      member?.username ||
      String(form.username ?? '')
        .trim()
        .toLowerCase();
    setBusy(true);
    setError('');
    try {
      await save(
        {
          action: dialog.kind,
          id: role?.id || member?.id,
          version: role?.version || member?.version,
          count: affected.length,
          username,
          roleId: form.roleId,
          name: String(form.name || '').trim(),
          access: form.access ? JSON.parse(String(form.access)) : undefined,
        },
        username,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="team-dialog"
      aria-labelledby="team-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id="team-heading">{title}</h2>
        <button disabled={busy} aria-label="Close" type="button" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <form className="team-form" onSubmit={submit}>
        {dialog.kind === 'credentials' ? (
          <>
            <p>
              Share these details privately. The temporary password is shown once and expires in 24
              hours.
            </p>
            <div className="team-secret">
              {credentials.map(([label, value]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            {manualCopy ? (
              <label>
                Clipboard unavailable. Copy this message manually.
                <textarea
                  readOnly
                  autoFocus
                  rows={6}
                  value={manualCopy}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
            ) : (
              <p>Sign-in instructions are included when you copy the details.</p>
            )}
          </>
        ) : dialog.kind === 'role' ? (
          <AccessForm role={role} members={affected} />
        ) : (
          <>
            {member && (
              <div className="team-person">
                <span className="avatar">{member.name.slice(0, 2).toUpperCase()}</span>
                <span>
                  {member.name}
                  <small>@{member.username}</small>
                </span>
              </div>
            )}
            {dialog.kind === 'create' && (
              <>
                <label>
                  Full name
                  <input autoFocus required name="name" maxLength={80} placeholder="Full name" />
                </label>
                <label>
                  Username
                  <input
                    autoComplete="off"
                    name="username"
                    required
                    pattern={'[a-zA-Z0-9_][a-zA-Z0-9._\\-]{2,39}'}
                    minLength={3}
                    maxLength={40}
                    placeholder="e.g. sana.k"
                    title="Use 3–40 letters, numbers, underscores, dots or hyphens."
                  />
                </label>
              </>
            )}
            {(dialog.kind === 'create' || dialog.kind === 'assign') && (
              <label>
                Role
                <select name="roleId" defaultValue={member?.roleId || ''} required>
                  <option value="" disabled>
                    Select a role
                  </option>
                  {team.roles.map((r) => (
                    <option key={r.id} value={r.id} disabled={r.id === member?.roleId}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>
              {
                {
                  create: 'You’ll get a temporary password to share after creating the account.',
                  assign: 'Changing the role signs this member out on all devices.',
                  revoke:
                    'This member will be signed out everywhere. You can restore their access later.',
                  restore: 'This member can sign in again with the assigned role.',
                  reset:
                    'This signs the member out everywhere and generates a new temporary password.',
                  delete:
                    'This permanently deletes the login. Company records and the last 12 months of activity stay available.',
                }[dialog.kind]
              }
            </p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {dialog.kind === 'credentials' ? (
            <>
              <button className="secondary">Done</button>
              <button type="button" className="primary" onClick={copyDetails} aria-live="polite">
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? 'Details copied' : 'Copy sign-in details'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="secondary" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button
                className={
                  'primary ' + (['delete', 'revoke'].includes(dialog.kind) ? 'danger' : '')
                }
                disabled={busy}
              >
                {busy ? 'Saving…' : role ? 'Save changes' : title}
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
function ActivityList() {
  const [events, set] = useState<Activity[]>([]),
    [cursor, more] = useState(''),
    [busy, working] = useState(true),
    [error, fail] = useState('');
  const [person, who] = useState(''),
    [area, where] = useState(''),
    [action, what] = useState(''),
    [day, when] = useState('');
  async function load(after = '') {
    working(true);
    fail('');
    try {
      const result = await request<{ events: Activity[]; cursor: string }>('activity', {
        cursor: after,
      });
      set((prev) => (after ? [...prev, ...result.events] : result.events));
      more(result.cursor);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const filtered = events.filter(
    (e) =>
      (!person || e.actor.toLowerCase().includes(person.toLowerCase())) &&
      (!action || e.action === action) &&
      (!area || e.area === area) &&
      (!day || new Date(e.at).toLocaleDateString('sv-SE') === day),
  );
  return (
    <>
      <div className="team-tools team-activity">
        <input
          placeholder="Search by person"
          aria-label="Search by person"
          value={person}
          onChange={(e) => who(e.target.value)}
        />
        <input
          type="date"
          aria-label="Activity date"
          value={day}
          onChange={(e) => when(e.target.value)}
        />
        <select aria-label="Activity area" value={area} onChange={(e) => where(e.target.value)}>
          <option value="">All areas</option>
          {['Team', 'Settings', 'Overview', ...areas].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <select aria-label="Activity action" value={action} onChange={(e) => what(e.target.value)}>
          <option value="">All actions</option>
          {[...new Set(events.map((e) => e.action))].sort().map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <button
          className="text-button"
          disabled={!(person || day || area || action)}
          onClick={() => {
            who('');
            where('');
            when('');
            what('');
          }}
        >
          Reset
        </button>
      </div>
      <div className="team-caption">
        {filtered.length} of {events.length} loaded events · Last 12 months
      </div>
      {filtered.map((e) => (
        <div className="team-row activity-row" key={e.id}>
          <div title={e.actorId}>
            {e.actor}
            <small>{new Date(e.at).toLocaleString('en-IN')}</small>
          </div>
          <div>
            {e.action}
            <small>{e.target}</small>
          </div>
          <span>{e.area}</span>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      {!filtered.length && !busy && !error && <p className="team-empty">No activity to show.</p>}
      {(cursor || error || busy) && (
        <button disabled={busy} className="secondary team-load" onClick={() => void load(cursor)}>
          {busy ? 'Loading…' : error ? 'Retry' : 'Load older activity'}
        </button>
      )}
    </>
  );
}
export default function TeamPanel({ onRecorded }: { onRecorded: () => void }) {
  const [serviceIssue, setServiceIssue] = useState('');

  const [tab, select] = useState<Tab>('Members'),
    [team, setTeam] = useState<Team>(),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const [dialog, open] = useState<Dialog>(),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [notice, message] = useState('');
  const [refresh, setRefresh] = useState(0);
  const latestLoad = useRef(0);
  async function load(view = false) {
    const generation = ++latestLoad.current;
    setLoading(true);
    setError('');
    try {
      const data = await request<Team>('list', { view });
      if (generation !== latestLoad.current) return;
      setTeam(data);
      setServiceIssue('');
      if (view) onRecorded();
    } catch (e) {
      if (generation !== latestLoad.current) return;
      const issue = e as Error;
      if (
        issue instanceof TeamRequestError &&
        ['team/firestore-access', 'team/server-credentials'].includes(issue.code ?? '')
      ) {
        setServiceIssue(issue.message);
        setTeam(undefined);
        message('');
      } else {
        setServiceIssue('');
        setError(issue.message);
      }
    } finally {
      if (generation === latestLoad.current) setLoading(false);
    }
  }
  useEffect(() => {
    // Defer the audited view so Strict Mode's first cleanup cancels it.
    const timer = window.setTimeout(() => void load(true), 0);
    return () => {
      window.clearTimeout(timer);
      latestLoad.current++;
    };
  }, [refresh]);
  async function save(data: Record<string, unknown>, username: string) {
    const result = await request<{ temporary: string }>('manage', data);
    open(
      result.temporary ? { kind: 'credentials', username, password: result.temporary } : undefined,
    );
    message(result.temporary ? '' : data.action === 'role' ? 'Role saved.' : 'Team updated.');
    await load();
  }
  function switchTo(name: Tab) {
    select(name);
    setSearch('');
    setFilter('');
    message('');
  }
  async function drive() {
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    setError('');
    try {
      const { url } = await request<{ url: string }>('drive/connect');
      if (!popup) throw Error('Allow pop-ups for payroll, then try connecting Drive again.');
      popup.location.replace(url);
      const interval = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(interval);
          void load();
        }
      }, 1500);
      window.setTimeout(() => window.clearInterval(interval), 300000);
      message('Finish connecting in the new tab, then return to Team.');
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
    }
  }
  const members = team?.members || [],
    roles = team?.roles || [];
  const selected = members.filter(
    (m) =>
      (!filter || m.roleId === filter) &&
      (m.name + ' ' + m.username).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const createRole = () => open({ kind: 'role' });
  if (serviceIssue)
    return (
      <div className="team-page">
        <section className="panel team-service-state" aria-labelledby="team-service-label">
          <span className="team-service-icon">
            <ServerOff size={21} aria-hidden="true" />
          </span>
          <div role="alert">
            <h2 id="team-service-label">Team service can’t connect</h2>
            <p>
              {serviceIssue} You can manage members and record activity once access is restored.
            </p>
            <details>
              <summary>How to reconnect</summary>
              <p>
                Ask the person running payroll to use a server credential with Firestore read and
                write access in this company’s Firebase project. Restart the Team service, then
                retry here. Your Google admin sign-in can stay open.
              </p>
            </details>
          </div>
          <button
            type="button"
            className="secondary"
            disabled={loading}
            onClick={() => void load(true)}
          >
            <RefreshCw size={15} />
            {loading ? 'Checking…' : 'Retry'}
          </button>
        </section>
      </div>
    );
  return (
    <div className="team-page">
      <div className="team-meta">
        {team && (
          <div>
            Account ID <strong>{team.account}</strong>
            <CopyValue value={team.account} label="account ID" />
          </div>
        )}
        {team && (
          <button className="text-button" disabled={loading} onClick={drive}>
            <HardDrive size={15} />
            {team.drive ? 'Reconnect company Drive' : 'Connect company Drive'}
          </button>
        )}
      </div>
      <section className="panel">
        <div className="team-toolbar">
          <div className="team-tabs" aria-label="Team sections" role="group">
            {tabs.map(({ name, icon: Icon }) => (
              <button key={name} aria-pressed={tab === name} onClick={() => switchTo(name)}>
                <Icon size={16} />
                {name}
                {team && name !== 'Activity' && (
                  <span>{name === 'Members' ? members.length : roles.length}</span>
                )}
              </button>
            ))}
          </div>
          <div className="team-buttons">
            <button
              aria-label="Refresh team"
              disabled={loading}
              className="secondary team-refresh"
              onClick={() => setRefresh((n) => n + 1)}
            >
              <RefreshCw size={15} />
            </button>
            {team &&
              tab !== 'Activity' &&
              (tab === 'Roles' || !roles.length ? (
                <button className="primary" onClick={createRole}>
                  <Plus size={16} />
                  Create role
                </button>
              ) : (
                <button className="primary" onClick={() => open({ kind: 'create' })}>
                  <UserPlus size={16} />
                  Add member
                </button>
              ))}
          </div>
        </div>
        {error && (
          <div className="message error" role="alert">
            {error}
            <button disabled={loading} onClick={() => void load(true)}>
              Retry
            </button>
          </div>
        )}
        {notice && (
          <div className="message success" role="status">
            {notice}
            <button aria-label="Dismiss" onClick={() => message('')}>
              <X size={15} />
            </button>
          </div>
        )}
        {loading && !team && (
          <p className="team-empty" role="status">
            Loading team…
          </p>
        )}
        {team && tab === 'Activity' && <ActivityList key={refresh} />}
        {team && tab === 'Members' && !!members.length && (
          <>
            <div className="team-tools">
              <label>
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Search name or username"
                  aria-label="Search members"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <select
                aria-label="Filter by role"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">All roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              {(search || filter) && (
                <button
                  className="text-button"
                  onClick={() => {
                    setSearch('');
                    setFilter('');
                  }}
                >
                  Reset
                </button>
              )}
            </div>
            <div className="team-row team-labels">
              <span>Member</span>
              <span>Role</span>
              <span>Status</span>
              <span>Manage</span>
            </div>
            {selected.map((m) => (
              <div key={m.id} className="team-row">
                <div className="team-person">
                  <span className="avatar">{m.name.slice(0, 2).toUpperCase()}</span>
                  <span>
                    {m.name}
                    <small>@{m.username}</small>
                  </span>
                </div>
                <span>{roles.find((r) => r.id === m.roleId)?.name}</span>
                <span>
                  <span
                    className={
                      'team-badge ' + (!m.active ? 'blocked' : m.temporary ? 'waiting' : '')
                    }
                  >
                    {!m.active ? 'Revoked' : m.temporary ? 'First sign-in' : 'Active'}
                  </span>
                </span>
                <div className="team-actions">
                  <button
                    className="text-button"
                    onClick={() =>
                      roles.length < 2 ? switchTo('Roles') : open({ kind: 'assign', member: m })
                    }
                  >
                    {roles.length < 2 ? 'Manage roles' : 'Change role'}
                  </button>
                  <button
                    title="Reset password"
                    aria-label={'Reset password for ' + m.username}
                    onClick={() => open({ kind: 'reset', member: m })}
                  >
                    <KeyRound size={15} />
                  </button>
                  <button
                    title={m.active ? 'Revoke access' : 'Restore access'}
                    aria-label={
                      (m.active ? 'Revoke access for ' : 'Restore access for ') + m.username
                    }
                    onClick={() => open({ kind: m.active ? 'revoke' : 'restore', member: m })}
                  >
                    <UserRoundCog size={16} />
                  </button>
                  <button
                    title="Delete account"
                    aria-label={'Delete account for ' + m.username}
                    onClick={() => open({ kind: 'delete', member: m })}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
            {!selected.length && <p className="team-empty">No members match your filters.</p>}
          </>
        )}
        {team &&
          tab === 'Roles' &&
          roles.map((role) => (
            <div key={role.id} className="team-role">
              <div>
                <strong>{role.name}</strong>
                <small>{members.filter((m) => m.roleId === role.id).length} assigned</small>
              </div>
              <div>
                {[2, 1].map((level) => (
                  <p key={level}>
                    {areas.some((a) => role.access[a] === level) && (
                      <>
                        <b>{levels[level]}</b>{' '}
                        {areas.filter((a) => role.access[a] === level).join(', ')}
                      </>
                    )}
                  </p>
                ))}
                {!areas.some((a) => role.access[a]) && <p>No access</p>}
              </div>
              <button className="secondary" onClick={() => open({ kind: 'role', role })}>
                <Pencil size={14} />
                Edit role
              </button>
            </div>
          ))}
        {team &&
          tab !== 'Activity' &&
          (!roles.length || (tab === 'Members' && !members.length)) && (
            <div className="team-empty">
              <span>{!roles.length ? <ShieldCheck size={26} /> : <Users size={26} />}</span>
              <h2>{!roles.length ? 'Create your first role' : 'Add your first team member'}</h2>
              <p>
                {!roles.length
                  ? 'Choose which areas a member can view or edit, then assign the role when you add them.'
                  : 'Add a member and share their account ID, username and temporary password.'}
              </p>
              {roles.length > 0 && (
                <button className="text-button" onClick={() => switchTo('Roles')}>
                  Review roles
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          )}
      </section>
      {team && dialog && (
        <TeamDialog
          key={dialog.kind}
          dialog={dialog}
          team={team}
          close={() => open(undefined)}
          save={save}
        />
      )}
    </div>
  );
}
