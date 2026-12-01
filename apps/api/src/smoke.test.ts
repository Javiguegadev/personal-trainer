import { describe, expect, it } from 'vitest';
import { WEB_DEEP_LINK, runSmoke } from './smoke';

const API = 'https://api.example.com';
const WEB = 'https://app.example.com';

interface Deploy {
  version?: string;
  allowedOrigin?: string | null;
  meStatus?: number;
  deepLinkStatus?: number;
  down?: boolean;
}

/** A production deploy as the smoke sees it over HTTP. */
function fakeFetch(deploy: Deploy = {}): typeof fetch {
  return async (input, init) => {
    if (deploy.down) throw new Error('getaddrinfo ENOTFOUND');
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === `${API}/health`) {
      return Response.json({
        status: 'ok',
        service: 'api',
        version: deploy.version ?? 'abc1234',
        time: '2026-12-01T10:00:00.000Z',
      });
    }
    if (url === `${API}/me` && method === 'OPTIONS') {
      const allowed = deploy.allowedOrigin === undefined ? WEB : deploy.allowedOrigin;
      return new Response(null, {
        status: 204,
        headers: allowed ? { 'access-control-allow-origin': allowed } : {},
      });
    }
    if (url === `${API}/me`) return new Response(null, { status: deploy.meStatus ?? 401 });
    if (url === `${WEB}/`) return new Response('<html></html>', { status: 200 });
    if (url === `${WEB}${WEB_DEEP_LINK}`) {
      return new Response('<html></html>', { status: deploy.deepLinkStatus ?? 200 });
    }
    return new Response(null, { status: 404 });
  };
}

describe('the production smoke (spec 018 AC6)', () => {
  it('passes every check against a healthy deploy, with the expected version', async () => {
    const checks = await runSmoke({
      apiUrl: `${API}/`,
      webUrl: WEB,
      version: 'abc1234',
      fetch: fakeFetch(),
    });
    expect(checks).toHaveLength(5);
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  it('fails on another version, a refused web origin, an open /me and a broken deep link', async () => {
    const checks = await runSmoke({
      apiUrl: API,
      webUrl: WEB,
      version: 'abc1234',
      fetch: fakeFetch({
        version: 'old0000',
        allowedOrigin: null,
        meStatus: 200,
        deepLinkStatus: 404,
      }),
    });
    expect(checks.filter((check) => !check.ok).map((check) => check.name)).toEqual([
      'API /health answers 200 with the version',
      'CORS preflight from the web origin passes',
      'API /me without a token answers 401',
      `Web deep link ${WEB_DEEP_LINK} answers 200`,
    ]);
  });

  it('reports an unreachable deploy as failures, not as a crash', async () => {
    const checks = await runSmoke({ apiUrl: API, webUrl: WEB, fetch: fakeFetch({ down: true }) });
    expect(checks.every((check) => !check.ok)).toBe(true);
    expect(checks[0]?.detail).toContain('ENOTFOUND');
  });
});
