import {
  CONSENT_VERSION,
  ClientProLinksResponseSchema,
  ExportResponseSchema,
  ProfessionalResponseSchema,
  ProClientsResponseSchema,
  ProLinkCodeResponseSchema,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, createTestApp } from '../../test/fakes';
import {
  CLIENT_ID,
  PRO_ID,
  THIRD_ID,
  accept,
  approvedPro,
  clientLinks,
  errorOf,
  linked,
  newCode,
  proRequest,
  redeem,
  signUp,
  type TestApp,
} from '../../test/pro-fixtures';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000);

describe('the professional request (AC1, AC2)', () => {
  it('stores a pending request and answers 409 to a second one', async () => {
    await signUp(t, CLIENT_ID);
    const res = await t.call('POST', '/me/professional', proRequest());
    expect(res.status).toBe(200);
    const { professional } = ProfessionalResponseSchema.parse(await res.json());
    expect(professional).toMatchObject({
      professions: ['nutrition'],
      fullName: 'Ana López García',
      registryBody: 'CODINMA',
      registryNumber: 'AND-00123',
      country: 'ES',
      status: 'pending',
      statusReason: null,
      requestedAt: NOW.toISOString(),
    });
    const again = await t.call('POST', '/me/professional', proRequest());
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('professional_exists');

    const read = await t.call('GET', '/me/professional');
    expect(ProfessionalResponseSchema.parse(await read.json()).professional?.status).toBe(
      'pending',
    );
  });

  it('shows the reason of a rejection and takes a new request; an approved one answers 409', async () => {
    await signUp(t, CLIENT_ID);
    await t.call('POST', '/me/professional', proRequest());
    t.store.pro.review(CLIENT_ID, 'rejected', 'El número no figura en el registro');
    const read = await t.call('GET', '/me/professional');
    expect(ProfessionalResponseSchema.parse(await read.json()).professional).toMatchObject({
      status: 'rejected',
      statusReason: 'El número no figura en el registro',
    });

    const retry = await t.call(
      'POST',
      '/me/professional',
      proRequest({ professions: ['training', 'nutrition'], registryNumber: 'AND-00124' }),
    );
    expect(retry.status).toBe(200);
    expect(ProfessionalResponseSchema.parse(await retry.json()).professional).toMatchObject({
      professions: ['nutrition', 'training'],
      registryNumber: 'AND-00124',
      status: 'pending',
      statusReason: null,
    });
    t.store.pro.review(CLIENT_ID, 'approved');
    expect((await t.call('POST', '/me/professional', proRequest())).status).toBe(409);
    t.store.pro.review(CLIENT_ID, 'suspended');
    expect((await t.call('POST', '/me/professional', proRequest())).status).toBe(409);
  });

  it('answers null without a request', async () => {
    await signUp(t, CLIENT_ID);
    const res = await t.call('GET', '/me/professional');
    expect(ProfessionalResponseSchema.parse(await res.json())).toEqual({ professional: null });
  });

  it('answers 400 to an invalid body or without a profile', async () => {
    await signUp(t, CLIENT_ID);
    const noBody = await t.call(
      'POST',
      '/me/professional',
      proRequest({ registryBody: null, registryNumber: 'X-1' }),
    );
    expect(noBody.status).toBe(400);
    expect((await errorOf(noBody)).fields).toHaveProperty('registryBody');
    const france = await t.call('POST', '/me/professional', { ...proRequest(), country: 'FR' });
    expect(france.status).toBe(400);
    const none = await t.call('POST', '/me/professional', proRequest({ professions: [] }));
    expect(none.status).toBe(400);

    const token = await t.tokens.sign({ sub: THIRD_ID });
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
    const noProfile = await t.call('POST', '/me/professional', proRequest(), token);
    expect(noProfile.status).toBe(400);
    expect((await errorOf(noProfile)).fields).toEqual({ profile: 'required' });
  });
});

