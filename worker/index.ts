interface Bindings {
  ASSETS: { fetch(request: Request): Promise<Response> };
  TEAM_API_ORIGIN: string;
}

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/api/team' && !url.pathname.startsWith('/api/team/')) {
      return env.ASSETS.fetch(request);
    }

    const unavailable = () =>
      Response.json(
        { error: 'The Team service is unavailable. Try again in a moment.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    try {
      const target = new URL(env.TEAM_API_ORIGIN);
      if (target.protocol !== 'https:' || !target.hostname.endsWith('.run.app'))
        return unavailable();
      target.pathname = url.pathname;
      target.search = url.search;

      // Forward only the Team protocol, never browser cookies or proxy headers.
      const headers = new Headers();
      for (const name of ['authorization', 'content-type', 'sec-fetch-site']) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }
      const upstream = await fetch(target, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
      });
      // Keep credentials on the configured origin and out of caches.
      if (
        (upstream.status >= 300 && upstream.status < 400) ||
        (upstream.status >= 400 &&
          !upstream.headers.get('content-type')?.includes('application/json'))
      )
        return unavailable();
      const response = new Response(upstream.body, upstream);
      response.headers.set('Cache-Control', 'no-store');
      response.headers.delete('set-cookie');
      return response;
    } catch {
      return unavailable();
    }
  },
};
