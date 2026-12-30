import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ reauth: vi.fn(), provider: vi.fn(), fetch: vi.fn() }));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }));
vi.mock('firebase/auth', () => ({
  getAuth: () => ({ currentUser: { uid: 'owner', email: 'owner@example.com' } }),
  GoogleAuthProvider: class {
    static credentialFromResult() {
      return { accessToken: 'test-token' };
    }
    addScope(scope: string) {
      mocks.provider(scope);
    }
    setCustomParameters() {}
  },
  reauthenticateWithPopup: mocks.reauth,
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  setPersistence: vi.fn(),
  browserLocalPersistence: {},
}));
vi.mock('firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  runTransaction: vi.fn(),
}));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  for (const key of [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
  ])
    vi.stubEnv(key, 'test');
  vi.stubEnv('VITE_OWNER_UID', 'owner');
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.reauth.mockResolvedValue({ user: { uid: 'owner' } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it.each(['Documents', 'Expenses'] as const)(
  'sends a member’s %s uploads only to the Team service, even with an owner token in memory',
  async (area) => {
    const storage = await import('./storage');
    mocks.fetch.mockResolvedValueOnce(Response.json({ files: [] }));
    await storage.connectDrive();
    mocks.fetch.mockClear();
    const target = area === 'Documents' ? 'E1' : 'expense1';
    const file = new File(['test'], 'upload.pdf', { type: 'application/pdf' });
    vi.stubGlobal('sessionStorage', { getItem: () => 'member-session' });
    vi.stubGlobal(
      'FileReader',
      class {
        result = 'data:application/pdf;base64,dGVzdA==';
        onload?: () => void;
        readAsDataURL(input: File) {
          expect(input).toBe(file);
          this.onload?.();
        }
      },
    );
    const reference = { id: 'new-id', name: file.name, url: '#company-file' };
    mocks.fetch.mockResolvedValueOnce(Response.json(reference));
    const result =
      area === 'Documents'
        ? await storage.uploadDrive(file, target)
        : await storage.uploadExpenseInvoice(file, target, []);
    expect(result).toMatchObject(reference);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toBe('/api/team/drive/upload');
    expect(options.headers.Authorization).toBe('Team member-session');
    expect(JSON.parse(options.body)).toEqual({
      area,
      target,
      name: file.name,
      type: file.type,
      bytes: 'dGVzdA==',
    });
  },
);

it.each(['Documents', 'Expenses'] as const)(
  'opens an existing %s file through a member session and releases the download link',
  async (area) => {
    vi.useFakeTimers();
    vi.stubGlobal('sessionStorage', { getItem: () => 'member-session' });
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link });
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:company-fixture');
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mocks.fetch.mockResolvedValueOnce(
      new Response('existing fixture', {
        headers: { 'Content-Type': 'application/pdf' },
      }),
    );
    const { openFile } = await import('./teamClient');
    const preventDefault = vi.fn();
    openFile(
      { preventDefault } as unknown as React.MouseEvent<HTMLAnchorElement>,
      area,
      'existing-id',
      'sample.pdf',
    );
    expect(preventDefault).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(link.click).toHaveBeenCalledOnce());
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toBe('/api/team/drive/file');
    expect(options.headers.Authorization).toBe('Team member-session');
    expect(JSON.parse(options.body)).toEqual({ area, id: 'existing-id' });
    const [download] = create.mock.calls[0];
    expect(download).toBeInstanceOf(Blob);
    expect(await (download as Blob).text()).toBe('existing fixture');
    expect(link).toMatchObject({ href: 'blob:company-fixture', download: 'sample.pdf' });
    vi.advanceTimersByTime(60000);
    expect(release).toHaveBeenCalledWith('blob:company-fixture');
  },
);

