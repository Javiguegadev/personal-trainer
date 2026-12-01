import { ApiErrorSchema, CONSENT_VERSION } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { USER_ID, createTestApp, profileInput } from '../../test/fakes';

const codeOf = async (res: Response) => ApiErrorSchema.parse(await res.json()).code;
const send = (
  t: Awaited<ReturnType<typeof createTestApp>>,
  body: unknown,
  bearer?: string | null,
) => t.call('POST', '/me/apple/authorization', body, bearer);

describe('POST /me/apple/authorization (spec 018 AC11)', () => {
  it('exchanges the code and keeps the refresh token server side, before any consent', async () => {
    const t = await createTestApp();
    const res = await send(t, { authorizationCode: 'code-1' });
    expect(res.status).toBe(204);
    expect(t.apple.exchanged).toEqual(['code-1']);
    expect(t.store.appleTokens.get(USER_ID)).toBe('apple-refresh-token');

    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    await t.call('PUT', '/me/profile', profileInput());
    for (const path of ['/me', '/me/export']) {
      expect(await (await t.call('GET', path)).text()).not.toContain('apple-refresh-token');
    }
  });

  it('answers 401 without a token and 400 without a code', async () => {
    const t = await createTestApp();
    expect((await send(t, { authorizationCode: 'code-1' }, null)).status).toBe(401);
    for (const body of [{}, { authorizationCode: '  ' }, { authorizationCode: 'x'.repeat(2001) }]) {
      expect((await send(t, body)).status).toBe(400);
    }
    expect(t.apple.exchanged).toEqual([]);
  });

  it('answers 403 not_invited with the invite list on, and stores nothing', async () => {
    const t = await createTestApp({ betaInviteOnly: true });
    const res = await send(t, { authorizationCode: 'code-1' });
    expect(await codeOf(res)).toBe('not_invited');
    expect(t.apple.exchanged).toEqual([]);
    expect(t.store.appleTokens.size).toBe(0);
  });

  it('answers 502 apple_unavailable when Apple refuses the code or the key is not configured', async () => {
    const refused = await createTestApp();
    refused.apple.refreshToken = null;
    expect(await codeOf(await send(refused, { authorizationCode: 'old' }))).toBe(
      'apple_unavailable',
    );
    expect(refused.store.appleTokens.size).toBe(0);

    const unconfigured = await createTestApp({ apple: false });
    const res = await send(unconfigured, { authorizationCode: 'code-1' });
    expect(res.status).toBe(502);
    expect(await codeOf(res)).toBe('apple_unavailable');
  });
});

describe('DELETE /me of an Apple account (spec 018 AC11)', () => {
  it('revokes the token with Apple before deleting the account', async () => {
    const t = await createTestApp();
    await send(t, { authorizationCode: 'code-1' });
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.apple.revoked).toEqual([{ token: 'apple-refresh-token', deletedBefore: 0 }]);
    expect(t.deleted).toEqual([USER_ID]);
    expect(t.store.appleTokens.size).toBe(0);
  });

  it('reports a failed revoke and still deletes the account', async () => {
    const t = await createTestApp();
    await send(t, { authorizationCode: 'code-1' });
    t.apple.revokeFails = true;
    const res = await t.call('DELETE', '/me');
    expect(res.status).toBe(204);
    expect(t.deleted).toEqual([USER_ID]);
    expect(t.monitor.exceptions).toHaveLength(1);
    expect(t.monitor.exceptions[0]?.context).toMatchObject({
      route: '/me',
      method: 'DELETE',
      userId: USER_ID,
      requestId: res.headers.get('x-request-id'),
    });
  });

  it('does not call Apple for an account without a token', async () => {
    const t = await createTestApp();
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.apple.revoked).toEqual([]);
    expect(t.monitor.exceptions).toEqual([]);
  });
});
