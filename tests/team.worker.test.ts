import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';

const origin = 'https://test-team.asia-south1.run.app';
const assets = { fetch: vi.fn(async () => new Response('<html>Payroll</html>')) };
const env = { ASSETS: assets, TEAM_API_ORIGIN: origin };
const site = 'https://payroll.example';
const post = () =>
  new Request(site + '/api/team/list', {
    method: 'POST',
    headers: {
      Authorization: 'Team fixture',
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'same-origin',
      Cookie: 'private=test',
    },
    body: '{}',
  });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Cloudflare Team routing', () => {
  it('leaves the website and other paths with the static asset handler', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const path of ['/', '/assets/app.js', '/api/teammates']) {
      const response = await worker.fetch(new Request(site + path), env);
      expect(await response.text()).toContain('Payroll');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves the API request and authentication errors without leaking cookies', async () => {
    const fetch = vi.fn(async (url: URL, options: RequestInit) => {
      const request = new Request(url, { ...options, duplex: 'half' } as RequestInit);
      expect(request.url).toBe(origin + '/api/team/list');
      expect(request.method).toBe('POST');
      expect(request.headers.get('authorization')).toBe('Team fixture');
      expect(request.headers.get('sec-fetch-site')).toBe('same-origin');
      expect(request.headers.get('content-type')).toBe('application/json');
      expect(request.headers.has('cookie')).toBe(false);
      expect(await request.text()).toBe('{}');
      return Response.json({ error: 'Sign in again.' }, { status: 401 });
    });
    vi.stubGlobal('fetch', fetch);
    const response = await worker.fetch(post(), env);
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'Sign in again.' });
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it('preserves the Drive callback query and never follows upstream redirects', async () => {
    const path = '/api/team/drive/callback?code=example%2B123&state=demo';
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('Connected'))
      .mockResolvedValueOnce(Response.redirect('https://unrelated.example/'));
    vi.stubGlobal('fetch', fetch);
    const response = await worker.fetch(new Request(site + path), env);
    expect(await response.text()).toBe('Connected');
    expect(fetch.mock.calls[0][0].href).toBe(origin + path);
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect((await worker.fetch(post(), env)).status).toBe(503);
  });

  it('returns a controlled JSON failure if the origin is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('<html>Origin unavailable</html>', { status: 404 }))
        .mockRejectedValue(new Error('internal failure')),
    );
    expect((await worker.fetch(post(), env)).status).toBe(503);
    const response = await worker.fetch(post(), env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: expect.stringContaining('Team') });
  });
});