it('blocks other workspace admins from selecting their own Drive', async () => {
  vi.stubEnv('VITE_OWNER_UID', 'company-owner');
  vi.stubEnv('VITE_ADMIN_UIDS', 'owner');
  const storage = await import('./storage');
  await expect(storage.connectDrive()).rejects.toThrow('Only the payroll owner');
  expect(mocks.reauth).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('rejects an unrelated Google login before a document or invoice can be uploaded', async () => {
  const storage = await import('./storage');
  mocks.reauth.mockResolvedValueOnce({ user: { uid: 'different-account' } });
  await expect(storage.connectDrive()).rejects.toThrow('payroll owner');
  await expect(storage.uploadDrive(new File(['test'], 'x.txt'), 'E1')).rejects.toThrow('Connect');
  await expect(storage.uploadExpenseInvoice(new File(['test'], 'x.pdf'), 'x', [])).rejects.toThrow(
    'Connect',
  );
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('requests only drive.file and verifies access before uploading', async () => {
  const storage = await import('./storage');
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"id":"root-folder"}'))
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"id":"employee-folder"}'))
    .mockResolvedValueOnce(new Response('{"id":"file-1","name":"test.txt"}'));
  await storage.connectDrive();
  expect(mocks.provider).toHaveBeenCalledWith('https://www.googleapis.com/auth/drive.file');
  const result = await storage.uploadDrive(
    new File(['sample'], 'test.txt', { type: 'text/plain' }),
    'E1',
    { documentType: 'signed-offer-letter', effectiveDate: '2026-10-15', note: 'Promotion' },
  );
  expect(result).toMatchObject({
    id: 'file-1',
    name: 'test.txt',
    code: 'E1',
    url: 'https://drive.google.com/file/d/file-1/view',
    documentType: 'signed-offer-letter',
    effectiveDate: '2026-10-15',
    note: 'Promotion',
  });
  const [, request] = mocks.fetch.mock.calls[5];
  const multipart = await request.body.text();
  expect(multipart).toContain('"employeeCode":"E1"');
  expect(multipart).toContain('sample');
  expect(multipart).toContain('"parents":["employee-folder"]');
  expect(multipart).not.toContain('permissions');
});
it('requires a connection before an upload', async () => {
  const s = await import('./storage');
  await expect(s.uploadDrive(new File(['x'], 'x.txt'), 'E1')).rejects.toThrow(
    'Connect Google Drive',
  );
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('explains how to enable a disabled Drive API', async () => {
  const s = await import('./storage');
  mocks.fetch.mockResolvedValue(
    new Response(JSON.stringify({ error: { errors: [{ reason: 'accessNotConfigured' }] } }), {
      status: 403,
    }),
  );
  await expect(s.connectDrive()).rejects.toThrow('Enable Google Drive API');
  await expect(s.uploadDrive(new File(['x'], 'x.txt'), 'E1')).rejects.toThrow(
    'Connect Google Drive',
  );
});
it('clears an expired upload token and requests reconnection', async () => {
  const s = await import('./storage');
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{}', { status: 401 }));
  await s.connectDrive();
  await expect(s.uploadDrive(new File(['x'], 'x.txt'), 'E1')).rejects.toThrow('expired');
  await expect(s.uploadDrive(new File(['x'], 'x.txt'), 'E1')).rejects.toThrow(
    'Connect Google Drive',
  );
});
it('reports insufficient Drive permission without claiming connection success', async () => {
  const s = await import('./storage');
  mocks.fetch.mockResolvedValue(new Response('{}', { status: 403 }));
  await expect(s.connectDrive()).rejects.toThrow('denied access');
});
it('moves a document to Trash without permanently deleting it', async () => {
  const s = await import('./storage');
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"id":"file-1","trashed":true}'));
  await s.connectDrive();
  await s.trashDriveFile('file-1');
  const [url, request] = mocks.fetch.mock.calls[1];
  expect(url).toContain('/files/file-1?');
  expect(request.method).toBe('PATCH');
  expect(JSON.parse(request.body)).toEqual({ trashed: true });
});
it('does not claim success for a failed or unconfirmed trash operation', async () => {
  const s = await import('./storage');
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{}', { status: 403 }))
    .mockResolvedValueOnce(new Response('{"id":"file-1","trashed":false}'));
  await s.connectDrive();
  await expect(s.trashDriveFile('file-1')).rejects.toThrow('denied access');
  await expect(s.trashDriveFile('file-1')).rejects.toThrow('did not confirm');
});

it('renames existing folders to name-code and moves documents without changing their IDs', async () => {
  const s = await import('./storage');
  const { emptyState } = await import('./domain');
  const state = emptyState();
  state.employees.push({
    code: 'E1',
    name: 'Tarun',
    active: true,
    rates: [],
    aadhaar: false,
    bank: false,
    offerSent: false,
    offerReceived: false,
  });
  state.files.push({
    id: 'old-file',
    name: 'Aadhaar.pdf',
    code: 'E1',
    url: 'unchanged',
    uploadedAt: 'now',
  });
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"files":[{"id":"root-folder","name":"employees"}]}'))
    .mockResolvedValueOnce(new Response('{"files":[{"id":"employee-folder","name":"Tarun"}]}'))
    .mockResolvedValueOnce(new Response('{"id":"employee-folder"}'))
    .mockResolvedValueOnce(new Response('{"parents":["root"],"trashed":false}'))
    .mockResolvedValueOnce(new Response('{"id":"old-file","parents":["employee-folder"]}'));
  await s.connectDrive();
  const progress = vi.fn();
  await s.organizeEmployeeDocuments(state, progress);
  const [renameUrl, renameRequest] = mocks.fetch.mock.calls[3];
  expect(renameUrl).toContain('/employee-folder?');
  expect(renameRequest.method).toBe('PATCH');
  expect(JSON.parse(renameRequest.body)).toEqual({ name: 'Tarun-E1' });
  const [url, request] = mocks.fetch.mock.calls[5];
  expect(url).toContain('/old-file?');
  expect(url).toContain('addParents=employee-folder');
  expect(url).toContain('removeParents=root');
  expect(request.method).toBe('PATCH');
  expect(state.files[0].url).toBe('unchanged');
  expect(decodeURIComponent(mocks.fetch.mock.calls[2][0]).replaceAll('+', ' ')).toContain(
    'employeeCode',
  );
  expect(progress).toHaveBeenLastCalledWith(expect.stringContaining('Organized 1 documents'));
});
it('skips removed document links during folder organization', async () => {
  const s = await import('./storage');
  const { emptyState } = await import('./domain');
  const state = emptyState();
  state.files.push({ id: 'gone', code: 'E1', name: 'old', url: 'old', uploadedAt: 'now' });
  state.fileDeletions = [{ id: 'gone', requestedAt: 'now', status: 'pending' }];
  await s.organizeEmployeeDocuments(state, vi.fn());
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('uploads an expense invoice into a separate private business folder', async () => {
  const s = await import('./storage');
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"id":"invoices"}'))
    .mockResolvedValueOnce(new Response('{"files":[]}'))
    .mockResolvedValueOnce(new Response('{"id":"brand-folder"}'))
    .mockResolvedValueOnce(new Response('{"id":"invoice1","name":"purchase.pdf"}'));
  await s.connectDrive();
  const result = await s.uploadExpenseInvoice(
    new File(['%PDF-invoice'], 'purchase.pdf', { type: 'application/pdf' }),
    'expense1',
    [{ id: 'brand1', name: 'Basickwear' }],
  );
  expect(result).toMatchObject({
    id: 'invoice1',
    url: 'https://drive.google.com/file/d/invoice1/view',
  });
  expect(JSON.parse(mocks.fetch.mock.calls[4][1].body)).toMatchObject({
    name: 'Basickwear',
    parents: ['invoices'],
  });
  const body = await mocks.fetch.mock.calls[5][1].body.text();
  expect(body).toContain('"expenseId":"expense1"');
  expect(body).toContain('"parents":["brand-folder"]');
  expect(body).not.toContain('permissions');
});
it('rejects unsupported or oversized invoice files before uploading', async () => {
  const s = await import('./storage');
  mocks.fetch.mockResolvedValueOnce(new Response('{"files":[]}'));
  await s.connectDrive();
  await expect(
    s.uploadExpenseInvoice(new File(['x'], 'script.html', { type: 'text/html' }), 'e', []),
  ).rejects.toThrow('Choose a PDF');
  await expect(
    s.uploadExpenseInvoice(
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' }),
      'e',
      [],
    ),
  ).rejects.toThrow('5 MB');
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it('uses a stable brand combination folder for shared invoices regardless of allocation order', async () => {
  const s = await import('./storage');
  mocks.fetch.mockResolvedValueOnce(new Response('{"files":[]}'));
  await s.connectDrive();
  const groups: string[] = [];
  for (const brands of [
    [
      { id: 'b', name: 'Other' },
      { id: 'a', name: 'Basickwear' },
    ],
    [
      { id: 'a', name: 'Basickwear' },
      { id: 'b', name: 'Other' },
    ],
  ]) {
    const start = mocks.fetch.mock.calls.length;
    mocks.fetch
      .mockResolvedValueOnce(new Response('{"files":[{"id":"root","name":"Business invoices"}]}'))
      .mockResolvedValueOnce(new Response('{"files":[{"id":"shared","name":"Shared"}]}'))
      .mockResolvedValueOnce(new Response('{"files":[{"id":"combo","name":"Basickwear + Other"}]}'))
      .mockResolvedValueOnce(new Response('{"id":"invoice","name":"shared.pdf"}'));
    await s.uploadExpenseInvoice(
      new File(['pdf'], 'shared.pdf', { type: 'application/pdf' }),
      'expense',
      brands,
    );
    groups.push(mocks.fetch.mock.calls[start + 2][0]);
    const body = await mocks.fetch.mock.calls[start + 3][1].body.text();
    expect(body).toContain('"parents":["combo"]');
  }
  expect(groups[0]).toBe(groups[1]);
  expect(decodeURIComponent(groups[0]).replaceAll('+', ' ')).toContain('brandGroup');
});
it('requires brands before creating invoice folders', async () => {
  const s = await import('./storage');
  mocks.fetch.mockResolvedValueOnce(new Response('{"files":[]}'));
  await s.connectDrive();
  await expect(
    s.uploadExpenseInvoice(new File(['pdf'], 'invoice.pdf', { type: 'application/pdf' }), 'e', []),
  ).rejects.toThrow('expense brands');
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
