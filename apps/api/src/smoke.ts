/**
 * The checks run after every production deploy (spec 018 AC6): the API answers `/health` with the
 * expected version, a CORS preflight from the web origin passes, `/me` without a token answers 401,
 * and the web app serves its root and a deep link. `fetch` is injected, so the checks have tests.
 */

export interface SmokeOptions {
  apiUrl: string;
  webUrl: string;
  /** The version `/health` must report (the commit's 7 characters on Vercel). Unchecked when absent. */
  version?: string;
  fetch: typeof fetch;
}

export interface SmokeCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/** A deep link of the single-page app: it must open on a reload (AC3). */
export const WEB_DEEP_LINK = '/settings/privacy';

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

async function check(name: string, run: () => Promise<string>): Promise<SmokeCheck> {
  try {
    return { name, ok: true, detail: await run() };
  } catch (error) {
    return { name, ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

function expectStatus(response: Response, expected: number): void {
  if (response.status !== expected) {
    throw new Error(`expected ${expected}, got ${response.status}`);
  }
}

export async function runSmoke(options: SmokeOptions): Promise<SmokeCheck[]> {
  const api = trimSlash(options.apiUrl);
  const web = trimSlash(options.webUrl);
  const origin = new URL(web).origin;
  const get = (url: string, init?: RequestInit) =>
    options.fetch(url, { redirect: 'manual', ...init });

  return Promise.all([
    check('API /health answers 200 with the version', async () => {
      const response = await get(`${api}/health`);
      expectStatus(response, 200);
      const body = (await response.json()) as { status?: string; version?: string };
      if (body.status !== 'ok') throw new Error(`status is ${String(body.status)}`);
      if (options.version && body.version !== options.version) {
        throw new Error(`version ${String(body.version)}, expected ${options.version}`);
      }
      return `version ${String(body.version)}`;
    }),
    check('CORS preflight from the web origin passes', async () => {
      const response = await get(`${api}/me`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'authorization,content-type',
        },
      });
      if (response.status !== 204 && response.status !== 200) {
        throw new Error(`expected 204, got ${response.status}`);
      }
      const allowed = response.headers.get('access-control-allow-origin');
      if (allowed !== origin) throw new Error(`allowed origin is ${String(allowed)}`);
      return origin;
    }),
    check('API /me without a token answers 401', async () => {
      expectStatus(await get(`${api}/me`), 401);
      return '401';
    }),
    check('Web root answers 200', async () => {
      const response = await get(`${web}/`);
      expectStatus(response, 200);
      return response.headers.get('content-type') ?? '';
    }),
    check(`Web deep link ${WEB_DEEP_LINK} answers 200`, async () => {
      const response = await get(`${web}${WEB_DEEP_LINK}`);
      expectStatus(response, 200);
      return response.headers.get('content-type') ?? '';
    }),
  ]);
}