describe('the link code (AC3, AC22)', () => {
  it('gives a code of 8 characters without look-alikes, valid 24 hours, shown once', async () => {
    await signUp(t, CLIENT_ID);
    const res = await t.call('POST', '/me/pro-links/codes');
    expect(res.status).toBe(200);
    const { code, expiresAt } = ProLinkCodeResponseSchema.parse(await res.json());
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(expiresAt).toBe(hours(24).toISOString());
    // Only the hash is kept, and the list shows only the expiry (D4).
    expect(t.store.pro.codes.get(CLIENT_ID)?.codeHash).not.toContain(code);
    const list = await clientLinks(t);
    expect(list).toEqual({ links: [], codeExpiresAt: expiresAt, canLink: true });
    expect(JSON.stringify(list)).not.toContain(code);
  });

  it('voids the previous code when a new one is created', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const first = await newCode(t);
    const second = await newCode(t);
    expect(second).not.toBe(first);
    const old = await t.call('POST', '/pro/links', { code: first, clientLabel: 'M' }, proToken);
    expect(old.status).toBe(404);
    expect((await redeem(t, proToken, second)).status).toBe('pending');
  });

  it('hides an expired code from the list', async () => {
    await signUp(t, CLIENT_ID);
    await newCode(t);
    t.clock.now = hours(24);
    expect((await clientLinks(t)).codeExpiresAt).toBeNull();
  });

  it('refuses a client under 18 (AC22)', async () => {
    await signUp(t, CLIENT_ID, { birthDate: '2009-06-01' });
    const res = await t.call('POST', '/me/pro-links/codes');
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('adult_only');
    expect((await clientLinks(t)).canLink).toBe(false);
    expect(t.store.pro.codes.size).toBe(0);
  });
});

describe('accepting a link (AC5, AC7)', () => {
  it('shows who asked and accepts with the scopes and the consent', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const client = await redeem(t, proToken, await newCode(t));

    const pending = await clientLinks(t);
    expect(pending.codeExpiresAt).toBeNull();
    expect(pending.links).toEqual([
      {
        id: client.linkId,
        status: 'pending',
        scopes: [],
        professional: {
          fullName: 'Ana López García',
          professions: ['nutrition', 'training'],
          registryBody: 'CODINMA',
          registryNumber: 'AND-00123',
          verified: true,
        },
        requestedAt: NOW.toISOString(),
        expiresAt: hours(24 * 7).toISOString(),
        acceptedAt: null,
        lastViewedAt: null,
        history: [
          {
            kind: 'requested',
            at: NOW.toISOString(),
            scopes: null,
            endedBy: null,
            proposalKind: null,
          },
        ],
      },
    ]);

    t.clock.now = hours(1);
    const res = await accept(t, client.linkId, ['training', 'nutrition']);
    expect(res.status).toBe(200);
    const [link] = ClientProLinksResponseSchema.parse(await res.json()).links;
    expect(link).toMatchObject({
      status: 'active',
      scopes: ['nutrition', 'training'],
      expiresAt: null,
      acceptedAt: hours(1).toISOString(),
    });
    expect(link?.history.map((e) => [e.kind, e.scopes])).toEqual([
      ['requested', null],
      ['accepted', ['nutrition', 'training']],
    ]);
    expect(t.store.pro.links[0]?.consentVersion).toBe(CONSENT_VERSION);
  });

  it('refuses scopes outside the professions, an old consent, and an accepted link', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t, PRO_ID, ['nutrition']);
    const { linkId } = await redeem(t, proToken, await newCode(t));
    const outside = await accept(t, linkId, ['training']);
    expect(outside.status).toBe(400);
    expect((await errorOf(outside)).fields).toEqual({ scopes: 'not_allowed' });
    const old = await t.call('POST', `/me/pro-links/${linkId}/accept`, {
      scopes: ['nutrition'],
      consentVersion: '2026-12-v12',
    });
    expect(old.status).toBe(409);
    expect((await errorOf(old)).code).toBe('consent_outdated');
    expect((await accept(t, linkId, ['nutrition'])).status).toBe(200);
    expect((await accept(t, linkId, ['nutrition'])).status).toBe(404);
  });

  it('expires a pending link after 7 days', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const { linkId } = await redeem(t, proToken, await newCode(t));
    t.clock.now = hours(24 * 7);
    expect((await clientLinks(t)).links).toEqual([]);
    expect((await accept(t, linkId, ['nutrition'])).status).toBe(404);
  });

  it('hides a pending link of a professional suspended since', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const { linkId } = await redeem(t, proToken, await newCode(t));
    t.store.pro.review(PRO_ID, 'suspended');
    expect((await clientLinks(t)).links).toEqual([]);
    expect((await accept(t, linkId, ['nutrition'])).status).toBe(404);
  });

  it('"Rechazar" deletes a pending link', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const { linkId } = await redeem(t, proToken, await newCode(t));
    const res = await t.call('DELETE', `/me/pro-links/${linkId}`);
    expect(res.status).toBe(200);
    expect(ClientProLinksResponseSchema.parse(await res.json()).links).toEqual([]);
    expect(t.store.pro.links).toEqual([]);
    expect(t.store.pro.events).toEqual([]);
  });

  it('asks to end the link that holds a scope first (AC7)', async () => {
    await signUp(t, CLIENT_ID);
    await linked(t, ['nutrition']);
    const second = await approvedPro(t, THIRD_ID, ['nutrition', 'training']);
    const { linkId } = await redeem(t, second, await newCode(t));
    const taken = await accept(t, linkId, ['nutrition', 'training']);
    expect(taken.status).toBe(409);
    expect((await errorOf(taken)).code).toBe('scope_taken');
    // Training is free: the same professional can hold it.
    expect((await accept(t, linkId, ['training'])).status).toBe(200);
  });

  it('refuses a client under 18 even with a link (AC22)', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const { linkId } = await redeem(t, proToken, await newCode(t));
    t.store.rows(CLIENT_ID).profile!.birthDate = '2009-06-01';
    const res = await accept(t, linkId, ['nutrition']);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('adult_only');
  });
});

