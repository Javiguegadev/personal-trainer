import { CONSENT_VERSION, PRO_LIMITS } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { isApiError } from '../client';
import { CLIENT, OTHER_PRO, PRO, proRequest, proWorld, TODAY } from '../test/pro-world';
import { mockUserFromEmail } from './identity';
import { MOCK_PRO_REVIEW_KEY } from './professional';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const codeOf = async (call: Promise<unknown>) => {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  return isApiError(error) ? error.code : error;
};

describe('mock professional side (spec 022 AC1, AC2)', () => {
  it('stores a pending request; a second one answers 409 (AC1)', async () => {
    const w = proWorld();
    w.as(PRO);
    await w.onboard();
    await expect(w.api().professional()).resolves.toEqual({ professional: null });
    const { professional } = await w
      .api()
      .requestProfessional(proRequest(['training', 'nutrition']));
    expect(professional).toMatchObject({
      status: 'pending',
      professions: ['nutrition', 'training'],
      fullName: 'Ana García López',
      reviewedAt: null,
    });
    expect(professional).not.toHaveProperty('wrongCodes');
    expect(await codeOf(w.api().requestProfessional(proRequest()))).toBe('professional_exists');
  });

  it('needs consent and an onboarded profile', async () => {
    const w = proWorld();
    w.as(PRO);
    expect(await codeOf(w.api().requestProfessional(proRequest()))).toBe('consent_required');
    await w.api().grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
    const error = await w
      .api()
      .requestProfessional(proRequest())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'validation_error', fields: { profile: 'required' } });
  });

  it('applies the review of the storage key once, then removes it (AC2)', async () => {
    const w = proWorld();
    w.as(PRO);
    await w.onboard();
    // A review written before the request waits for it.
    w.review([{ email: PRO.email, action: 'approve' }]);
    await w.api().requestProfessional(proRequest());
    await expect(w.api().professional()).resolves.toMatchObject({
      professional: { status: 'approved', statusReason: null },
    });
    expect(JSON.parse(w.storage.getItem(MOCK_PRO_REVIEW_KEY)!)).toEqual({ reviews: [] });
  });

  it('a rejected professional sees the reason and can send a new request (AC2)', async () => {
    const w = proWorld();
    w.as(PRO);
    await w.onboard();
    await w.api().requestProfessional(proRequest());
    w.review([{ email: PRO.email, action: 'reject', reason: 'Número no encontrado' }]);
    await expect(w.api().professional()).resolves.toMatchObject({
      professional: { status: 'rejected', statusReason: 'Número no encontrado' },
    });
    await expect(w.api().requestProfessional(proRequest())).resolves.toMatchObject({
      professional: { status: 'pending', statusReason: null },
    });
  });

  it('every /pro call answers 403 unless approved (AC2, AC21)', async () => {
    const w = proWorld();
    w.as(PRO);
    await w.onboard();
    expect(await codeOf(w.api().proClients())).toBe('not_professional');
    await w.api().requestProfessional(proRequest());
    expect(await codeOf(w.api().proClients())).toBe('professional_pending');
    w.review([{ email: PRO.email, action: 'approve' }]);
    await expect(w.api().proClients()).resolves.toEqual({
      clients: [],
      clientsMax: PRO_LIMITS.clientsMax,
    });
    w.review([{ email: PRO.email, action: 'suspend' }]);
    expect(await codeOf(w.api().proClients())).toBe('professional_suspended');
    expect(await codeOf(w.api().redeemLinkCode({ code: 'ABCDEFGH', clientLabel: 'x' }))).toBe(
      'professional_suspended',
    );
  });
});

