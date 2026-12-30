import type { IncomingMessage, ServerResponse } from 'node:http';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  getFirestore,
  type DocumentData,
  type DocumentReference,
  type Transaction,
} from 'firebase-admin/firestore';
import { areas, noAccess, type Area, type Role } from '../src/team.ts';
import {
  authenticate,
  signIn,
  manage,
  audit,
  publicMember,
  changePassword,
  type Actor,
} from './accounts.ts';
import { Problem, check, changes, workspace, project } from './permissions.ts';
import { driveRequest, driveCallback, driveConnected } from './drive.ts';

type Configuration = Record<string, string | undefined>;
export function teamApi(env: Configuration) {
  const owner = env.VITE_OWNER_UID,
    projectId = env.VITE_FIREBASE_PROJECT_ID;
  if (env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.GOOGLE_APPLICATION_CREDENTIALS)
    process.env.GOOGLE_APPLICATION_CREDENTIALS = env.GOOGLE_APPLICATION_CREDENTIALS;
  const admins = [owner, ...(env.VITE_ADMIN_UIDS || '').split(',').map((v) => v.trim())].filter(
    Boolean,
  );
  const account = env.TEAM_ACCOUNT_ID?.trim() || owner;
  const app = getApps().find((a) => a.name === 'team') ?? initializeApp({ projectId }, 'team');
  const db = getFirestore(app);
  const team = db.collection('teams').doc(owner || 'unconfigured');
  const root = db.collection('owners').doc(owner || 'unconfigured');
  async function verify(token: string): Promise<Actor> {
    const identity = await getAuth(app)
      .verifyIdToken(token)
      .catch(() => null);
    check(
      identity &&
        identity.firebase.sign_in_provider === 'google.com' &&
        admins.includes(identity.uid),
      'Admin sign-in required.',
      401,
    );
    return {
      admin: true,
      id: identity.uid,
      name: identity.email || identity.name || 'Admin',
      access: noAccess(),
    };
  }
  async function handle(action: string, data: DocumentData, bearer: string, memberToken: string) {
    check(owner && projectId, 'Configure the payroll project and owner before using Team.', 503);
    if (action === 'login') {
      check(
        typeof data.account === 'string' && data.account.length <= 128,
        'Enter the account ID.',
        400,
      );
      check(data.account === account, 'Check the account ID, username and password.', 400);
      return signIn(team, data);
    }
    if (!memberToken) check(bearer, 'Admin sign-in required.', 401);
    const admin = memberToken ? null : await verify(bearer);
    if (action.startsWith('drive/'))
      return driveRequest({ env, team, root, admin, memberToken, action, data });
    return db.runTransaction(async (tx) => {
      const actor =
        admin ??
        (await authenticate(
          tx,
          team,
          memberToken,
          action === 'session' || action === 'password' || action === 'logout',
        ));
      const area = data.area as Area;
      if (action === 'logout' && actor.session) {
        tx.delete(actor.session);
        audit(tx, team, actor, 'Team', 'Signed out');
        return {};
      }
      if (action === 'password') return changePassword(tx, team, actor, data.password);
      if (action === 'session') {
        check(actor.role && actor.member);
        return {
          access: actor.access,
          role: actor.role.name,
          name: actor.member.name,
          temporary: actor.member.temporary,
          drive: driveConnected(
            env,
            (await tx.get(team.collection('private').doc('drive'))).data(),
          ),
        };
      }
      if (action === 'event') {
        if (!actor.admin)
          check(['Viewed', 'Exported', 'Print requested', 'Opened'].includes(data.action));
        check(['string', 'undefined'].includes(typeof data.target));
        check(typeof area === 'string');
        check(
          areas.includes(area)
            ? actor.admin || actor.access[area] > 0
            : String(area) === 'Overview' ||
                (actor.admin && ['Settings', 'Team', 'Workspace'].includes(area)),
        );
        check(
          [
            'Signed in',
            'Signed out',
            'Viewed',
            'Exported',
            'Print requested',
            'Opened',
            'Downloaded',
            'Uploaded',
            'Deleted',
            'Saved',
            'Imported',
          ].includes(data.action),
        );
        audit(tx, team, actor, area, data.action, data.target);
        return {};
      }
      if (action === 'load' || action === 'save') {
        check(!actor.admin);
        if (action === 'save') check(areas.includes(area) && actor.access[area] === 2);
        const state = await workspace(tx, root, actor.access);
        if (action === 'load') {
          audit(
            tx,
            team,
            actor,
            'Overview',
            'Loaded workspace',
            areas.filter((k) => actor.access[k]).join(', '),
          );
          return project(state, actor.access);
        }
        check(areas.includes(area));
        let edits: ReturnType<typeof changes>;
        try {
          edits = changes(state, data.next, actor.access, area);
        } catch (e) {
          if (e instanceof Problem) throw e;
          throw new Problem(
            e instanceof TypeError ? 'Check the record and try again.' : (e as Error).message,
            400,
          );
        }
        const consumed = new Map<string, DocumentReference>();
        for (const [path, value] of edits) {
          const group = path.split('/')[0];
          const files =
            group === 'files'
              ? [value]
              : group === 'businessExpenses'
                ? (value as any).invoices
                : [];
          for (const f of files as any[]) {
            const known =
              group === 'files' ? state.files : state.business!.expenses.flatMap((e) => e.invoices);
            const prior = known.find((old) => old.id === f.id);
            if (prior)
              check(
                group === 'files' ||
                  state
                    .business!.expenses.find((e) => e.id === (value as any).id)
                    ?.invoices.some((i) => i.id === f.id),
                'You cannot move invoices between expenses.',
              );
            else {
              check(typeof f.id === 'string' && /^[\w-]+$/.test(f.id));
              const upload = team.collection('uploads').doc(f.id);
              const info = (await tx.get(upload)).data();
              check(
                info?.actor === actor.id &&
                  info.area === area &&
                  info.target === (group === 'files' ? f.code : (value as any).id),
                'Use a file uploaded for this record.',
              );
              check(!consumed.has(f.id) && info.expiresAt.toMillis() > Date.now());
              consumed.set(f.id, upload);
            }
          }
        }
        for (const upload of consumed.values()) tx.delete(upload);
        for (const [path, value] of edits)
          tx.set(db.doc(root.path + '/' + path), value as DocumentData);
        if (edits.length) {
          tx.set(root.collection('meta').doc('revision'), { value: state.revision + 1 });
          const imports = edits.find(([k]) => k.startsWith('imports/'))?.[1] as
            DocumentData | undefined;
          const label =
            imports && !/attendance correction/i.test(imports.name) ? 'Imported' : 'Saved';
          audit(
            tx,
            team,
            actor,
            area,
            label,
            edits
              .sort(([path]) => (path.startsWith('imports/') ? -1 : 0))
              .map(([k, v]) => {
                const doc = v as DocumentData;
                return k.startsWith('attendance/')
                  ? k + ' · ' + doc.rows.length + ' rows'
                  : k.startsWith('imports/')
                    ? doc.name
                    : k;
              })
              .join(', '),
          );
        }
        return { revision: state.revision + Number(!!edits.length) };
      }
      check(actor.admin);
      if (action === 'list') {
        const [members, roles, drive] = await Promise.all([
          tx.get(team.collection('members')),
          tx.get(team.collection('roles')),
          tx.get(team.collection('private').doc('drive')),
        ]);
        // The first Team view and its audit entry share one request and one outcome.
        if (data.view === true) audit(tx, team, actor, 'Team', 'Viewed');
        return {
          members: members.docs.map((d) => publicMember(d.data() as any)),
          roles: roles.docs.map((d) => d.data()),
          drive: driveConnected(env, drive.data()),
          account,
        };
      }
      if (action === 'activity') {
        const cutoff = new Date();
        const first = cutoff.getUTCDate();
        cutoff.setUTCDate(1);
        cutoff.setUTCMonth(cutoff.getUTCMonth() - 12);
        const last = new Date(
          Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
        ).getUTCDate();
        cutoff.setUTCDate(Math.min(first, last));
        let query = team
          .collection('activity')
          .where('at', '>', cutoff.toISOString())
          .orderBy('at', 'desc');
        if (data.cursor) {
          check(typeof data.cursor === 'string' && /^[a-zA-Z0-9]{20}$/.test(data.cursor));
          const anchor = await tx.get(team.collection('activity').doc(data.cursor));
          if (anchor.exists) query = query.startAfter(anchor);
        }
        const events = (await tx.get(query.limit(250))).docs;
        return {
          events: events.map((d) => ({ id: d.id, ...d.data() })),
          cursor: events.length === 250 ? events.at(-1)?.id : null,
        };
      }
      if (action === 'manage') return manage(tx, team, actor, data);
      throw new Problem('Unknown request.', 404);
    });
  }
  return async function api(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (
        req.method === 'GET' &&
        ['/drive/callback', '/api/team/drive/callback'].includes(req.url?.split('?')[0] ?? '')
      )
        return await driveCallback(req, res, team, env);
      check(
        !req.headers['sec-fetch-site'] ||
          ['same-origin', 'none'].includes(req.headers['sec-fetch-site']),
        'Open payroll from the company sign-in page.',
      );
      check(
        req.method === 'POST' && req.headers['content-type'] === 'application/json',
        'Use JSON POST requests.',
        400,
      );
      let length = 0;
      const parts = [];
      for await (const part of req) {
        length += part.length;
        check(length <= 12 * 1024 * 1024, 'Request too large.', 413);
        parts.push(part);
      }
      let data;
      try {
        data = JSON.parse(Buffer.concat(parts).toString());
      } catch {
        throw new Problem('Request must be JSON.', 400);
      }
      check(data && typeof data === 'object' && !Array.isArray(data), 'Invalid request.', 400);
      const header = req.headers.authorization || '';
      const member = header.startsWith('Team ') ? header.slice(5) : '';
      if (member) check(/^[A-Za-z0-9_-]{32}$/.test(member), 'Sign in again.', 401);
      const admin = header.startsWith('Bearer ') ? header.slice(7) : '';
      const result = await handle(
        (req.url ?? '').split('?')[0].replace(/^\/(?:api\/team\/)?/, ''),
        data,
        admin,
        member,
      );
      if (result instanceof Response) {
        res.setHeader(
          'Content-Type',
          result.headers.get('Content-Type') || 'application/octet-stream',
        );
        res.setHeader('Content-Disposition', 'attachment');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(Buffer.from(await result.arrayBuffer()));
      } else res.end(JSON.stringify(result));
    } catch (error) {
      if (error instanceof Problem) {
        res.statusCode = error.status;
        res.end(JSON.stringify({ error: error.message }));
        return;
      }
      // Firestore's Admin SDK reports gRPC status 7 for IAM denials. This is
      // separate from a verified user's role, which is checked above.
      const code = (error as { code?: unknown })?.code;
      const accessDenied =
        code === 7 || code === 'PERMISSION_DENIED' || code === 'permission-denied';
      const missingCredentials =
        code === 16 ||
        code === 'app/invalid-credential' ||
        (error instanceof Error &&
          /could not load the default credentials|invalid_grant|default credentials.*not found/i.test(
            error.message,
          ));
      console.error(
        'Team service:',
        typeof code === 'number' || typeof code === 'string' ? code : 'unavailable',
      );
      res.statusCode = 503;
      if (accessDenied || missingCredentials) {
        res.end(
          JSON.stringify({
            code: accessDenied ? 'team/firestore-access' : 'team/server-credentials',
            error: accessDenied
              ? 'Firestore denied the Team server access to this workspace.'
              : 'The Team server needs valid Google credentials.',
          }),
        );
        return;
      }
      res.end(JSON.stringify({ error: 'The Team service is unavailable. Try again in a moment.' }));
    }
  };
}
export async function cleanUp(team: DocumentReference) {
  for (const name of ['activity', 'attempts', 'sessions', 'uploads', 'connections']) {
    for (;;) {
      const expired = await team
        .collection(name)
        .where('expiresAt', '<=', new Date())
        .limit(300)
        .get();
      if (expired.size) {
        const batch = team.firestore.batch();
        for (const doc of expired.docs) batch.delete(doc.ref, { lastUpdateTime: doc.updateTime });
        await batch.commit();
      }
      if (expired.size < 300) break;
    }
  }
}