describe('an active link (AC6, AC9)', () => {
  it('changes the scopes and records it in the history', async () => {
    await signUp(t, CLIENT_ID);
    const { linkId } = await linked(t, ['nutrition']);
    const res = await t.call('PUT', `/me/pro-links/${linkId}`, { scopes: ['training'] });
    expect(res.status).toBe(200);
    const [link] = ClientProLinksResponseSchema.parse(await res.json()).links;
    expect(link?.scopes).toEqual(['training']);
    expect(link?.history.at(-1)).toMatchObject({ kind: 'scope_changed', scopes: ['training'] });
    // The same scopes again change nothing.
    await t.call('PUT', `/me/pro-links/${linkId}`, { scopes: ['training'] });
    expect((await clientLinks(t)).links[0]?.history).toHaveLength(3);
  });

  it('answers 409 when the new scope is held by another link', async () => {
    await signUp(t, CLIENT_ID);
    const { linkId } = await linked(t, ['nutrition']);
    const second = await approvedPro(t, THIRD_ID, ['training']);
    const other = await redeem(t, second, await newCode(t));
    expect((await accept(t, other.linkId, ['training'])).status).toBe(200);
    const res = await t.call('PUT', `/me/pro-links/${linkId}`, {
      scopes: ['nutrition', 'training'],
    });
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('scope_taken');
  });

  it('revokes the access at once: the professional gets 404 on the next request', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken, linkId } = await linked(t, ['nutrition']);
    const overview = `/pro/clients/${CLIENT_ID}/overview?from=2026-11-10&to=2026-11-11`;
    expect((await t.call('GET', overview, undefined, proToken)).status).toBe(200);

    const res = await t.call('DELETE', `/me/pro-links/${linkId}`);
    expect(res.status).toBe(200);
    expect(ClientProLinksResponseSchema.parse(await res.json()).links).toEqual([]);
    expect((await t.call('GET', overview, undefined, proToken)).status).toBe(404);
    expect(t.store.pro.links[0]).toMatchObject({ status: 'ended', endedBy: 'client' });
    expect((await t.call('DELETE', `/me/pro-links/${linkId}`)).status).toBe(404);
  });

  it('shows when the professional last read the data (AC9)', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    t.clock.now = hours(2);
    await t.call('GET', `/pro/clients/${CLIENT_ID}/day/2026-11-11`, undefined, proToken);
    expect((await clientLinks(t)).links[0]?.lastViewedAt).toBe(hours(2).toISOString());
  });

  it("answers 404 for another client's link", async () => {
    await signUp(t, CLIENT_ID);
    const thirdToken = await signUp(t, THIRD_ID);
    const { linkId } = await linked(t, ['nutrition'], { clientToken: thirdToken });
    expect((await t.call('PUT', `/me/pro-links/${linkId}`, { scopes: ['nutrition'] })).status).toBe(
      404,
    );
    expect((await t.call('DELETE', `/me/pro-links/${linkId}`)).status).toBe(404);
    expect((await accept(t, linkId, ['nutrition'])).status).toBe(404);
  });
});