describe('mock codes and links (spec 022 AC3–AC7, AC22)', () => {
  it('a code of 8 characters without look-alikes; a new one voids the previous one (AC3)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const first = await w.api().createLinkCode();
    expect(first.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(first.expiresAt).toBe(new Date(w.now().getTime() + DAY).toISOString());
    await expect(w.api().proLinks()).resolves.toEqual({
      links: [],
      codeExpiresAt: first.expiresAt,
      canLink: true,
    });
    await w.api().createLinkCode();
    w.as(PRO);
    expect(await codeOf(w.api().redeemLinkCode({ code: first.code, clientLabel: 'L' }))).toBe(
      'not_found',
    );
  });

  it('a client under 18 cannot create a code (AC22)', async () => {
    const w = proWorld();
    w.as(CLIENT);
    await w.onboard({ birthDate: '2009-01-01' });
    await expect(w.api().proLinks()).resolves.toMatchObject({ canLink: false });
    expect(await codeOf(w.api().createLinkCode())).toBe('adult_only');
  });

  it('a valid code makes a pending link; the code is used once (AC4)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
    const { client } = await w.api().redeemLinkCode({ code: typed, clientLabel: 'María L.' });
    expect(client).toMatchObject({
      status: 'pending',
      clientId: null,
      clientLabel: 'María L.',
      scopes: [],
      lastLogDate: null,
    });
    await expect(w.api().proClients()).resolves.toMatchObject({ clients: [client] });

    w.as(OTHER_PRO);
    await w.approvedPro(OTHER_PRO);
    expect(await codeOf(w.api().redeemLinkCode({ code, clientLabel: 'x' }))).toBe('not_found');
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ codeExpiresAt: null });
  });

  it('a code of the same pair again returns the open link (D13)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const firstCode = await w.codeOf();
    w.as(PRO);
    const first = await w.api().redeemLinkCode({ code: firstCode, clientLabel: 'A' });
    const code = await w.codeOf();
    w.as(PRO);
    const again = await w.api().redeemLinkCode({ code, clientLabel: 'B' });
    expect(again.client.linkId).toBe(first.client.linkId);
  });

  it('an expired code is unknown; 10 wrong codes in an hour answer 429 (AC4)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.advance(DAY + 1);
    w.as(PRO);
    expect(await codeOf(w.api().redeemLinkCode({ code, clientLabel: 'L' }))).toBe('not_found');
    for (let i = 1; i < PRO_LIMITS.wrongCodesPerHour; i++) {
      expect(await codeOf(w.api().redeemLinkCode({ code: 'not a code', clientLabel: 'L' }))).toBe(
        'not_found',
      );
    }
    const fresh = await w.codeOf();
    w.as(PRO);
    expect(await codeOf(w.api().redeemLinkCode({ code: fresh, clientLabel: 'L' }))).toBe(
      'rate_limited',
    );
    w.advance(HOUR);
    await expect(w.api().redeemLinkCode({ code: fresh, clientLabel: 'L' })).resolves.toBeTruthy();
  });

  it('the client sees who asked and accepts with scopes and consent (AC5)', async () => {
    const w = proWorld();
    await w.approvedPro(PRO, ['nutrition']);
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    const { client } = await w.api().redeemLinkCode({ code, clientLabel: 'L' });
    w.as(CLIENT);
    const { links } = await w.api().proLinks();
    expect(links).toEqual([
      expect.objectContaining({
        id: client.linkId,
        status: 'pending',
        professional: {
          fullName: 'Ana García López',
          professions: ['nutrition'],
          registryBody: 'CODINMA',
          registryNumber: 'AND-00123',
          verified: true,
        },
        expiresAt: new Date(w.now().getTime() + 7 * DAY).toISOString(),
      }),
    ]);
    const outside = await w
      .api()
      .acceptProLink(client.linkId, { scopes: ['training'], consentVersion: CONSENT_VERSION })
      .catch((e: unknown) => e);
    expect(outside).toMatchObject({ code: 'validation_error', fields: { scopes: 'not_allowed' } });

    const accepted = await w
      .api()
      .acceptProLink(client.linkId, { scopes: ['nutrition'], consentVersion: CONSENT_VERSION });
    expect(accepted.links[0]).toMatchObject({
      status: 'active',
      scopes: ['nutrition'],
      expiresAt: null,
      acceptedAt: w.now().toISOString(),
      history: [
        { kind: 'requested', scopes: null, endedBy: null },
        { kind: 'accepted', scopes: ['nutrition'], endedBy: null },
      ],
    });
    w.as(PRO);
    await expect(w.api().proClients()).resolves.toMatchObject({
      clients: [{ status: 'active', clientId: CLIENT.userId, scopes: ['nutrition'] }],
    });
  });

  it('a pending link is hidden after 7 days and cannot be accepted (AC5)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    const { client } = await w.api().redeemLinkCode({ code, clientLabel: 'L' });
    w.advance(7 * DAY);
    await expect(w.api().proClients()).resolves.toMatchObject({ clients: [] });
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ links: [] });
    expect(
      await codeOf(
        w.api().acceptProLink(client.linkId, {
          scopes: ['nutrition'],
          consentVersion: CONSENT_VERSION,
        }),
      ),
    ).toBe('not_found');
  });

  it('"Rechazar" deletes a pending link; a suspended professional\'s request is hidden (AC5, D15)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    const { client } = await w.api().redeemLinkCode({ code, clientLabel: 'L' });
    w.review([{ email: PRO.email, action: 'suspend' }]);
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ links: [] });
    w.review([{ email: PRO.email, action: 'approve' }]);
    await w.api().professional();
    await expect(w.api().endProLink(client.linkId)).resolves.toMatchObject({ links: [] });
    const exported = await w.api().exportData();
    expect(exported.professionals.links).toEqual([]);
  });

  it('change the scopes, then revoke: the professional gets 404 (AC6)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const linkId = await w.link(['nutrition']);
    const changed = await w
      .api()
      .changeProLinkScopes(linkId, { scopes: ['training', 'nutrition'] });
    expect(changed.links[0]).toMatchObject({ scopes: ['nutrition', 'training'] });
    expect(changed.links[0]?.history.at(-1)).toMatchObject({
      kind: 'scope_changed',
      scopes: ['nutrition', 'training'],
    });
    // The same scopes again change nothing.
    const same = await w.api().changeProLinkScopes(linkId, { scopes: ['nutrition', 'training'] });
    expect(same.links[0]?.history).toHaveLength(3);

    await expect(w.api().endProLink(linkId)).resolves.toMatchObject({ links: [] });
    w.as(PRO);
    expect(await codeOf(w.api().proClientOverview(CLIENT.userId, { from: TODAY, to: TODAY }))).toBe(
      'not_found',
    );
    await expect(w.api().proClients()).resolves.toMatchObject({ clients: [] });
    w.as(CLIENT);
    const { professionals } = await w.api().exportData();
    expect(professionals.links[0]).toMatchObject({
      status: 'ended',
      endedBy: 'client',
      consentVersion: CONSENT_VERSION,
    });
  });

  it('the professional can end the link too (AC6)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const linkId = await w.link(['training']);
    w.as(PRO);
    await expect(
      w.api().setProClientLabel(linkId, { clientLabel: 'Lucía M.' }),
    ).resolves.toMatchObject({ clients: [{ clientLabel: 'Lucía M.' }] });
    await expect(w.api().endProClient(linkId)).resolves.toMatchObject({ clients: [] });
    expect(await codeOf(w.api().endProClient(linkId))).toBe('not_found');
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ links: [] });
  });

  it('a scope held by another active link answers 409 scope_taken (AC7)', async () => {
    const w = proWorld();
    await w.approvedPro();
    await w.approvedPro(OTHER_PRO);
    w.as(CLIENT);
    await w.onboard();
    await w.link(['nutrition']);
    const code = await w.codeOf();
    w.as(OTHER_PRO);
    const { client } = await w.api().redeemLinkCode({ code, clientLabel: 'L' });
    w.as(CLIENT);
    expect(
      await codeOf(
        w.api().acceptProLink(client.linkId, {
          scopes: ['nutrition'],
          consentVersion: CONSENT_VERSION,
        }),
      ),
    ).toBe('scope_taken');
    await expect(
      w
        .api()
        .acceptProLink(client.linkId, { scopes: ['training'], consentVersion: CONSENT_VERSION }),
    ).resolves.toMatchObject({ links: [{ scopes: ['nutrition'] }, { scopes: ['training'] }] });
  });

  it('a 16th client answers 409 client_limit and keeps the code (AC7, D14)', async () => {
    const w = proWorld();
    await w.approvedPro();
    for (let i = 0; i < PRO_LIMITS.clientsMax; i++) {
      const client = mockUserFromEmail(`cliente${i}@example.com`);
      w.as(client);
      await w.onboard();
      const code = await w.codeOf(client);
      w.as(PRO);
      await w.api().redeemLinkCode({ code, clientLabel: `C${i}` });
    }
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    expect(await codeOf(w.api().redeemLinkCode({ code, clientLabel: 'L' }))).toBe('client_limit');
    const { clients } = await w.api().proClients();
    await w.api().endProClient(clients[0]!.linkId);
    await expect(w.api().redeemLinkCode({ code, clientLabel: 'L' })).resolves.toBeTruthy();
  });
});

