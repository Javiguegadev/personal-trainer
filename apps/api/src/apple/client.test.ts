import {
  decodeJwt,
  decodeProtectedHeader,
  exportPKCS8,
  exportSPKI,
  generateKeyPair,
  importSPKI,
  jwtVerify,
} from 'jose';
import { describe, expect, it } from 'vitest';
import { createAppleClient, type AppleConfig } from './client';

const NOW = new Date('2026-12-01T10:00:00Z');

async function setup(answer: () => Response | Promise<Response>) {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  const config: AppleConfig = {
    clientId: 'com.javiguegadev.personaltrainer',
    teamId: 'TEAM123456',
    keyId: 'KEY1234567',
    privateKey: await exportPKCS8(privateKey),
  };
  const requests: { url: string; form: URLSearchParams }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, form: new URLSearchParams(init.body as URLSearchParams) });
    return answer();
  }) as typeof fetch;
  const client = createAppleClient(config, { fetch: fetchImpl, now: () => NOW });
  const spki = await importSPKI(await exportSPKI(publicKey), 'ES256');
  return { client, requests, spki };
}

describe('Apple token endpoints (spec 018 AC11)', () => {
  it('exchanges the authorization code with a client secret signed by the app key', async () => {
    const { client, requests, spki } = await setup(() =>
      Response.json({ access_token: 'a', refresh_token: 'r-123', id_token: 'i' }),
    );
    expect(await client.exchange('code-1')).toBe('r-123');

    const [request] = requests;
    expect(request?.url).toBe('https://appleid.apple.com/auth/token');
    expect(request?.form.get('client_id')).toBe('com.javiguegadev.personaltrainer');
    expect(request?.form.get('code')).toBe('code-1');
    expect(request?.form.get('grant_type')).toBe('authorization_code');

    const secret = request?.form.get('client_secret') as string;
    expect(decodeProtectedHeader(secret)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    const claims = decodeJwt(secret);
    expect(claims).toMatchObject({
      iss: 'TEAM123456',
      sub: 'com.javiguegadev.personaltrainer',
      aud: 'https://appleid.apple.com',
    });
    expect((claims.exp as number) - (claims.iat as number)).toBeLessThanOrEqual(300);
    await expect(
      jwtVerify(secret, spki, { currentDate: NOW, audience: 'https://appleid.apple.com' }),
    ).resolves.toBeDefined();
  });

  it('answers null when Apple refuses the code or does not answer', async () => {
    const refused = await setup(() => Response.json({ error: 'invalid_grant' }, { status: 400 }));
    expect(await refused.client.exchange('old-code')).toBeNull();
    const noToken = await setup(() => Response.json({ access_token: 'a' }));
    expect(await noToken.client.exchange('code')).toBeNull();
    const down = await setup(() => {
      throw new TypeError('fetch failed');
    });
    expect(await down.client.exchange('code')).toBeNull();
  });

  it('revokes a refresh token, and throws when Apple does not confirm', async () => {
    const ok = await setup(() => new Response(null, { status: 200 }));
    await ok.client.revoke('r-123');
    expect(ok.requests[0]?.url).toBe('https://appleid.apple.com/auth/revoke');
    expect(ok.requests[0]?.form.get('token')).toBe('r-123');
    expect(ok.requests[0]?.form.get('token_type_hint')).toBe('refresh_token');

    const failing = await setup(() => new Response(null, { status: 400 }));
    await expect(failing.client.revoke('r-123')).rejects.toThrow('HTTP 400');
  });
});
