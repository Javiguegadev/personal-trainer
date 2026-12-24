import { ApiErrorSchema, CONSENT_VERSION } from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { TODAY, USER_ID, createTestApp, profileInput } from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

const codeOf = async (res: Response) => ApiErrorSchema.parse(await res.json()).code;

async function onboard(t: TestApp) {
  expect(
    (await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION })).status,
  ).toBe(204);
  expect((await t.call('PUT', '/me/profile', profileInput())).status).toBe(200);
}

describe('the invite list off (dev, tests, E2E; spec 018 AC7)', () => {
  it('lets any account in, as today', async () => {
    const t = await createTestApp();
    expect((await t.call('GET', '/me')).status).toBe(200);
    await onboard(t);
    expect(t.deleted).toEqual([]);
  });
});

describe('the invite list on (spec 018 AC7)', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await createTestApp({ betaInviteOnly: true });
  });

  it('answers 401 first for a missing or invalid token', async () => {
    expect((await t.call('GET', '/me', undefined, null)).status).toBe(401);
    expect((await t.call('GET', '/me', undefined, 'not-a-token')).status).toBe(401);
    expect(t.deleted).toEqual([]);
  });

  it('refuses an email that is not on the list and deletes the account it never used', async () => {
    const res = await t.call('GET', '/me');
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('not_invited');
    expect(t.deleted).toEqual([USER_ID]);
  });

  it('stores nothing for an account that is not invited, before the consent check', async () => {
    const consent = await t.call('POST', '/me/consent', {
      kind: 'health_data',
      version: CONSENT_VERSION,
    });
    expect(await codeOf(consent)).toBe('not_invited');
    const profile = await t.call('PUT', '/me/profile', profileInput());
    expect(await codeOf(profile)).toBe('not_invited');
    expect(t.store.users.get(USER_ID)?.consents ?? []).toEqual([]);
    expect(t.store.users.get(USER_ID)?.profile ?? null).toBeNull();
  });

  it('lets an invited email in, compared in lower case, up to the consent check', async () => {
    t.store.invites.add('ana@example.com');
    const token = await t.tokens.sign({ email: 'Ana@Example.COM' });
    expect((await t.call('GET', '/me', undefined, token)).status).toBe(200);
    expect(await codeOf(await t.call('PUT', '/me/profile', profileInput(), token))).toBe(
      'consent_required',
    );
    expect(t.deleted).toEqual([]);
  });

  it('refuses a token without an email', async () => {
    t.store.invites.add('ana@example.com');
    const token = await t.tokens.sign({ email: '' });
    expect(await codeOf(await t.call('GET', '/me', undefined, token))).toBe('not_invited');
  });

  it('answers invite_removed to an account that holds data, and keeps the data', async () => {
    t.store.invites.add('ana@example.com');
    await onboard(t);
    t.store.invites.delete('ana@example.com');

    for (const [method, path] of [
      ['GET', '/me'],
      ['PUT', '/me/profile'],
      ['GET', `/me/weights?from=2026-11-01&to=${TODAY}`],
    ] as const) {
      const res = await t.call(method, path, method === 'GET' ? undefined : profileInput());
      expect(res.status).toBe(403);
      expect(await codeOf(res)).toBe('invite_removed');
    }
    expect(t.deleted).toEqual([]);
    expect(t.store.users.get(USER_ID)?.profile).not.toBeNull();
  });

  it('lets GET /me/export through after the invite is removed', async () => {
    t.store.invites.add('ana@example.com');
    await onboard(t);
    t.store.invites.delete('ana@example.com');
    const res = await t.call('GET', '/me/export');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { userId: string }).userId).toBe(USER_ID);
    expect(t.deleted).toEqual([]);
  });

  it('still refuses GET /me/export to an account that was never invited', async () => {
    const res = await t.call('GET', '/me/export');
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('not_invited');
    expect(t.deleted).toEqual([USER_ID]);
  });

  it('lets DELETE /me through without an invite', async () => {
    t.store.invites.add('ana@example.com');
    await onboard(t);
    t.store.invites.delete('ana@example.com');
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.deleted).toEqual([USER_ID]);
    expect(t.store.users.has(USER_ID)).toBe(false);
  });

  it('guards every authenticated route of the API', async () => {
    const doc = (await (await t.app.request('/openapi.json')).json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    let guarded = 0;
    for (const [template, operations] of Object.entries(doc.paths)) {
      // The cron routes have no user: only their own secret opens them (spec 028 AC7).
      if (template.startsWith('/internal/')) continue;
      const path = template.replace(/\{[^}]+\}/g, '2026-11-11');
      for (const method of Object.keys(operations).map((m) => m.toUpperCase())) {
        const anonymous = await t.call(method, path, undefined, null);
        if (anonymous.status !== 401) continue;
        const res = await t.call(method, path, method === 'GET' ? undefined : {});
        const expected = method === 'DELETE' && path === '/me' ? 204 : 403;
        expect(res.status, `${method} ${template}`).toBe(expected);
        if (expected === 403)
          expect(await codeOf(res), `${method} ${template}`).toBe('not_invited');
        guarded += 1;
      }
    }
    // Every route but /health and /openapi.json needs a token.
    expect(guarded).toBeGreaterThan(40);
  });
});

describe('DELETE /me and the invite (spec 018 AC9)', () => {
  it('deletes the invite of the account and no other', async () => {
    const t = await createTestApp({ betaInviteOnly: true });
    t.store.invites.add('ana@example.com');
    t.store.invites.add('luis@example.com');
    await onboard(t);
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect([...t.store.invites]).toEqual(['luis@example.com']);
  });

  it('deletes it with the invite list off too', async () => {
    const t = await createTestApp();
    t.store.invites.add('ana@example.com');
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.store.invites.size).toBe(0);
  });
});