describe("mock client's view (spec 022 AC8–AC10)", () => {
  it('reads only the scopes of the link, and the last log day (AC8)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    await w
      .api()
      .saveWeight(TODAY, { weightKg: 61, recordedAt: w.now().toISOString(), today: TODAY });
    await w.api().saveMealItem('5e000000-0000-4000-8000-000000000001', {
      kind: 'quick_add',
      label: 'Menú',
      kcal: 700,
      proteinG: null,
      carbsG: null,
      fatG: null,
      inputMethod: 'quick_add',
      localDate: TODAY,
      mealType: 'lunch',
      recordedAt: w.now().toISOString(),
      today: TODAY,
      locale: 'es',
    });
    await w.link(['nutrition']);
    w.as(PRO);
    await expect(w.api().proClients()).resolves.toMatchObject({
      clients: [{ lastLogDate: TODAY }],
    });
    const overview = await w.api().proClientOverview(CLIENT.userId, { from: TODAY, to: TODAY });
    expect(overview.client).toMatchObject({
      clientLabel: 'Lucía',
      scopes: ['nutrition'],
      sex: 'female',
      age: 36,
      today: TODAY,
      numbersHidden: false,
    });
    expect(overview.training).toBeNull();
    expect(overview.nutrition).toMatchObject({ heightCm: 165, goal: 'maintain' });
    expect(overview.nutrition?.weights.map((x) => x.weightKg)).toEqual([61]);
    expect(overview.nutrition?.mealItems).toHaveLength(1);
    expect(overview.nutrition?.breakdown?.tdeeKcal).toBeGreaterThan(0);
    expect(overview).not.toHaveProperty('email');

    const day = await w.api().proClientDay(CLIENT.userId, TODAY);
    expect(day.training).toBeNull();
    expect(day.nutrition?.mealItems).toHaveLength(1);
    expect(
      await codeOf(w.api().proClientOverview(OTHER_PRO.userId, { from: TODAY, to: TODAY })),
    ).toBe('not_found');
  });

  it('records the view at most once an hour (AC9)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    await w.link(['training']);
    w.as(PRO);
    const first = w.now().toISOString();
    await w.api().proClientDay(CLIENT.userId, TODAY);
    w.advance(30 * 60_000);
    await w.api().proClientOverview(CLIENT.userId, { from: TODAY, to: TODAY });
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ links: [{ lastViewedAt: first }] });
    w.advance(HOUR);
    w.as(PRO);
    await w.api().proClientDay(CLIENT.userId, TODAY);
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({
      links: [{ lastViewedAt: w.now().toISOString() }],
    });
  });

  it('tells the professional that the client sees no numbers (AC10)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    await w.link(['nutrition']);
    w.seed((db) => {
      const profile = db[CLIENT.userId]!.profile as { safetyFlags: string[] };
      profile.safetyFlags = ['ed_soft_stop'];
    });
    w.as(PRO);
    const overview = await w.api().proClientOverview(CLIENT.userId, { from: TODAY, to: TODAY });
    expect(overview.client.numbersHidden).toBe(true);
    expect(overview.nutrition?.targets).not.toBeUndefined();
  });
});

