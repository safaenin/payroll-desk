import type { Area, Session } from './team';
import { auth } from './cloudAuth';
import { signOut } from 'firebase/auth';

const key = 'payroll-team-session';
export const memberToken = () =>
  typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(key);
export let currentArea: string = 'Overview';
export function setArea(area: string) {
  currentArea = area;
}
export function clearSession() {
  sessionStorage.removeItem(key);
  window.dispatchEvent(new Event('team-session'));
}
export class TeamRequestError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export async function request<T = void>(
  action: string,
  data: unknown = {},
  useMember = true,
): Promise<T> {
  const token = useMember && memberToken();
  const admin = token || action === 'login' ? null : await auth?.currentUser?.getIdToken();
  const response = await fetch('/api/team/' + action, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(token
        ? { Authorization: 'Team ' + token }
        : admin
          ? { Authorization: 'Bearer ' + admin }
          : {}),
    },
    body: JSON.stringify(data),
  });
  if (response.status === 401 && token === memberToken() && token) clearSession();
  if (!response.ok || response.headers.get('Content-Type')?.includes('text/html')) {
    const body = await response.json().catch(() => null);
    throw new TeamRequestError(
      body?.error || 'The Team service is unavailable. Try again or contact an admin.',
      body?.code,
    );
  }
  if (action === 'drive/file') return (await response.blob()) as T;
  return response.json();
}
export async function teamLogin(data: Record<string, string>) {
  data.account = data.account.trim();
  data.username = data.username.trim().toLowerCase();
  const result = await request<Session>('login', data, false);
  if (auth?.currentUser) await signOut(auth);
  sessionStorage.setItem(key, result.token);
  window.dispatchEvent(new Event('team-session'));
}
export async function teamLogout() {
  try {
    await request('logout');
  } finally {
    clearSession();
  }
}
export function logAction(action: string, target = '', area = currentArea) {
  if (typeof window === 'undefined' || (!memberToken() && !auth?.currentUser)) return;
  void request('event', { action, target, area }).then(
    () => window.dispatchEvent(new Event('team-log-ready')),
    () => window.dispatchEvent(new Event('team-log-error')),
  );
}
export async function companyUpload(file: File, area: Area, target: string) {
  if (!file.size || file.size > 5242880) throw new Error('Choose a file up to 5 MB.');
  const bytes = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Choose the file again.'));
    reader.readAsDataURL(file);
  });
  return request<{ id: string; name: string; url: string; uploadedAt: string }>('drive/upload', {
    target,
    area,
    name: file.name,
    type: file.type,
    bytes,
  });
}
export function openFile(
  e: React.MouseEvent<HTMLAnchorElement>,
  area: 'Documents' | 'Expenses',
  id: string,
  name: string,
) {
  if (!memberToken()) {
    logAction('Opened', name + ' · ' + id, area);
    return;
  }
  e.preventDefault();
  void request<Blob>('drive/file', { area, id })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    })
    .catch((error) =>
      window.dispatchEvent(new CustomEvent('team-error', { detail: error.message })),
    );
}
