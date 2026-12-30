import { activityExpiry } from '../src/team.ts';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { DocumentReference, Transaction, DocumentData } from 'firebase-admin/firestore';
import { areas, validAccess, type Member, type Role, type Permissions } from '../src/team.ts';
import { check, Problem } from './permissions.ts';

const derive = promisify(scrypt);
const random = () => randomBytes(24).toString('base64url');
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
function valid(
  value: unknown,
  pattern: RegExp,
  message = 'Invalid input.',
): asserts value is string {
  check(typeof value === 'string' && pattern.test(value), message, 400);
}
export function identity(input: unknown) {
  valid(
    input,
    /^[a-zA-Z0-9_][a-zA-Z0-9._-]{2,39}$/,
    'Use 3–40 letters, numbers, dots, underscores or hyphens for the username.',
  );
  return input.toLowerCase();
}
export type Actor = {
  id: string;
  name: string;
  admin: boolean;
  access: Permissions;
  member?: Member;
  role?: Role;
  session?: DocumentReference;
};
type Stored = Member & { salt: string; hash: string; expires: number };
export function audit(
  tx: Transaction,
  team: DocumentReference,
  actor: Actor,
  area: string,
  action: string,
  target = '',
) {
  const now = new Date();
  const expiry = activityExpiry(now);
  tx.create(team.collection('activity').doc(), {
    actorId: actor.id,
    actor: actor.name,
    area,
    action,
    target: String(target).slice(0, 240),
    at: now.toISOString(),
    expiresAt: expiry,
  });
}
export function publicMember(m: Stored): Member {
  const { id, username, name, roleId, active, temporary, version } = m;
  return { id, username, name, roleId, active, temporary, version };
}
export async function authenticate(
  tx: Transaction,
  team: DocumentReference,
  token: string,
  reset = false,
): Promise<Actor> {
  const session = team.collection('sessions').doc(digest(token));
  const s = (await tx.get(session)).data();
  const denied = 'Your session ended. Sign in again.';
  check(s && s.expires > Date.now(), denied, 401);
  const m = (await tx.get(team.collection('members').doc(s.username))).data() as Stored;
  check(m?.active && m.id === s.member && m.version === s.version, denied, 401);
  const r = (await tx.get(team.collection('roles').doc(m.roleId))).data() as Role;
  check(r && r.version === s.role, denied, 401);
  check(reset || !m.temporary, 'Choose a new password first.');
  return {
    id: m.id,
    name: m.name + ' (@' + m.username + ')',
    access: r.access,
    member: publicMember(m),
    role: r,
    session,
    admin: false,
  };
}
async function secret(password: string) {
  const salt = random();
  return { salt, hash: ((await derive(password, salt, 64)) as Buffer).toString('hex') };
}
export async function signIn(team: DocumentReference, body: DocumentData) {
  const username = identity(body.username),
    ref = team.collection('members').doc(username);
  const failed = 'Check the account ID, username and password.';
  check(typeof body.password === 'string' && body.password.length <= 256, failed, 400);
  const limit = team.collection('attempts').doc(digest(username));
  const allowed = await team.firestore.runTransaction(async (tx) => {
    const entry = (await tx.get(limit)).data();
    const now = Date.now(),
      recent = entry && entry.until > now;
    if (recent && entry.count >= 10) return false;
    tx.set(limit, {
      count: recent ? entry.count + 1 : 1,
      until: recent ? entry.until : now + 600000,
      expiresAt: new Date(now + 600000),
    });
    return true;
  });
  check(allowed, 'Too many attempts. Try again in ten minutes.', 429);
  const m = (await ref.get()).data() as Stored;
  const candidate = (await derive(body.password, m?.salt ?? random(), 64)) as Buffer;
  check(
    m?.active &&
      timingSafeEqual(candidate, Buffer.from(m.hash, 'hex')) &&
      (!m.temporary || m.expires > Date.now()),
    failed,
    400,
  );
  const token = random();
  return team.firestore.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    const role = (await tx.get(team.collection('roles').doc(m.roleId))).data() as Role;
    check(
      current?.active && current.id === m.id && current.version === m.version && role,
      failed,
      400,
    );
    tx.delete(limit);
    tx.create(team.collection('sessions').doc(digest(token)), {
      username,
      member: m.id,
      version: m.version,
      role: role.version,
      expires: Date.now() + (m.temporary ? 600000 : 43200000),
      expiresAt: new Date(Date.now() + 43200000),
    });
    audit(
      tx,
      team,
      { id: m.id, name: m.name + ' (@' + username + ')', admin: false, access: role.access },
      'Team',
      'Signed in',
      role.name,
    );
    return { token, name: m.name, role: role.name, access: role.access, temporary: m.temporary };
  });
}
export async function changePassword(
  tx: Transaction,
  team: DocumentReference,
  actor: Actor,
  password: string,
) {
  check(actor.member?.temporary && actor.session);
  check(
    typeof password === 'string' && password.length >= 12 && password.length <= 256,
    'Choose a password with 12 to 256 characters.',
    400,
  );
  const ref = team.collection('members').doc(actor.member.username);
  const stored = (await tx.get(ref)).data()!;
  check(
    !timingSafeEqual(
      (await derive(password, stored.salt, 64)) as Buffer,
      Buffer.from(stored.hash, 'hex'),
    ),
    'Choose a different password.',
    400,
  );
  const version = stored.version + 1;
  tx.update(ref, { ...(await secret(password)), version, temporary: false, expires: 0 });
  tx.update(actor.session, { version, expires: Date.now() + 43200000 });
  audit(tx, team, actor, 'Team', 'Changed temporary password');
  return { temporary: false };
}
export async function manage(
  tx: Transaction,
  team: DocumentReference,
  actor: Actor,
  body: DocumentData,
) {
  check(actor.admin);
  const roles = team.collection('roles'),
    members = team.collection('members');
  const idPattern = /^[a-z0-9-]{10,50}$/i;
  if (body.action === 'role') {
    const name = String(body.name ?? '').trim();
    valid(name, /^.{1,60}$/, 'Name the role using up to 60 characters.');
    check(
      validAccess(body.access) && Object.keys(body.access).length === areas.length,
      'Payroll requires Employees and Attendance access.',
      400,
    );
    if (body.id) valid(body.id, idPattern);
    const id = body.id || randomUUID();
    const all = await tx.get(roles);
    const old = all.docs.find((d) => d.id === id)?.data();
    check(
      !body.id || (old && old.version === body.version),
      'The role changed. Refresh Team and try again.',
      409,
    );
    check(
      !all.docs.some((d) => d.id !== id && d.data().name.toLowerCase() === name.toLowerCase()),
      'That role name already exists.',
      409,
    );
    const affected = await tx.get(members.where('roleId', '==', id));
    check(
      !old || affected.docs.filter((d) => d.data().active).length === body.count,
      'The number of affected members changed. Refresh Team.',
      409,
    );
    tx.set(roles.doc(id), { id, name, version: (old?.version ?? 0) + 1, access: body.access });
    audit(
      tx,
      team,
      actor,
      'Team',
      old ? 'Updated role' : 'Created role',
      name +
        ' · ' +
        areas.map((a) => a + ' ' + ['off', 'read', 'write'][body.access[a]]).join(', '),
    );
    return { id };
  }
  const username = identity(body.username),
    ref = members.doc(username);
  const old = (await tx.get(ref)).data() as Stored | undefined;
  const create = body.action === 'create';
  if (create) check(!old, 'That username already exists.', 409);
  else
    check(
      old && old.id === body.id && old.version === body.version,
      'Member changed. Refresh Team first.',
      409,
    );
  const id = old?.id ?? randomUUID(),
    version = (old?.version ?? 0) + 1;
  const patch: DocumentData = { version };
  let temporary = '';
  let detail = '';
  if (create || body.action === 'assign') {
    valid(body.roleId, idPattern, 'Select a role.');
    const role = (await tx.get(roles.doc(body.roleId))).data();
    check(role, 'Select an existing role.', 400);
    patch.roleId = body.roleId;
    detail = ' · ' + role.name;
  }
  if (create || body.action === 'reset') {
    temporary = randomBytes(15).toString('base64url');
    Object.assign(patch, await secret(temporary), {
      temporary: true,
      expires: Date.now() + 86400000,
    });
    tx.delete(team.collection('attempts').doc(digest(username)));
  }
  const actions: Record<string, string> = {
    create: 'Created account',
    assign: 'Changed role',
    reset: 'Reset password',
    revoke: 'Revoked access',
    restore: 'Restored access',
    delete: 'Deleted account',
  };
  check(Object.hasOwn(actions, body.action), 'Unknown account action.', 400);
  if (create) {
    valid(body.name, /^.{1,80}$/, 'Enter a name.');
    check(body.name.trim());
    tx.create(ref, { ...patch, id, name: body.name.trim(), username, active: true });
  } else if (body.action === 'delete') tx.delete(ref);
  else {
    if (body.action === 'revoke' || body.action === 'restore')
      patch.active = body.action === 'restore';
    tx.update(ref, patch);
  }
  audit(tx, team, actor, 'Team', actions[body.action], username + detail + ' · ' + id);
  return { temporary, id };
}