describe('mock export and deletion (spec 022 AC19, AC20)', () => {
  it('exports both sides, with no client health data on the professional side (AC19)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const linkId = await w.link(['nutrition']);
    w.as(PRO);
    const { professionals } = await w.api().exportData();
    expect(professionals.profile).toMatchObject({ status: 'approved' });
    expect(professionals.profile).not.toHaveProperty('wrongCodes');
    expect(professionals.links).toEqual([]);
    expect(professionals.clients).toEqual([
      expect.objectContaining({ id: linkId, status: 'active', clientLabel: 'Lucía' }),
    ]);
    expect(Object.keys(professionals.clients[0]!)).not.toContain('clientId');

    w.as(CLIENT);
    const mine = await w.api().exportData();
    expect(mine.professionals).toMatchObject({
      profile: null,
      clients: [],
      links: [{ id: linkId, professional: { fullName: 'Ana García López' } }],
    });
  });

  it("deleting the professional's account deletes their links (AC20)", async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    await w.link(['nutrition']);
    w.as(PRO);
    await w.api().deleteAccount();
    w.as(CLIENT);
    await expect(w.api().proLinks()).resolves.toMatchObject({ links: [] });
    const { professionals } = await w.api().exportData();
    expect(professionals.links).toEqual([]);
  });
});