describe('export and deletion (AC19, AC20)', () => {
  it("exports the client's links with their history and the professional's side", async () => {
    await signUp(t, CLIENT_ID);
    const { proToken, linkId } = await linked(t, ['nutrition']);
    const clientExport = ExportResponseSchema.parse(
      await (await t.call('GET', '/me/export')).json(),
    );
    expect(clientExport.professionals).toMatchObject({
      profile: null,
      linkCodeExpiresAt: null,
      links: [
        {
          id: linkId,
          status: 'active',
          scopes: ['nutrition'],
          professional: { fullName: 'Ana López García', registryNumber: 'AND-00123' },
          consentVersion: CONSENT_VERSION,
          history: [{ kind: 'requested' }, { kind: 'accepted' }],
        },
      ],
      clients: [],
    });

    const proExport = ExportResponseSchema.parse(
      await (await t.call('GET', '/me/export', undefined, proToken)).json(),
    );
    expect(proExport.professionals.profile?.status).toBe('approved');
    expect(proExport.professionals.links).toEqual([]);
    expect(proExport.professionals.clients).toEqual([
      {
        id: linkId,
        status: 'active',
        clientLabel: 'María L.',
        scopes: ['nutrition'],
        requestedAt: NOW.toISOString(),
        acceptedAt: NOW.toISOString(),
        endedAt: null,
        endedBy: null,
      },
    ]);
    // No client health data in the professional's export.
    expect(JSON.stringify(proExport.professionals)).not.toContain(CLIENT_ID);
  });

  it('deletes the links, codes and history of a deleted client', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    await newCode(t);
    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.store.pro.links).toEqual([]);
    expect(t.store.pro.events).toEqual([]);
    expect(t.store.pro.codes.size).toBe(0);
    const res = await t.call('GET', '/pro/clients', undefined, proToken);
    expect(ProClientsResponseSchema.parse(await res.json()).clients).toEqual([]);
  });

  it("deletes a deleted professional's profile and links", async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    expect((await t.call('DELETE', '/me', undefined, proToken)).status).toBe(204);
    expect(t.store.pro.professionals.size).toBe(0);
    expect(t.store.pro.links).toEqual([]);
    expect((await clientLinks(t)).links).toEqual([]);
  });
});

describe('auth and consent', () => {
  const ROUTES = [
    ['POST', '/me/professional', proRequest()],
    ['GET', '/me/professional', undefined],
    ['POST', '/me/pro-links/codes', undefined],
    ['GET', '/me/pro-links', undefined],
    [
      'POST',
      '/me/pro-links/7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d/accept',
      { scopes: ['nutrition'], consentVersion: CONSENT_VERSION },
    ],
    ['PUT', '/me/pro-links/7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', { scopes: ['nutrition'] }],
    ['DELETE', '/me/pro-links/7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d', undefined],
  ] as const;

  it.each(ROUTES)('%s %s answers 401 without a token', async (method, path, body) => {
    expect((await t.call(method, path, body, null)).status).toBe(401);
  });

  it.each(ROUTES)('%s %s answers 403 without the current consent', async (method, path, body) => {
    const res = await t.call(method, path, body);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});
