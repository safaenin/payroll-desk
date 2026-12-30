import { createServer } from 'node:http';
import { vi, onTestFinished } from 'vitest';
import { getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { teamApi } from '../server/api';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { noAccess } from '../src/team';
import {
  manage,
  authenticate,
  signIn,
  changePassword,
  publicMember,
  type Actor,
} from '../server/accounts';
import { project, changes, workspace } from '../server/permissions';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
describe.skipIf(!emulator)('team access in the emulator', () => {
  const app = initializeApp({ projectId: 'demo-payroll-team' }, 'test-team-' + crypto.randomUUID());
  const db = getFirestore(app);
  const team = db.collection('teams').doc(crypto.randomUUID());
  const other = db.collection('teams').doc(crypto.randomUUID());
  const root = db.collection('owners').doc(team.id);
  const admin: Actor = { admin: true, id: 'test-admin', name: 'Test admin', access: noAccess() };
  const edit = (data: object) => db.runTransaction((tx) => manage(tx, team, admin, data));
  const access = { ...noAccess(), Attendance: 2 as const };
  const username = 'clerk.1';
  const create = async () => {
    const role = await edit({ action: 'role', name: 'Clerk ' + crypto.randomUUID(), access });
    const user = await edit({
      action: 'create',
      name: 'Isolated clerk',
      username,
      roleId: role.id,
    });
    const password = user.temporary!;
    const { token } = await signIn(team, { username, password });
    await db.runTransaction(async (tx) =>
      changePassword(
        tx,
        team,
        await authenticate(tx, team, token, true),
        'Clerk-test-passphrase-2026',
      ),
    );
    return { token, role, user, password };
  };
  beforeAll(async () => {
    if (!emulator || !/^(localhost|127\.0\.0\.1):\d+$/.test(emulator))
      throw Error('Use a local emulator.');
    await root
      .collection('employees')
      .doc('C1')
      .set({
        code: 'C1',
        name: 'Test employee',
        active: true,
        rates: [{ dailyMinor: 50000 }],
        bankType: 'SBI',
      });
    await root
      .collection('runs')
      .doc('2026-07')
      .set({ month: '2026-07', lines: [{ code: 'C1', net: 50000 }] });
  });
  afterAll(async () => {
    await db.recursiveDelete(team);
    await db.recursiveDelete(other);
    await db.recursiveDelete(root);
    await deleteApp(app);
  });
  it('keeps a temporary session out of the workspace and invalidates old credentials', async () => {
    const { user, role, token, password } = await create();
    await expect(signIn(other, { username, password })).rejects.toThrow();
    await expect(signIn(team, { username, password })).rejects.toThrow();
    const second = await signIn(team, { username, password: 'Clerk-test-passphrase-2026' });
    const actor = await db.runTransaction((tx) => authenticate(tx, team, token));
    expect(actor.access).toEqual(access);
    expect(
      publicMember((await team.collection('members').doc(username).get()).data() as any),
    ).not.toHaveProperty('hash');
    const state = await db.runTransaction((tx) => workspace(tx, root, access));
    const safe = JSON.parse(JSON.stringify(project(state, access)));
    expect(safe.employees[0].name).toBe('Test employee');
    expect(JSON.stringify(safe)).not.toMatch(/50000|SBI/);
    expect(safe.runs).toEqual([]);
    expect(changes(state, safe, access, 'Attendance')).toEqual([]);
    const row = {
      code: 'C1',
      date: '2026-07-10',
      name: 'Test employee',
      payable: 1,
      role: 'Staff',
      status: 'P',
      store: 'Test',
      primaryStore: 'Test',
    };
    const updated = { ...safe, attendance: [row] };
    expect(changes(state, updated, access, 'Attendance')).toHaveLength(1);
    expect(() =>
      changes(state, { ...updated, attendance: [{ ...row, code: 'C2' }] }, access, 'Attendance'),
    ).toThrow();
    expect(() => changes(state, updated, { ...access, Attendance: 1 }, 'Attendance')).toThrow();
    expect(() => changes(state, { ...updated, employees: [] }, access, 'Attendance')).toThrow();
    expect(() =>
      changes(
        state,
        { ...updated, employees: [{ ...safe.employees[0], name: 'Forged' }] },
        access,
        'Attendance',
      ),
    ).toThrow();
    expect(() =>
      changes(state, { ...updated, files: [{ id: 'x' }] }, access, 'Attendance'),
    ).toThrow();
    expect(() => changes(state, { ...updated, revision: 90 }, access, 'Attendance')).toThrow();
    await edit({
      action: 'role',
      id: role.id,
      version: 1,
      count: 1,
      access: { ...access, Attendance: 1 },
      name: 'Viewer',
    });
    for (const t of [token, second.token])
      await expect(db.runTransaction((tx) => authenticate(tx, team, t))).rejects.toThrow();
    const next = await signIn(team, { username, password: 'Clerk-test-passphrase-2026' });
    const reset = await edit({ action: 'reset', username, id: user.id, version: 2 });
    await expect(db.runTransaction((tx) => authenticate(tx, team, next.token))).rejects.toThrow();
    const first = await signIn(team, { username, password: reset.temporary });
    await expect(db.runTransaction((tx) => authenticate(tx, team, first.token))).rejects.toThrow();
    await edit({ action: 'revoke', username, id: user.id, version: 3 });
    await expect(signIn(team, { username, password: reset.temporary })).rejects.toThrow();
    await edit({ action: 'delete', username, id: user.id, version: 4 });
    expect(
      (await team.collection('activity').where('actorId', '==', user.id).get()).size,
    ).toBeGreaterThan(0);
  }, 30000);
});

describe.skipIf(!emulator)('team HTTP boundary', () => {
  async function startApi() {
    if (!emulator || !/^(localhost|127\.0\.0\.1):\d+$/.test(emulator))
      throw Error('Use the isolated emulator.');
    const owner = crypto.randomUUID();
    const api = teamApi({
      VITE_FIREBASE_PROJECT_ID: 'demo-team-api',
      VITE_OWNER_UID: owner,
      TEAM_ACCOUNT_ID: 'sample',
      DRIVE_CLIENT_ID: 'fixture',
      DRIVE_CLIENT_SECRET: 'demo',
      DRIVE_OWNER_EMAIL: 'owner@example.test',
      DRIVE_REDIRECT_URI: 'http://127.0.0.1/api/team/drive/callback',
    });
    const app = getApp('team'),
      db = getFirestore(app);
    const admin = vi.spyOn(getAuth(app), 'verifyIdToken').mockImplementation(async (token) => {
      if (token !== 'test-admin') throw Error('Unknown');
      return {
        uid: owner,
        email: 'test@example.test',
        firebase: { sign_in_provider: 'google.com' },
      } as any;
    });
    const server = createServer((req, res) => void api(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as any).port;
    const team = db.collection('teams').doc(owner),
      root = db.collection('owners').doc(owner);
    onTestFinished(async () => {
      admin.mockRestore();
      server.close();
      await db.recursiveDelete(team);
      await db.recursiveDelete(root);
      await deleteApp(app);
    });
    const session = { auth: 'Bearer test-admin' };
    const post = (path: string, body: object) =>
      fetch('http://127.0.0.1:' + port + '/api/team/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: session.auth },
        body: JSON.stringify(body),
      });
    async function call(path: string, body: object = {}, expected = 200) {
      const response = await post(path, body);
      const payload = await response.json();
      expect(response.status, JSON.stringify(payload.error)).toBe(expected);
      return payload;
    }
    return { db, team, root, port, call, post, session };
  }

  it('signs in, saves only in the assigned area and refuses stale sessions', async () => {
    const { db, team, root, port, call, session } = await startApi();
    const access = { ...noAccess(), Attendance: 2, Documents: 2 };
    const role = await call('manage', { action: 'role', name: 'Attendance only', access });
    const account = await call('manage', {
      action: 'create',
      username: 'clerk1',
      name: 'Team clerk',
      roleId: role.id,
    });
    const login = { username: 'clerk1', password: account.temporary, account: 'sample' };
    // Admin authentication has succeeded. A rejected server credential must not
    // imply that the signed-in administrator lost their role.
    const failedRead = vi
      .spyOn(db, 'runTransaction')
      .mockRejectedValueOnce(
        Object.assign(new Error('IAM denied access to a private server resource'), { code: 7 }),
      );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failure = await call('list', { view: true }, 503);
      expect(failure.code).toBe('team/firestore-access');
      expect(failure.error).toContain('Firestore');
      expect(JSON.stringify(failure)).not.toContain('private server resource');
    } finally {
      failedRead.mockRestore();
      log.mockRestore();
    }
    const teamInfo = await call('list', { view: true });
    const historyAfterRetry = await call('activity');
    expect(
      historyAfterRetry.events.filter(
        (event: any) => event.area === 'Team' && event.action === 'Viewed',
      ),
    ).toHaveLength(1);

    expect(teamInfo.members).toHaveLength(1);
    expect(JSON.stringify(teamInfo)).not.toContain(account.temporary);
    await root
      .collection('employees')
      .doc('E1')
      .set({ code: 'E1', name: 'Staff', active: true, rates: [{ dailyMinor: 1234567 }] });
    session.auth = '';
    await call('login', { ...login, account: 'another' }, 400);
    const result = await call('login', login);
    session.auth = 'Team ' + result.token;
    expect((await call('session')).temporary).toBe(true);
    await call('load', {}, 403);
    await call('password', { password: 'Correct-test-password-95173' });
    await call('list', {}, 403);
    await call('event', { area: 'Team', action: 'Viewed' }, 403);
    await call('event', { area: 'Attendance', action: 'Saved', target: 'Forged status' }, 403);
    await call('activity', {}, 403);
    await call('manage', { action: 'revoke' }, 403);
    const state = await call('load');
    expect(JSON.stringify(state)).not.toContain('1234567');
    expect(state.employees[0].name).toBe('Staff');
    const next = {
      ...state,
      attendance: [
        {
          code: 'E1',
          name: 'Staff',
          date: '2026-06-01',
          role: 'Clerk',
          payable: 1,
          store: 'Unit',
          primaryStore: 'Unit',
          status: 'P',
        },
      ],
    };
    await call('save', { area: 'Employees', next }, 403);
    expect(await call('save', { area: 'Attendance', next })).toEqual({ revision: 1 });
    await call('save', { area: 'Attendance', next }, 409);
    expect((await call('load')).attendance).toHaveLength(1);
    await call('save', { area: 'Attendance', next: { ...state, revision: 1 } }, 403);
    await call('drive/file', { area: 'Expenses', id: 'missing' }, 403);
    await call('drive/file', { area: 'Documents', id: 'missing' }, 409);
    const provider = global.fetch;
    const driveOps: string[] = [];
    let driveAccount = 'member@example.test';
    let driveId = 'company-id';
    let shared = false;
    const stub = vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      const path = String(url);
      if (path.startsWith('http://127.0.0.1:')) return provider(url, opts);
      driveOps.push(path);
      if (path.startsWith('https://oauth2.googleapis.com/token'))
        return Response.json({
          access_token: 'emulator-drive',
          refresh_token: 'emulator-refresh',
        });
      if (path.includes('/drive/v3/about?'))
        return Response.json({
          user: { emailAddress: driveAccount, permissionId: driveId },
        });
      if (path.includes('?alt=media'))
        return new Response('fixture content', {
          headers: { 'Content-Type': 'application/pdf' },
        });
      if (path.includes('uploadType=multipart'))
        return Response.json({ id: 'demo_doc1', name: 'employee.pdf' });
      if (path.includes('/drive/v3/files?'))
        return Response.json({ files: [{ id: 'demo_folder', ownedByMe: true, shared }] });
      throw Error('Unexpected request');
    });
    try {
      await call('drive/connect', {}, 403);
      const memberAuth = session.auth;
      session.auth = 'Bearer test-admin';
      const connect = async (expected: number) => {
        const { url } = await call('drive/connect');
        const params = new URL(url).searchParams;
        expect(params.get('login_hint')).toBe('owner@example.test');
        expect(params.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');
        const callback =
          'http://127.0.0.1:' +
          port +
          '/api/team/drive/callback?code=fixture&state=' +
          params.get('state');
        expect((await provider(callback)).status).toBe(expected);
        expect((await provider(callback)).status).toBe(403);
      };
      const connection = team.collection('private').doc('drive');
      await connect(403);
      expect((await connection.get()).exists).toBe(false);
      driveAccount = 'owner@example.test';
      await connect(200);
      expect((await connection.get()).data()?.ownerId).toBe('company-id');
      driveAccount = 'member@example.test';
      await connect(403);
      expect((await connection.get()).data()?.email).toBe('owner@example.test');
      session.auth = memberAuth;
      const sample = {
        area: 'Documents',
        target: 'E1',
        name: 'example.pdf',
        bytes: Buffer.from('sample').toString('base64'),
        type: 'application/pdf',
      };
      await call('drive/upload', sample, 403);
      driveAccount = 'owner@example.test';
      driveId = 'replacement-account';
      await call('drive/upload', sample, 403);
      driveId = 'company-id';
      shared = true;
      await call('drive/upload', sample, 409);
      expect(driveOps.some((url) => url.includes('/upload/'))).toBe(false);
      shared = false;
      await call('drive/file', { area: 'Documents', id: 'other' }, 404);
      const reference = await call('drive/upload', {
        area: 'Documents',
        target: 'E1',
        name: 'employee.pdf',
        bytes: Buffer.from('sample').toString('base64'),
        type: 'application/pdf',
      });
      const update = await call('load');
      await call('save', {
        area: 'Documents',
        next: { ...update, files: [{ ...reference, code: 'E1' }] },
      });
      const download = await provider('http://127.0.0.1:' + port + '/api/team/drive/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: session.auth },
        body: JSON.stringify({ area: 'Documents', id: reference.id }),
      });
      expect(await download.text()).toBe('fixture content');
      expect(driveOps.some((u) => u.includes('demo_doc1?alt=media'))).toBe(true);
      const reload = await call('load');
      expect(reload.files[0].url).not.toContain('https://');
      await call('save', { area: 'Documents', next: { ...reload, files: [] } }, 403);
      await call(
        'save',
        {
          area: 'Documents',
          next: { ...reload, files: [...reload.files, { ...reload.files[0], id: 'unknown' }] },
        },
        403,
      );
    } finally {
      stub.mockRestore();
    }
    const original = session.auth;
    session.auth = 'Bearer test-admin';
    await team
      .collection('activity')
      .doc()
      .set({ at: '2001-01-01T00:00:00.000Z', action: 'Old event', expiresAt: new Date(0) });
    const history = await call('activity');
    expect(history.events.some((e: any) => e.action === 'Old event')).toBe(false);
    expect(history.events.some((e: any) => e.actorId === account.id && e.action === 'Saved')).toBe(
      true,
    );
    await call('manage', { action: 'revoke', username: 'clerk1', version: 2, id: account.id });
    session.auth = original;
    await call('load', {}, 401);
  }, 30000);
  describe.each(['Documents', 'Expenses'] as const)('%s through company Drive', (area) => {
    const document = area === 'Documents';
    const other = document ? 'Expenses' : 'Documents';
    const target = document ? 'E1' : 'purchase1';
    const oldId = document ? 'old_document' : 'old_invoice';
    const newId = document ? 'new_document' : 'new_invoice';
    const upload = {
      area,
      target,
      name: 'private.pdf',
      type: 'application/pdf',
      bytes: Buffer.from('new fixture').toString('base64'),
    };

    async function setup() {
      const { team, root, session, call, post } = await startApi();
      const original = {
        id: oldId,
        name: 'existing.pdf',
        url: 'https://drive.google.com/file/d/' + oldId + '/view',
        uploadedAt: '2026-01-02T00:00:00Z',
      };
      await team.collection('private').doc('drive').set({
        owner: team.id,
        email: 'owner@example.test',
        ownerId: 'company-id',
        refresh: 'only-company-refresh',
      });
      if (document) {
        await root.collection('employees').doc(target).set({ code: target, name: 'Fixture' });
        await root
          .collection('files')
          .doc(oldId)
          .set({ ...original, code: target });
      } else {
        await root.collection('businessBrands').doc('b1').set({ id: 'b1', name: 'Fixture' });
        await root.collection('businessRegistrations').doc('r1').set({ id: 'r1', name: 'Company' });
        await root
          .collection('businessExpenses')
          .doc(target)
          .set({
            id: target,
            description: 'Laptop',
            supplier: 'Shop',
            date: '2026-01-02',
            amount: 1000,
            gst: 0,
            registrationId: 'r1',
            allocations: [{ brandId: 'b1', amount: 1000 }],
            invoiceStatus: 'attached',
            invoices: [original],
            payments: [],
            gstStatus: 'not-applicable',
            invoiceNumber: 'INV1',
            category: 'Equipment',
            notes: '',
            employeeCode: '',
            gstPeriod: '',
            review: false,
          });
      }
      const folderAccess = { ownedByMe: true, shared: false };
      const provider = global.fetch;
      const google = vi.fn(async (url: URL, opts?: RequestInit) => {
        if (url.href === 'https://oauth2.googleapis.com/token') {
          const form = new URLSearchParams(String(opts?.body));
          expect(form.get('grant_type')).toBe('refresh_token');
          expect(form.get('refresh_token')).toBe('only-company-refresh');
          return Response.json({ access_token: 'company-grant' });
        }
        expect(url.origin).toBe('https://www.googleapis.com');
        expect(new Headers(opts?.headers).get('Authorization')).toBe('Bearer company-grant');
        if (url.pathname === '/drive/v3/about')
          return Response.json({
            user: { emailAddress: 'owner@example.test', permissionId: 'company-id' },
          });
        if (url.pathname === '/drive/v3/files') {
          const q = url.searchParams.get('q')!;
          expect(q).toContain("'me' in owners");
          const folder = q.includes("'root' in parents") ? 'base' : 'private';
          if (folder === 'private') expect(q).toContain("'base' in parents");
          return Response.json({ files: [{ id: folder, ...folderAccess }] });
        }
        if (url.pathname === '/upload/drive/v3/files') {
          expect(opts?.method).toBe('POST');
          const body = String(opts?.body);
          expect(body).toContain('"parents":["private"]');
          expect(body).toContain(
            JSON.stringify({ [document ? 'employeeCode' : 'expenseId']: target }),
          );
          expect(body).toContain('new fixture');
          return Response.json({ id: newId, name: upload.name });
        }
        if (
          url.searchParams.get('alt') === 'media' &&
          [oldId, newId].some((id) => url.pathname === '/drive/v3/files/' + id)
        )
          return new Response(url.pathname.endsWith(oldId) ? 'old fixture' : 'new fixture', {
            headers: { 'Content-Type': 'application/pdf' },
          });
        throw Error('Unexpected Drive request.');
      });
      const stub = vi
        .spyOn(global, 'fetch')
        .mockImplementation((url, opts) =>
          String(url).startsWith('http://127.0.0.1:')
            ? provider(url, opts)
            : google(new URL(String(url)), opts),
        );
      onTestFinished(() => {
        stub.mockRestore();
      });
      async function member(username: string, permission: 0 | 1 | 2) {
        session.auth = 'Bearer test-admin';
        const role = await call('manage', {
          action: 'role',
          name: username,
          access: { ...noAccess(), [area]: permission, [other]: permission ? 0 : 2 },
        });
        const account = await call('manage', {
          action: 'create',
          username,
          name: username,
          roleId: role.id,
        });
        session.auth = '';
        const login = await call('login', {
          account: 'sample',
          username,
          password: account.temporary,
        });
        session.auth = 'Team ' + login.token;
        await call('password', { password: 'New-emulator-password-98412' });
        expect((await call('session')).drive).toBe(true);
      }
      async function download(id: string, expected: string) {
        const result = await post('drive/file', { area, id });
        expect(result.status).toBe(200);
        expect(result.headers.get('content-type')).toBe('application/pdf');
        expect(await result.text()).toBe(expected);
      }
      return { call, member, google, download, team, root, folderAccess };
    }

    it('hides inaccessible files and rejects downloads and uploads before contacting Google', async () => {
      const { call, member, google } = await setup();
      await member('blocked', 0);
      const state = await call('load');
      expect(document ? state.files : state.business.expenses).toEqual([]);
      await call('drive/file', { area, id: oldId }, 403);
      await call('drive/upload', upload, 403);
      await call('drive/file', { area: other, id: oldId }, 404);
      expect(google).not.toHaveBeenCalled();
    });

    it('allows a read-only member to open a linked file but blocks uploads and deleted links', async () => {
      const { call, member, download, root, google } = await setup();
      await member('reader', 1);
      const state = await call('load');
      expect(document ? state.files[0] : state.business.expenses[0].invoices[0]).toMatchObject({
        id: oldId,
        url: '#company-file',
      });
      await call('drive/upload', upload, 403);
      await call('drive/file', { area, id: 'unknown' }, 404);
      expect(google).not.toHaveBeenCalled();
      await download(oldId, 'old fixture');
      if (document) await root.collection('fileDeletions').doc(oldId).set({ id: oldId });
      else
        await root
          .collection('businessExpenses')
          .doc(target)
          .update({ deletion: { remainingFileIds: [oldId] } });
      google.mockClear();
      await call('drive/file', { area, id: oldId }, 404);
      expect(google).not.toHaveBeenCalled();
    });

    it('blocks both shared folders and folders belonging to another account before upload', async () => {
      const { member, call, google, folderAccess } = await setup();
      await member('editor', 2);
      folderAccess.shared = true;
      await call('drive/upload', upload, 409);
      folderAccess.shared = false;
      folderAccess.ownedByMe = false;
      await call('drive/upload', upload, 409);
      expect(google.mock.calls.some(([url]) => url.pathname.startsWith('/upload/'))).toBe(false);
    });

    it('uses only the company grant and private folders, then lets a different reader open the saved upload', async () => {
      const { call, member, download, team, google } = await setup();
      await member('writer', 2);
      const file = await call('drive/upload', upload);
      expect(file).toMatchObject({ id: newId, url: '#company-file' });
      expect(google.mock.calls.filter(([url]) => url.pathname.startsWith('/upload/'))).toHaveLength(
        1,
      );
      const update = await call('load');
      if (document) update.files.push({ ...file, code: target });
      else update.business.expenses[0].invoices.push(file);
      await call('save', { area, next: update });
      expect((await team.collection('uploads').doc(newId).get()).exists).toBe(false);
      await member('second-reader', 1);
      await download(newId, 'new fixture');
      await download(oldId, 'old fixture');
      const events = (await team.collection('activity').where('area', '==', area).get()).docs.map(
        (d) => d.data(),
      );
      expect(events.some((e) => e.action === 'Uploaded' && e.target.includes(newId))).toBe(true);
      expect(events.some((e) => e.action === 'Downloaded' && e.target === newId)).toBe(true);
    });
  });
});
