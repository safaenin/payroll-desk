import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DocumentReference, DocumentData } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import { authenticate, audit, type Actor } from './accounts.ts';
import { check } from './permissions.ts';

type Env = Record<string, string | undefined>;
function oauth(env: Env) {
  check(
    env.DRIVE_CLIENT_ID && env.DRIVE_CLIENT_SECRET && env.DRIVE_REDIRECT_URI,
    'Set the server’s Drive client ID, secret and redirect URI first.',
    503,
  );
  return {
    client_id: env.DRIVE_CLIENT_ID,
    client_secret: env.DRIVE_CLIENT_SECRET,
    redirect_uri: env.DRIVE_REDIRECT_URI,
  };
}
async function exchange(env: Env, params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ ...oauth(env), ...params }),
  });
  check(res.ok, 'Ask an admin to reconnect company Drive.', 409);
  return res.json();
}
export async function driveCallback(
  req: IncomingMessage,
  res: ServerResponse,
  team: DocumentReference,
  env: Env,
) {
  const params = new URL(req.url!, 'https://localhost').searchParams,
    state = params.get('state'),
    code = params.get('code');
  check(state && /^[a-f0-9-]{36}$/.test(state) && code, 'Drive connection cancelled.');
  const ref = team.collection('connections').doc(state);
  const actor = await team.firestore.runTransaction(async (tx) => {
    const record = (await tx.get(ref)).data();
    check(record && record.expiresAt.toMillis() > Date.now());
    tx.delete(ref);
    return record.actor;
  });
  const token = await exchange(env, { code, grant_type: 'authorization_code' });
  check(token.refresh_token, 'Reconnect and grant offline access.', 400);
  await team.firestore.runTransaction(async (tx) => {
    tx.set(team.collection('private').doc('drive'), { refresh: token.refresh_token });
    audit(tx, team, actor, 'Team', 'Connected company Drive');
  });
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Type', 'text/plain');
  res.end('Company Drive connected. Return to Team and refresh the list.');
}
export async function driveRequest({
  env,
  team,
  root,
  admin,
  memberToken,
  action,
  data,
}: {
  env: Env;
  team: DocumentReference;
  root: DocumentReference;
  admin: Actor | null;
  memberToken: string;
  action: string;
  data: DocumentData;
}) {
  if (action === 'drive/connect') {
    check(admin?.admin);
    const state = randomUUID();
    const { client_id, redirect_uri } = oauth(env);
    await team
      .collection('connections')
      .doc(state)
      .create({ actor: admin, expiresAt: new Date(Date.now() + 300000) });
    return {
      url:
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id,
          redirect_uri,
          response_type: 'code',
          access_type: 'offline',
          prompt: 'consent',
          scope: 'https://www.googleapis.com/auth/drive.file',
          state,
        }),
    };
  }
  const area = data.area;
  check(area === 'Documents' || area === 'Expenses');
  const upload = action === 'drive/upload';
  check(upload || action === 'drive/file');
  const { actor, refresh, parent } = await team.firestore.runTransaction(async (tx) => {
    const actor = admin ?? (await authenticate(tx, team, memberToken));
    check(actor.admin || actor.access[area as 'Documents' | 'Expenses'] >= (upload ? 2 : 1));
    const refresh = (await tx.get(team.collection('private').doc('drive'))).data()?.refresh;
    check(refresh, 'Ask an admin to connect company Drive from Team.', 409);
    let parent = '';
    if (upload) {
      check(typeof data.target === 'string' && data.target.length > 0 && data.target.length <= 200);
      check(typeof data.name === 'string' && !/[\x00-\x1F\x7F/\\]/.test(data.name));
      if (area === 'Documents') {
        const employee = (
          await tx.get(root.collection('employees').doc(encodeURIComponent(data.target)))
        ).data();
        check(employee && !employee.mergedInto, 'Select an existing employee.', 400);
        parent = employee.name + '-' + employee.code;
      } else parent = 'Expense invoices';
    } else {
      check(typeof data.id === 'string' && /^[\w-]+$/.test(data.id));
      const pending = (await tx.get(team.collection('uploads').doc(data.id))).data();
      const known =
        (pending?.actor === actor.id &&
          pending.area === area &&
          pending.expiresAt.toMillis() > Date.now()) ||
        (area === 'Documents'
          ? (await tx.get(root.collection('files').doc(data.id))).exists &&
            !(await tx.get(root.collection('fileDeletions').doc(data.id))).exists
          : (await tx.get(root.collection('businessExpenses'))).docs.some(
              (d) => !d.data().deletion && d.data().invoices?.some((i: any) => i.id === data.id),
            ));
      check(known, 'File unavailable.', 404);
    }
    return { actor, refresh, parent };
  });
  const { access_token } = await exchange(env, {
    refresh_token: refresh,
    grant_type: 'refresh_token',
  });
  async function drive(endpoint: string, options: RequestInit = {}) {
    const response = await fetch('https://www.googleapis.com/' + endpoint, {
      ...options,
      headers: { ...options.headers, Authorization: 'Bearer ' + access_token },
    });
    check(
      response.ok,
      'Company Drive could not access the file. Ask an admin to check the connection and file ownership.',
      409,
    );
    return response;
  }
  if (!upload) {
    const response = await drive('drive/v3/files/' + data.id + '?alt=media');
    await team.firestore.runTransaction(async (tx) => {
      const current = admin ?? (await authenticate(tx, team, memberToken));
      audit(tx, team, current, area, 'Downloaded', data.id);
    });
    return response;
  }
  check(typeof data.bytes === 'string' && typeof data.name === 'string' && data.name.length <= 250);
  const bytes = Buffer.from(data.bytes, 'base64');
  check(bytes.length && bytes.length <= 5242880, 'Choose a file up to 5 MB.', 400);
  const key = area === 'Documents' ? 'employeeCode' : 'expenseId';
  async function folder(name: string, tag: string, base: string) {
    const query =
      "trashed=false and mimeType='application/vnd.google-apps.folder' and '" +
      base +
      "' in parents and name='" +
      name.replaceAll('\\', '\\\\').replaceAll("'", "\\'") +
      "'";
    const { files } = await (
      await drive('drive/v3/files?' + new URLSearchParams({ q: query, fields: 'files(id)' }))
    ).json();
    if (files.length) return files[0].id;
    return (
      await (
        await drive('drive/v3/files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [base],
            appProperties: { payrollFolder: tag },
          }),
        })
      ).json()
    ).id;
  }
  const base =
    area === 'Documents'
      ? await folder('employees', 'employees', 'root')
      : await folder('Business invoices', 'business-invoices', 'root');
  const id = await folder(parent, area === 'Documents' ? 'employee' : 'invoices', base);
  const boundary = randomUUID();
  const type = ['image/jpeg', 'image/png', 'application/pdf', 'image/webp'].includes(data.type)
    ? data.type
    : 'application/octet-stream';
  const metadata = { name: data.name, parents: [id], appProperties: { [key]: data.target } };
  const file = await (
    await drive('upload/drive/v3/files?uploadType=multipart&fields=id,name', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body: Buffer.concat([
        Buffer.from(
          '--' +
            boundary +
            '\r\nContent-Type: application/json\r\n\r\n' +
            JSON.stringify(metadata) +
            '\r\n--' +
            boundary +
            '\r\nContent-Type: ' +
            type +
            '\r\n\r\n',
        ),
        bytes,
        Buffer.from('\r\n--' + boundary + '--'),
      ]),
    })
  ).json();
  await team.firestore.runTransaction(async (tx) => {
    const current = admin ?? (await authenticate(tx, team, memberToken));
    tx.create(team.collection('uploads').doc(file.id), {
      actor: current.id,
      area,
      target: data.target,
      expiresAt: new Date(Date.now() + 86400000),
    });
    audit(tx, team, current, area, 'Uploaded', data.target + ' · ' + file.id);
  });
  return {
    id: file.id,
    name: file.name,
    url: '#company-file',
    uploadedAt: new Date().toISOString(),
  };
}
