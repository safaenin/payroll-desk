import {
  useEffect,
  useState,
  type ReactNode,
  createContext,
  useContext,
  type FormEvent,
} from 'react';
import { ArrowRight, Wallet, LogOut, Eye, EyeOff } from 'lucide-react';
import { COMPANY } from './config/company';
import { memberToken, request, teamLogin, teamLogout } from './teamClient';
import type { Area, Session } from './team';
import './team.css';

export const TeamContext = createContext<Session | null>(null);
export function useAccess(area: Area) {
  const member = useContext(TeamContext);
  return {
    member,
    admin: !member,
    write: !member || member.access[area] === 2,
    read: !member || member.access[area] > 0,
  };
}
function Password({ reset = false }) {
  const [visible, toggle] = useState(false);
  return (
    <label>
      Password
      <div className="team-password">
        <input
          name="password"
          type={visible ? 'text' : 'password'}
          autoComplete={reset ? 'new-password' : 'current-password'}
          minLength={reset ? 12 : 1}
          required
          maxLength={256}
          placeholder={reset ? 'At least 12 characters' : 'Enter password'}
        />
        <button
          type="button"
          aria-label={visible ? 'Hide password' : 'Show password'}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </label>
  );
}
export function SignIn({
  google,
  busy,
  error,
  enabled,
  reset = false,
}: {
  google?: () => void;
  busy?: boolean;
  error?: string;
  enabled?: boolean;
  reset?: boolean;
}) {
  const [isTeam, setTeam] = useState(reset);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setProblem('');
    try {
      if (reset) {
        if (form.get('password') !== form.get('confirm')) throw Error('Passwords must match.');
        await request('password', { password: form.get('password') });
        window.dispatchEvent(new Event('team-session'));
      } else await teamLogin(Object.fromEntries(form) as Record<string, string>);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="session-screen">
      <section className="panel team-login">
        <span className="brand-icon">
          <Wallet size={22} />
        </span>
        <h1>{reset ? 'Choose your password' : COMPANY.name}</h1>
        {reset ? (
          <p>Replace your temporary password to open the workspace.</p>
        ) : (
          <div className="team-switch">
            {['Admin', 'Team member'].map((n, i) => (
              <button
                key={n}
                disabled={pending || busy}
                aria-pressed={isTeam === !!i}
                onClick={() => {
                  setTeam(!!i);
                  setProblem('');
                }}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        {isTeam ? (
          <form onSubmit={submit} className="team-form">
            {!reset && (
              <>
                <label>
                  Account ID
                  <input
                    required
                    name="account"
                    maxLength={128}
                    autoComplete="organization"
                    placeholder="Company account ID"
                    onBlur={(e) => (e.target.value = e.target.value.trim())}
                  />
                </label>
                <label>
                  Username
                  <input
                    name="username"
                    maxLength={40}
                    required
                    autoComplete="username"
                    placeholder="Your username"
                    onBlur={(e) => (e.target.value = e.target.value.trim())}
                  />
                </label>
              </>
            )}
            <Password reset={reset} />
            {reset && (
              <label>
                Confirm password
                <input type="password" name="confirm" autoComplete="new-password" required />
              </label>
            )}
            {problem && <p role="alert">{problem}</p>}
            <button className="primary" disabled={pending}>
              {pending ? 'Please wait…' : reset ? 'Save password' : 'Sign in'}
              <ArrowRight size={16} />
            </button>
            {reset && (
              <button
                type="button"
                className="text-button"
                disabled={pending}
                onClick={() => void teamLogout().catch(() => {})}
              >
                Sign out
              </button>
            )}
          </form>
        ) : (
          <>
            <p>
              {enabled
                ? 'Sign in to your company payroll workspace.'
                : 'Add Firebase configuration to .env.local to connect your workspace.'}
            </p>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={!enabled || busy} onClick={google}>
              <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M22 12.2c0-.7-.06-1.4-.2-2.1H12v4h5.6a5.9 5.9 0 0 1-5.6 4A6.1 6.1 0 1 1 16 7.5l3-3A10.3 10.3 0 1 0 12 22.3c6 0 10-4.2 10-10.1Z"
                />
              </svg>
              {busy ? 'Signing in…' : 'Sign in with Google'}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
export function TeamGate({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(memberToken);
  const [member, setMember] = useState<Session>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    function refresh() {
      setMember(undefined);
      setToken(memberToken());
      setRetry((n) => n + 1);
      setError('');
    }
    window.addEventListener('team-session', refresh);
    return () => window.removeEventListener('team-session', refresh);
  }, []);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    async function check() {
      try {
        const session = await request<Session>('session');
        if (alive) {
          setError('');
          setMember((previous) =>
            previous?.token === token &&
            previous.temporary === session.temporary &&
            previous.drive === session.drive
              ? previous
              : { ...session, token: token! },
          );
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    }
    void check();
    const id = setInterval(() => {
      if (!document.hidden) void check();
    }, 10000);
    const focus = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener('visibilitychange', focus);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [token, retry]);
  if (!token) return children;
  if (error || !member)
    return (
      <div className="session-screen">
        <section className="panel">
          <h1>{error || 'Checking team access…'}</h1>
          {error && (
            <>
              <button
                className="secondary"
                onClick={() => {
                  setError('');
                  setRetry((n) => n + 1);
                }}
              >
                Retry
              </button>
              <button className="secondary" onClick={() => void teamLogout().catch(() => {})}>
                <LogOut size={15} />
                Sign out
              </button>
            </>
          )}
        </section>
      </div>
    );
  if (member.temporary) return <SignIn reset />;
  return (
    <TeamContext.Provider key={token} value={member}>
      {children}
    </TeamContext.Provider>
  );
}
